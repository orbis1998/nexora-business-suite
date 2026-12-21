-- Platform event bus: enqueue automations + webhooks; claim/finish for OpenWA worker.

alter table public.webhook_endpoints
  add column if not exists delivery_secret text not null default '';

create or replace function public.admin_save_webhook(
  p_id uuid,
  p_name text,
  p_url text,
  p_events text[],
  p_enabled boolean,
  p_secret text default null
)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_id uuid;
  v_hash text;
  v_secret text;
begin
  perform public.assert_admin();
  if p_url is null or p_url !~ '^https://' then raise exception 'URL HTTPS requise'; end if;
  v_secret := nullif(btrim(coalesce(p_secret, '')), '');
  v_hash := case when v_secret is null then null else encode(digest(v_secret, 'sha256'), 'hex') end;
  if p_id is null then
    insert into public.webhook_endpoints (name, url, events, enabled, secret_hash, delivery_secret)
    values (
      btrim(p_name),
      btrim(p_url),
      coalesce(p_events, '{}'),
      coalesce(p_enabled, true),
      coalesce(v_hash, ''),
      coalesce(v_secret, '')
    )
    returning id into v_id;
  else
    update public.webhook_endpoints
    set name = btrim(p_name),
        url = btrim(p_url),
        events = coalesce(p_events, '{}'),
        enabled = coalesce(p_enabled, true),
        secret_hash = coalesce(v_hash, secret_hash),
        delivery_secret = case when v_secret is null then delivery_secret else v_secret end,
        updated_at = now()
    where id = p_id
    returning id into v_id;
    if v_id is null then raise exception 'Webhook introuvable'; end if;
  end if;
  return v_id;
end;
$$;

create or replace function public.render_automation_template(p_template text, p_payload jsonb)
returns text
language sql
immutable
as $$
  select replace(replace(replace(replace(replace(replace(
    coalesce(p_template, ''),
    '{{name}}', coalesce(p_payload->>'name', '')),
    '{{reference}}', coalesce(p_payload->>'reference', '')),
    '{{business}}', coalesce(p_payload->>'business', '')),
    '{{date}}', coalesce(p_payload->>'date', '')),
    '{{time}}', coalesce(p_payload->>'time', '')),
    '{{guests}}', coalesce(p_payload->>'guests', ''));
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
  if coalesce(auth.role(), '') is distinct from 'service_role'
     and auth.uid() is null then
    raise exception 'Accès refusé';
  end if;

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

  perform public.log_supervision_event(
    v_event,
    left(coalesce(p_payload->>'reference', p_event), 200),
    'info',
    p_related_id,
    p_business_id,
    coalesce(p_payload, '{}'::jsonb)
  );

  return v_count;
end;
$$;

create or replace function public.claim_webhook_deliveries(p_session_id text, p_limit integer default 10)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_limit integer := least(greatest(coalesce(p_limit, 10), 1), 20);
begin
  if coalesce(auth.role(), '') is distinct from 'service_role' then
    raise exception 'Accès refusé';
  end if;
  if not exists (
    select 1 from public.whatsapp_accounts
    where scope = 'central' and session_id = p_session_id and suspended = false
  ) then
    raise exception 'Session centrale invalide';
  end if;
  return coalesce((
    with claimed as (
      update public.webhook_deliveries d
      set status = 'processing',
          attempts = d.attempts + 1,
          updated_at = now()
      where d.id in (
        select id from public.webhook_deliveries
        where status = 'queued'
        order by created_at
        limit v_limit
        for update skip locked
      )
      returning d.id, d.endpoint_id, d.event, d.payload, d.attempts
    )
    select jsonb_agg(jsonb_build_object(
      'id', c.id,
      'event', c.event,
      'payload', c.payload,
      'attempts', c.attempts,
      'url', w.url,
      'secret', w.delivery_secret
    ) order by c.id)
    from claimed c
    join public.webhook_endpoints w on w.id = c.endpoint_id
  ), '[]'::jsonb);
end;
$$;

