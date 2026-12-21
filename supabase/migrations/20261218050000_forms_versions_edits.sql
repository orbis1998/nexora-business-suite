-- Category-aware booking forms, knowledge rollback, automation history,
-- webhook retry, and member edits of table reservations.

create or replace function public.emit_platform_event_internal(
  p_event text,
  p_related_id uuid default null,
  p_business_id uuid default null,
  p_payload jsonb default '{}'::jsonb
)
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  v_event text := left(btrim(coalesce(p_event, '')), 80);
  v_count integer := 0;
  v_auto record;
  v_run_id uuid;
  v_body text;
  v_chat text;
  v_endpoint record;
  v_key text;
begin
  if v_event = '' then
    raise exception 'Événement requis';
  end if;
  perform set_config('nexora.trusted_worker', 'on', true);

  for v_auto in
    select * from public.automations
    where enabled and trigger = v_event
  loop
    insert into public.automation_runs (automation_id, related_id, status, detail)
    values (v_auto.id, p_related_id, 'running', v_event)
    returning id into v_run_id;
    v_count := v_count + 1;
    begin
      if v_auto.message_template <> ''
         and coalesce(p_payload->>'customer_wa_id', '') <> '' then
        v_body := public.render_automation_template(v_auto.message_template, p_payload);
        v_chat := left(btrim(p_payload->>'customer_wa_id'), 80);
        if v_body <> '' and v_chat <> '' then
          perform public.enqueue_whatsapp_outbound(
            v_chat,
            left(v_body, 3500),
            'automation_' || replace(v_event, '.', '_'),
            p_related_id,
            'automation:' || v_auto.id::text || ':' || coalesce(p_related_id::text, 'none') || ':' || v_event
          );
        end if;
      end if;
      update public.automation_runs
      set status = 'done', finished_at = now(), detail = 'ok'
      where id = v_run_id;
    exception when others then
      update public.automation_runs
      set status = 'failed', finished_at = now(), detail = left(sqlerrm, 500)
      where id = v_run_id;
    end;
  end loop;

  for v_endpoint in
    select * from public.webhook_endpoints
    where enabled and v_event = any (events)
  loop
    v_key := 'wh:' || v_endpoint.id::text || ':' || v_event || ':' || coalesce(p_related_id::text, gen_random_uuid()::text);
    insert into public.webhook_deliveries (endpoint_id, event, payload, idempotency_key)
    values (
      v_endpoint.id,
      v_event,
      jsonb_build_object(
        'event', v_event,
        'related_id', p_related_id,
        'business_id', p_business_id,
        'payload', coalesce(p_payload, '{}'::jsonb),
        'emitted_at', now()
      ),
      v_key
    )
    on conflict (idempotency_key) do nothing;
    v_count := v_count + 1;
  end loop;

  insert into public.supervision_events (kind, severity, related_id, business_id, detail, payload)
  values (
    v_event,
    'info',
    p_related_id,
    p_business_id,
    left(coalesce(p_payload->>'reference', p_event), 1000),
    coalesce(p_payload, '{}'::jsonb)
  );

  return v_count;
end;
$$;

create or replace function public.emit_platform_event(
  p_event text,
  p_related_id uuid default null,
  p_business_id uuid default null,
  p_payload jsonb default '{}'::jsonb
)
returns integer
language plpgsql
security definer
set search_path = public
as $$
begin
  if coalesce(auth.role(), '') is distinct from 'service_role'
     and auth.uid() is null then
    raise exception 'Accès refusé';
  end if;
  return public.emit_platform_event_internal(p_event, p_related_id, p_business_id, p_payload);
end;
$$;

create or replace function public.create_booking_form_token(
  p_business_id uuid,
  p_category text,
  p_customer_wa_id text default '',
  p_customer_phone text default '',
  p_conversation_id uuid default null,
  p_ttl_minutes integer default 120
)
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  v_token text;
  v_category text;
begin
  if coalesce(auth.role(), '') is distinct from 'service_role' and auth.uid() is null then
    raise exception 'Accès refusé';
  end if;
  select category::text into v_category
  from public.businesses
  where id = p_business_id and active and status = 'approved';
  if v_category is null then
    raise exception 'Établissement non autorisé';
  end if;
  if v_category not in ('restaurant', 'hotel', 'apartment', 'beauty') then
    raise exception 'Catégorie non prise en charge';
  end if;
  v_token := encode(gen_random_bytes(18), 'hex');
  insert into public.booking_form_tokens (
    token, business_id, category, customer_wa_id, customer_phone, conversation_id, expires_at
  ) values (
    v_token, p_business_id, v_category,
    left(coalesce(btrim(p_customer_wa_id), ''), 80),
    left(coalesce(btrim(p_customer_phone), ''), 32),
    p_conversation_id,
    now() + make_interval(mins => least(greatest(coalesce(p_ttl_minutes, 120), 15), 1440))
  );
  return v_token;
end;
$$;

create or replace function public.get_booking_form_token(p_token text)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_row public.booking_form_tokens%rowtype;
  v_business record;
  v_options jsonb := '[]'::jsonb;
  v_staff jsonb := '[]'::jsonb;
begin
  select * into v_row from public.booking_form_tokens where token = btrim(p_token);
  if not found then raise exception 'Lien invalide'; end if;
  if v_row.used_at is not null then raise exception 'Lien déjà utilisé'; end if;
  if v_row.expires_at < now() then raise exception 'Lien expiré'; end if;
  select id, name, category::text, city, commune into v_business
  from public.businesses where id = v_row.business_id and active and status = 'approved';
  if not found then raise exception 'Établissement indisponible'; end if;

  if v_row.category = 'hotel' then
    select coalesce(jsonb_agg(jsonb_build_object('id', r.id, 'label', r.name) order by r.name), '[]'::jsonb)
    into v_options
    from public.room_types r
    where r.business_id = v_row.business_id and r.published;
  elsif v_row.category = 'apartment' then
    select coalesce(jsonb_agg(jsonb_build_object('id', l.id, 'label', l.name) order by l.name), '[]'::jsonb)
    into v_options
    from public.listings l
    where l.business_id = v_row.business_id and l.published;
  elsif v_row.category = 'beauty' then
    select coalesce(jsonb_agg(jsonb_build_object('id', s.id, 'label', s.name) order by s.name), '[]'::jsonb)
    into v_options
    from public.beauty_services s
    where s.business_id = v_row.business_id and s.active;
    select coalesce(jsonb_agg(jsonb_build_object('id', m.id, 'label', m.name) order by m.name), '[]'::jsonb)
    into v_staff
    from public.staff_members m
    where m.business_id = v_row.business_id and m.active;
  end if;

  return jsonb_build_object(
    'token', v_row.token,
    'business_id', v_business.id,
    'business_name', v_business.name,
    'category', v_row.category,
    'city', v_business.city,
    'commune', v_business.commune,
    'customer_phone', v_row.customer_phone,
    'expires_at', v_row.expires_at,
    'options', v_options,
    'staff', v_staff
  );
end;
$$;