create or replace function public.finish_webhook_delivery(
  p_session_id text,
  p_id uuid,
  p_ok boolean,
  p_status_code integer default null,
  p_error text default null
)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if coalesce(auth.role(), '') is distinct from 'service_role' then
    raise exception 'Accès refusé';
  end if;
  if not exists (
    select 1 from public.whatsapp_accounts
    where scope = 'central' and session_id = p_session_id and suspended = false
  ) then
    raise exception 'Session centrale invalide';
  end if;
  update public.webhook_deliveries
  set status = case
        when p_ok then 'done'
        when attempts >= 5 then 'dead'
        else 'queued'
      end,
      last_status_code = p_status_code,
      last_error = case when p_ok then null else left(coalesce(p_error, 'delivery-failed'), 500) end,
      updated_at = now()
  where id = p_id and status = 'processing';
end;
$$;

create or replace function public.admin_list_webhook_deliveries(p_limit integer default 40)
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
      'id', d.id,
      'event', d.event,
      'status', d.status,
      'attempts', d.attempts,
      'last_status_code', d.last_status_code,
      'last_error', d.last_error,
      'endpoint_name', w.name,
      'created_at', d.created_at,
      'updated_at', d.updated_at
    ) order by d.created_at desc)
    from (
      select * from public.webhook_deliveries
      order by created_at desc
      limit least(greatest(coalesce(p_limit, 40), 1), 100)
    ) d
    join public.webhook_endpoints w on w.id = d.endpoint_id
  ), '[]'::jsonb);
end;
$$;

create or replace function public.admin_test_webhook(p_id uuid)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_row public.webhook_endpoints%rowtype;
  v_delivery uuid;
  v_key text;
begin
  perform public.assert_admin();
  select * into v_row from public.webhook_endpoints where id = p_id;
  if not found then raise exception 'Webhook introuvable'; end if;
  v_key := 'wh-test:' || v_row.id::text || ':' || extract(epoch from now())::bigint::text;
  insert into public.webhook_deliveries (endpoint_id, event, payload, idempotency_key)
  values (
    v_row.id,
    'webhook.test',
    jsonb_build_object(
      'event', 'webhook.test',
      'payload', jsonb_build_object('message', 'Test NEXORA', 'webhook_id', v_row.id),
      'emitted_at', now()
    ),
    v_key
  )
  returning id into v_delivery;
  return v_delivery;
end;
$$;

-- Hook reservation create / status into the event bus.
create or replace function public.create_table_reservation_channel(
  p_business_id uuid,
  p_session_id text,
  p_idempotency_key text,
  p_table_id uuid,
  p_customer_name text,
  p_reserved_on date,
  p_reserved_at time,
  p_guests integer,
  p_customer_wa_id text default '',
  p_customer_phone text default '',
  p_notes text default '',
  p_seating_preference text default '',
  p_table_preference text default '',
  p_special_requests text default ''
)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_existing uuid;
  v_capacity integer;
  v_state public.table_state;
  v_id uuid;
  v_ref text;
  v_zone text;
  v_business text;