create or replace function public.submit_booking_form_token(
  p_token text,
  p_customer_name text,
  p_payload jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_row public.booking_form_tokens%rowtype;
  v_id uuid;
  v_ref text;
  v_business text;
  v_on date;
  v_at time;
  v_end date;
  v_guests integer;
  v_offer uuid;
  v_staff uuid;
  v_table uuid;
  v_notes text;
  v_tz text;
  v_duration integer;
  v_start timestamptz;
  v_finish timestamptz;
  v_inventory integer;
  v_taken integer;
begin
  select * into v_row from public.booking_form_tokens where token = btrim(p_token) for update;
  if not found then raise exception 'Lien invalide'; end if;
  if v_row.used_at is not null then raise exception 'Lien déjà utilisé'; end if;
  if v_row.expires_at < now() then raise exception 'Lien expiré'; end if;
  if char_length(btrim(coalesce(p_customer_name, ''))) < 2 then raise exception 'Nom du client requis'; end if;
  select name, timezone into v_business, v_tz from public.businesses where id = v_row.business_id;
  v_notes := left(coalesce(btrim(p_payload ->> 'special_requests'), ''), 1000);

  if v_row.category = 'restaurant' then
    begin
      v_on := (p_payload ->> 'date')::date;
      v_at := (p_payload ->> 'time')::time;
    exception when others then
      raise exception 'Date ou heure invalide';
    end;
    v_guests := coalesce((p_payload ->> 'guests')::integer, 0);
    if v_guests < 1 or v_guests > 40 then raise exception 'Nombre de personnes invalide'; end if;
    select id into v_table
    from public.restaurant_tables
    where business_id = v_row.business_id and state <> 'out_of_service' and capacity >= v_guests
    order by capacity
    limit 1;
    if v_table is null then raise exception 'Aucune table adaptée'; end if;
    if exists (
      select 1 from public.table_reservations
      where table_id = v_table and reserved_on = v_on and reserved_at = v_at and status in ('pending', 'confirmed')
    ) then
      raise exception 'Ce créneau est déjà réservé';
    end if;
    insert into public.table_reservations (
      business_id, table_id, customer_name, reserved_on, reserved_at, guests, status,
      customer_wa_id, customer_phone, notes, source, occasion, special_requests,
      seating_preference, table_preference
    ) values (
      v_row.business_id, v_table, btrim(p_customer_name), v_on, v_at, v_guests, 'pending',
      v_row.customer_wa_id, v_row.customer_phone,
      left(coalesce(btrim(p_payload ->> 'occasion'), '') || case when v_notes <> '' then ' · ' || v_notes else '' end, 1000),
      'whatsapp',
      left(coalesce(btrim(p_payload ->> 'occasion'), ''), 200),
      v_notes,
      left(coalesce(btrim(p_payload ->> 'seating_preference'), ''), 120),
      left(coalesce(btrim(p_payload ->> 'table_preference'), ''), 120)
    ) returning id into v_id;
    v_ref := public.nexora_booking_reference(v_id);
    update public.table_reservations set reference = v_ref where id = v_id;

  elsif v_row.category = 'hotel' then
    begin
      v_on := (p_payload ->> 'arrival')::date;
      v_end := (p_payload ->> 'departure')::date;
      v_offer := (p_payload ->> 'offer_id')::uuid;
    exception when others then
      raise exception 'Dates ou chambre invalides';
    end;
    if v_on is null or v_end is null or v_end <= v_on then
      raise exception 'La date de départ doit suivre la date d''arrivée';
    end if;
    select inventory into v_inventory
    from public.room_types
    where id = v_offer and business_id = v_row.business_id and published;
    if not found then raise exception 'Aucune chambre publiée ne correspond'; end if;
    select count(*) into v_taken from public.hotel_stays
    where room_type_id = v_offer and status in ('pending', 'confirmed', 'checked_in')
      and arrival < v_end and v_on < departure;
    if v_taken >= v_inventory then raise exception 'Aucune disponibilité enregistrée pour ces dates'; end if;
    insert into public.hotel_stays (
      business_id, room_type_id, customer_name, arrival, departure, status,
      customer_wa_id, customer_phone, notes, source
    ) values (
      v_row.business_id, v_offer, btrim(p_customer_name), v_on, v_end, 'pending',
      v_row.customer_wa_id, v_row.customer_phone, v_notes, 'whatsapp'
    ) returning id into v_id;
    v_ref := public.nexora_booking_reference(v_id);
    update public.hotel_stays set reference = v_ref where id = v_id;

  elsif v_row.category = 'apartment' then
    begin
      v_on := (p_payload ->> 'arrival')::date;
      v_end := (p_payload ->> 'departure')::date;
      v_offer := (p_payload ->> 'offer_id')::uuid;
    exception when others then
      raise exception 'Dates ou logement invalides';
    end;
    if v_on is null or v_end is null or v_end <= v_on then
      raise exception 'La date de départ doit suivre la date d''arrivée';
    end if;
    if not exists (
      select 1 from public.listings
      where id = v_offer and business_id = v_row.business_id and published
    ) then
      raise exception 'Aucun logement publié ne correspond';
    end if;
    if exists (
      select 1 from public.listing_stays
      where listing_id = v_offer and status in ('pending', 'confirmed')
        and arrival < v_end and v_on < departure
    ) then
      raise exception 'Aucune disponibilité enregistrée pour ces dates';
    end if;
    insert into public.listing_stays (
      business_id, listing_id, customer_name, arrival, departure, status,
      customer_wa_id, customer_phone, notes, source
    ) values (
      v_row.business_id, v_offer, btrim(p_customer_name), v_on, v_end, 'pending',
      v_row.customer_wa_id, v_row.customer_phone, v_notes, 'whatsapp'
    ) returning id into v_id;
    v_ref := public.nexora_booking_reference(v_id);
    update public.listing_stays set reference = v_ref where id = v_id;

  elsif v_row.category = 'beauty' then
    begin
      v_on := (p_payload ->> 'date')::date;
      v_at := (p_payload ->> 'time')::time;
      v_offer := (p_payload ->> 'offer_id')::uuid;
      v_staff := nullif(p_payload ->> 'staff_id', '')::uuid;
    exception when others then
      raise exception 'Date, heure ou prestation invalides';
    end;
    if v_on is null or v_at is null then raise exception 'Date et heure requises'; end if;
    select duration_minutes into v_duration
    from public.beauty_services
    where id = v_offer and business_id = v_row.business_id and active;
    if not found then raise exception 'Prestation inactive ou introuvable'; end if;
    if v_staff is null then
      select id into v_staff from public.staff_members
      where business_id = v_row.business_id and active
      order by name
      limit 1;
    end if;
    if v_staff is null or not exists (
      select 1 from public.staff_members
      where id = v_staff and business_id = v_row.business_id and active
    ) then
      raise exception 'Aucun membre de l''équipe disponible';
    end if;
    v_start := (v_on::text || ' ' || v_at::text)::timestamp at time zone coalesce(nullif(v_tz, ''), 'Africa/Kinshasa');
    v_finish := v_start + make_interval(mins => v_duration);
    if exists (
      select 1 from public.appointments
      where staff_id = v_staff and status in ('pending', 'confirmed')
        and starts_at < v_finish and v_start < ends_at
    ) then
      raise exception 'Ce créneau est déjà réservé';
    end if;
    insert into public.appointments (
      business_id, service_id, staff_id, customer_name, starts_at, ends_at, status,
      customer_wa_id, customer_phone, notes, source
    ) values (
      v_row.business_id, v_offer, v_staff, btrim(p_customer_name), v_start, v_finish, 'pending',
      v_row.customer_wa_id, v_row.customer_phone, v_notes, 'whatsapp'
    ) returning id into v_id;
    v_ref := public.nexora_booking_reference(v_id);
    update public.appointments set reference = v_ref where id = v_id;
  else
    raise exception 'Catégorie non prise en charge';
  end if;

  update public.booking_form_tokens set used_at = now() where id = v_row.id;
  perform public.emit_platform_event_internal(
    'reservation.created',
    v_id,
    v_row.business_id,
    jsonb_build_object(
      'name', btrim(p_customer_name),
      'reference', v_ref,
      'business', coalesce(v_business, ''),
      'date', coalesce(to_char(v_on, 'DD/MM/YYYY'), ''),
      'time', coalesce(to_char(v_at, 'HH24:MI'), ''),
      'guests', coalesce(v_guests::text, ''),
      'customer_wa_id', v_row.customer_wa_id,
      'category', v_row.category
    )
  );
  insert into public.supervision_events (kind, severity, related_id, business_id, detail)
  values ('form_submitted', 'info', v_id, v_row.business_id, 'Formulaire web soumis');
  return jsonb_build_object('reservation_id', v_id, 'reference', v_ref);
end;
$$;

create or replace function public.admin_list_knowledge_versions(p_document_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  perform public.assert_admin();
  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'version', v.version,
      'title', v.title,
      'body', v.body,
      'created_at', v.created_at
    ) order by v.version desc)
    from public.knowledge_versions v
    where v.document_id = p_document_id
  ), '[]'::jsonb);