begin
  perform public.assert_service_channel(p_business_id, p_session_id);
  perform pg_advisory_xact_lock(hashtext(btrim(p_idempotency_key)));
  v_existing := public.channel_existing(p_idempotency_key, p_business_id, 'table_reservation');
  if v_existing is not null then
    return v_existing;
  end if;
  if char_length(btrim(p_customer_name)) < 2 then
    raise exception 'Nom du client requis';
  end if;
  if p_guests is null or p_guests < 1 then
    raise exception 'Nombre de couverts invalide';
  end if;
  perform pg_advisory_xact_lock(hashtext(p_table_id::text || p_reserved_on::text || p_reserved_at::text));
  select capacity, state, coalesce(zone, '') into v_capacity, v_state, v_zone
  from public.restaurant_tables
  where id = p_table_id and business_id = p_business_id;
  if not found then
    raise exception 'Table introuvable pour cet établissement';
  end if;
  if v_state = 'out_of_service' then
    raise exception 'Cette table est hors service';
  end if;
  if p_guests > v_capacity then
    raise exception 'La table choisie accueille % personne(s) maximum', v_capacity;
  end if;
  if exists (
    select 1 from public.table_reservations
    where table_id = p_table_id
      and reserved_on = p_reserved_on
      and reserved_at = p_reserved_at
      and status in ('pending', 'confirmed')
  ) then
    raise exception 'Ce créneau est déjà réservé';
  end if;
  insert into public.table_reservations (
    business_id, table_id, customer_name, reserved_on, reserved_at, guests, status,
    customer_wa_id, customer_phone, notes, source,
    seating_preference, table_preference, special_requests, occasion
  )
  values (
    p_business_id, p_table_id, btrim(p_customer_name), p_reserved_on, p_reserved_at, p_guests, 'pending',
    left(coalesce(btrim(p_customer_wa_id), ''), 80),
    left(coalesce(btrim(p_customer_phone), ''), 32),
    left(coalesce(btrim(p_notes), ''), 1000),
    'whatsapp',
    left(coalesce(btrim(p_seating_preference), ''), 120),
    left(coalesce(nullif(btrim(p_table_preference), ''), nullif(v_zone, ''), ''), 120),
    left(coalesce(btrim(p_special_requests), ''), 1000),
    left(coalesce(btrim(p_notes), ''), 200)
  )
  returning id into v_id;
  v_ref := public.nexora_booking_reference(v_id);
  update public.table_reservations set reference = v_ref where id = v_id;
  select name into v_business from public.businesses where id = p_business_id;
  perform public.emit_platform_event(
    'reservation.created',
    v_id,
    p_business_id,
    jsonb_build_object(
      'name', btrim(p_customer_name),
      'reference', v_ref,
      'business', coalesce(v_business, ''),
      'date', to_char(p_reserved_on, 'DD/MM/YYYY'),
      'time', to_char(p_reserved_at, 'HH24:MI'),
      'guests', p_guests::text,
      'customer_wa_id', left(coalesce(btrim(p_customer_wa_id), ''), 80)
    )
  );
  return public.channel_remember(p_idempotency_key, p_business_id, 'table_reservation', v_id);
end;
$$;

create or replace function public.set_table_reservation_status(p_id uuid, p_status text)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_row public.table_reservations%rowtype;
  v_status public.booking_status;
  v_capacity integer;
  v_business text;
  v_ref text;
  v_body text;
  v_event text;