end;
$$;

create or replace function public.admin_rollback_knowledge(p_document_id uuid, p_version integer)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_row public.knowledge_versions%rowtype;
begin
  perform public.assert_admin();
  select * into v_row
  from public.knowledge_versions
  where document_id = p_document_id and version = p_version;
  if not found then raise exception 'Version introuvable'; end if;
  update public.knowledge_documents
  set title = v_row.title,
      body = v_row.body,
      published_version = v_row.version,
      updated_at = now()
  where id = p_document_id;
end;
$$;

create or replace function public.admin_list_automation_runs(p_limit integer default 40)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  perform public.assert_admin();
  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'id', r.id,
      'automation_name', a.name,
      'status', r.status,
      'detail', r.detail,
      'created_at', r.created_at,
      'finished_at', r.finished_at
    ) order by r.created_at desc)
    from (
      select * from public.automation_runs
      order by created_at desc
      limit least(greatest(coalesce(p_limit, 40), 1), 100)
    ) r
    join public.automations a on a.id = r.automation_id
  ), '[]'::jsonb);
end;
$$;

create or replace function public.admin_set_automation_enabled(p_id uuid, p_enabled boolean)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  perform public.assert_admin();
  update public.automations
  set enabled = coalesce(p_enabled, false), updated_at = now()
  where id = p_id;
  if not found then raise exception 'Automatisation introuvable'; end if;