begin
  select * into v_row from public.table_reservations where id = p_id;
  if not found then
    raise exception 'Réservation introuvable';
  end if;
  perform public.assert_member(v_row.business_id);
  begin
    v_status := p_status::public.booking_status;
  exception when invalid_text_representation then
    raise exception 'Statut invalide';
  end;
  if v_row.status = v_status then
    return;
  end if;
  if not (
    (v_row.status = 'pending' and v_status in ('confirmed', 'cancelled', 'refused'))
    or (v_row.status = 'confirmed' and v_status in ('completed', 'cancelled', 'no_show'))
  ) then
    raise exception 'Changement de statut refusé';
  end if;
  if v_status = 'confirmed' then
    perform pg_advisory_xact_lock(hashtext(v_row.table_id::text || v_row.reserved_on::text || v_row.reserved_at::text));
    select capacity into v_capacity from public.restaurant_tables where id = v_row.table_id;
    if v_row.guests > v_capacity then
      raise exception 'La table choisie accueille % personne(s) maximum', v_capacity;
    end if;
    if exists (
      select 1 from public.table_reservations
      where table_id = v_row.table_id
        and id <> v_row.id
        and reserved_on = v_row.reserved_on
        and reserved_at = v_row.reserved_at
        and status in ('pending', 'confirmed')
    ) then
      raise exception 'Ce créneau est déjà réservé';
    end if;
  end if;
  update public.table_reservations
  set status = v_status,
      confirmed_at = case when v_status = 'confirmed' then now() else confirmed_at end,
      confirmed_by = case when v_status = 'confirmed' then auth.uid() else confirmed_by end,
      refused_at = case when v_status = 'refused' then now() else refused_at end,
      viewed_at = coalesce(viewed_at, now())
  where id = p_id;
  v_ref := coalesce(nullif(btrim(v_row.reference), ''), public.nexora_booking_reference(v_row.id));
  select name into v_business from public.businesses where id = v_row.business_id;
  if v_status in ('confirmed', 'cancelled', 'refused') and btrim(v_row.customer_wa_id) <> '' then
    if v_status = 'confirmed' then
      v_body := format(
        E'Bonjour %s ! Votre réservation au restaurant %s est confirmée.\n\nDate : %s.\nHeure : %s.\nNombre de personnes : %s.\nRéférence : %s.\n\nNous serons ravis de vous accueillir !',
        v_row.customer_name,
        coalesce(v_business, 'l’établissement'),
        to_char(v_row.reserved_on, 'DD/MM/YYYY'),
        to_char(v_row.reserved_at, 'HH24:MI'),
        v_row.guests,
        v_ref
      );
    elsif v_status = 'refused' then
      v_body := format(
        E'%s, votre demande de réservation chez %s pour le %s à %s n’a pas pu être acceptée. Référence %s. Vous pouvez proposer un autre créneau sur cette conversation.',
        v_row.customer_name,
        coalesce(v_business, 'l’établissement'),
        to_char(v_row.reserved_on, 'DD/MM/YYYY'),
        to_char(v_row.reserved_at, 'HH24:MI'),
        v_ref
      );
    else
      v_body := format(
        E'%s, votre réservation chez %s du %s à %s a été annulée. Référence %s. Vous pouvez reprendre contact sur cette conversation pour une autre date.',
        v_row.customer_name,
        coalesce(v_business, 'l’établissement'),
        to_char(v_row.reserved_on, 'DD/MM/YYYY'),
        to_char(v_row.reserved_at, 'HH24:MI'),
        v_ref
      );
    end if;
    if btrim(v_row.occasion) <> '' then
      v_body := v_body || E'\nOccasion : ' || left(v_row.occasion, 120);
    end if;
    perform public.enqueue_whatsapp_outbound(
      v_row.customer_wa_id,
      v_body,
      'reservation_' || v_status::text,
      v_row.id,
      'reservation:' || v_row.id::text || ':' || v_status::text
    );
  end if;
  v_event := case v_status
    when 'confirmed' then 'reservation.confirmed'
    when 'cancelled' then 'reservation.cancelled'
    when 'refused' then 'reservation.refused'
    else null
  end;
  if v_event is not null then
    perform public.emit_platform_event(
      v_event,
      v_row.id,
      v_row.business_id,
      jsonb_build_object(
        'name', v_row.customer_name,
        'reference', v_ref,
        'business', coalesce(v_business, ''),
        'date', to_char(v_row.reserved_on, 'DD/MM/YYYY'),
        'time', to_char(v_row.reserved_at, 'HH24:MI'),
        'guests', v_row.guests::text,
        'customer_wa_id', v_row.customer_wa_id,
        'status', v_status::text
      )
    );
  end if;
end;
$$;

grant execute on function public.emit_platform_event(text, uuid, uuid, jsonb) to authenticated, service_role;
grant execute on function public.claim_webhook_deliveries(text, integer) to service_role;
grant execute on function public.finish_webhook_delivery(text, uuid, boolean, integer, text) to service_role;
grant execute on function public.admin_list_webhook_deliveries(integer) to authenticated, service_role;
grant execute on function public.admin_test_webhook(uuid) to authenticated, service_role;
grant execute on function public.render_automation_template(text, jsonb) to authenticated, service_role;
revoke all on function public.claim_webhook_deliveries(text, integer) from public, anon, authenticated;
revoke all on function public.finish_webhook_delivery(text, uuid, boolean, integer, text) from public, anon, authenticated;