end;
$$;

create or replace function public.admin_retry_webhook_delivery(p_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  perform public.assert_admin();
  update public.webhook_deliveries
  set status = 'queued',
      attempts = 0,
      last_error = null,
      updated_at = now()
  where id = p_id and status = 'dead';
  if not found then raise exception 'Livraison non relançable'; end if;
end;
$$;

create or replace function public.member_update_table_reservation(
  p_id uuid,
  p_reserved_on date,
  p_reserved_at time,
  p_guests integer,
  p_seating_preference text,
  p_table_preference text,
  p_special_requests text,
  p_occasion text
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_row public.table_reservations%rowtype;
  v_capacity integer;
  v_business text;
  v_ref text;
begin
  select * into v_row from public.table_reservations where id = p_id for update;
  if not found then raise exception 'Réservation introuvable'; end if;
  perform public.assert_member(v_row.business_id);
  if v_row.status not in ('pending', 'confirmed') then
    raise exception 'Seules les demandes en attente ou confirmées peuvent être modifiées';
  end if;
  if p_reserved_on is null or p_reserved_at is null then
    raise exception 'Date et heure requises';
  end if;
  if p_guests is null or p_guests < 1 or p_guests > 40 then
    raise exception 'Nombre de personnes invalide';
  end if;
  select capacity into v_capacity from public.restaurant_tables where id = v_row.table_id;
  if v_capacity is null then raise exception 'Table introuvable'; end if;
  if p_guests > v_capacity then
    raise exception 'La table choisie accueille % personne(s) maximum', v_capacity;
  end if;
  if exists (
    select 1 from public.table_reservations
    where table_id = v_row.table_id
      and id <> v_row.id
      and reserved_on = p_reserved_on
      and reserved_at = p_reserved_at
      and status in ('pending', 'confirmed')
  ) then
    raise exception 'Ce créneau est déjà réservé';
  end if;
  update public.table_reservations
  set reserved_on = p_reserved_on,
      reserved_at = p_reserved_at,
      guests = p_guests,
      seating_preference = left(coalesce(btrim(p_seating_preference), ''), 120),
      table_preference = left(coalesce(btrim(p_table_preference), ''), 120),
      special_requests = left(coalesce(btrim(p_special_requests), ''), 1000),
      occasion = left(coalesce(btrim(p_occasion), ''), 200)
  where id = v_row.id;
  v_ref := coalesce(nullif(v_row.reference, ''), public.nexora_booking_reference(v_row.id));
  select name into v_business from public.businesses where id = v_row.business_id;
  if btrim(v_row.customer_wa_id) <> '' then
    perform public.enqueue_whatsapp_outbound(
      v_row.customer_wa_id,
      left(format(
        E'Bonjour %s ! Votre réservation chez %s a été modifiée.\n\nDate : %s.\nHeure : %s.\nNombre de personnes : %s.\nRéférence : %s.',
        v_row.customer_name,
        coalesce(v_business, 'l''établissement'),
        to_char(p_reserved_on, 'DD/MM/YYYY'),
        to_char(p_reserved_at, 'HH24:MI'),
        p_guests,
        v_ref
      ), 3500),
      'reservation_updated',
      v_row.id,
      'reservation-update:' || v_row.id::text || ':' || floor(extract(epoch from clock_timestamp()))::text
    );
  end if;
  perform public.emit_platform_event(
    'reservation.updated',
    v_row.id,
    v_row.business_id,
    jsonb_build_object(
      'name', v_row.customer_name,
      'reference', v_ref,
      'business', coalesce(v_business, ''),
      'date', to_char(p_reserved_on, 'DD/MM/YYYY'),
      'time', to_char(p_reserved_at, 'HH24:MI'),
      'guests', p_guests::text,
      'customer_wa_id', v_row.customer_wa_id
    )
  );
end;
$$;

create or replace function public.enqueue_whatsapp_outbound(
  p_chat text,
  p_body text,
  p_kind text,
  p_related_id uuid,
  p_idempotency_key text
)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_id uuid;
begin
  if coalesce(auth.role(), '') is distinct from 'service_role'
     and auth.uid() is null
     and coalesce(current_setting('nexora.trusted_worker', true), '') <> 'on' then
    raise exception 'Accès refusé';
  end if;
  if char_length(btrim(coalesce(p_chat, ''))) < 5
     or char_length(btrim(coalesce(p_body, ''))) < 1 then
    return null;
  end if;
  insert into public.whatsapp_outbound_jobs (chat, body, kind, related_id, idempotency_key)
  values (
    btrim(p_chat),
    left(btrim(p_body), 4000),
    left(coalesce(p_kind, 'notice'), 80),
    p_related_id,
    btrim(p_idempotency_key)
  )
  on conflict (idempotency_key) do nothing
  returning id into v_id;
  return v_id;
end;
$$;

revoke all on function public.emit_platform_event_internal(text, uuid, uuid, jsonb) from public, anon, authenticated;
grant execute on function public.emit_platform_event(text, uuid, uuid, jsonb) to authenticated, service_role;
grant execute on function public.admin_list_knowledge_versions(uuid) to authenticated, service_role;
grant execute on function public.admin_rollback_knowledge(uuid, integer) to authenticated, service_role;
grant execute on function public.admin_list_automation_runs(integer) to authenticated, service_role;
grant execute on function public.admin_set_automation_enabled(uuid, boolean) to authenticated, service_role;
grant execute on function public.admin_retry_webhook_delivery(uuid) to authenticated, service_role;
grant execute on function public.member_update_table_reservation(uuid, date, time, integer, text, text, text, text) to authenticated, service_role;
