-- Fix b.city on admin_list_reservations & get_booking_form_token (city/commune live in business_locations)
-- Add business form_config + menu_pdf_path + restaurant menu ordering inside /r/$token

alter table public.businesses
  add column if not exists form_config jsonb not null default '{}'::jsonb,
  add column if not exists menu_pdf_path text not null default '';

alter table public.menu_items
  add column if not exists description text not null default '',
  add column if not exists image_path text not null default '';

create or replace function public.member_update_business_form_config(
  p_business_id uuid,
  p_form_config jsonb,
  p_menu_pdf_path text default null
)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if not public.is_business_member(p_business_id) and not public.is_admin() then
    raise exception 'Accès refusé';
  end if;
  update public.businesses
  set form_config = coalesce(p_form_config, '{}'::jsonb),
      menu_pdf_path = case when p_menu_pdf_path is null then menu_pdf_path else left(btrim(p_menu_pdf_path), 400) end,
      updated_at = now()
  where id = p_business_id;
end;
$$;

grant execute on function public.member_update_business_form_config(uuid, jsonb, text) to authenticated, service_role;

create or replace function public.member_get_business_form_config(p_business_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_row record;
begin
  if not public.is_business_member(p_business_id) and not public.is_admin() then
    raise exception 'Accès refusé';
  end if;
  select form_config, menu_pdf_path into v_row from public.businesses where id = p_business_id;
  if not found then return '{}'::jsonb; end if;
  return jsonb_build_object(
    'form_config', coalesce(v_row.form_config, '{}'::jsonb),
    'menu_pdf_path', coalesce(v_row.menu_pdf_path, '')
  );
end;
$$;

grant execute on function public.member_get_business_form_config(uuid) to authenticated, service_role;

-- Fix admin_list_reservations: join business_locations for city
create or replace function public.admin_list_reservations(
  p_query text,
  p_status text,
  p_kind text,
  p_limit integer,
  p_offset integer,
  p_business_id uuid default null,
  p_city text default '',
  p_category text default '',
  p_from date default null,
  p_to date default null
)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_query text := replace(replace(btrim(coalesce(p_query, '')), '%', ''), '_', '');
  v_city text := replace(replace(btrim(coalesce(p_city, '')), '%', ''), '_', '');
  v_limit integer := least(greatest(coalesce(p_limit, 40), 1), 100);
  v_offset integer := greatest(coalesce(p_offset, 0), 0);
begin
  perform public.assert_admin();
  return coalesce((
    select jsonb_agg(row_to_json(hit) order by hit.created_at desc)
    from (
      select * from (
        select
          'table'::text as kind, r.id,
          coalesce(nullif(btrim(r.reference), ''), public.nexora_booking_reference(r.id)) as reference,
          r.customer_name, b.name as business_name, b.id as business_id,
          coalesce(bl.city, '') as city, b.category::text as category, r.status::text as status,
          r.guests::text || ' pers.' as detail,
          to_char(r.reserved_on, 'YYYY-MM-DD') as reserved_on,
          to_char(r.reserved_at, 'HH24:MI') as reserved_at,
          to_char(r.reserved_on, 'YYYY-MM-DD') || ' ' || to_char(r.reserved_at, 'HH24:MI') as moment,
          r.created_at, r.customer_phone, r.customer_wa_id, r.notes, r.occasion,
          r.special_requests, r.seating_preference, r.table_preference, r.source, r.guests
        from public.table_reservations r
        join public.businesses b on b.id = r.business_id
        left join public.business_locations bl on bl.business_id = b.id
        union all
        select 'hotel', r.id, coalesce(nullif(btrim(r.reference), ''), public.nexora_booking_reference(r.id)),
          r.customer_name, b.name, b.id, coalesce(bl.city, ''), b.category::text, r.status::text,
          to_char(r.arrival, 'YYYY-MM-DD') || ' → ' || to_char(r.departure, 'YYYY-MM-DD'),
          to_char(r.arrival, 'YYYY-MM-DD'), '', to_char(r.arrival, 'YYYY-MM-DD'),
          r.created_at, r.customer_phone, r.customer_wa_id, r.notes, '', '', '', '', r.source, null
        from public.hotel_stays r
        join public.businesses b on b.id = r.business_id
        left join public.business_locations bl on bl.business_id = b.id
        union all
        select 'apartment', r.id, coalesce(nullif(btrim(r.reference), ''), public.nexora_booking_reference(r.id)),
          r.customer_name, b.name, b.id, coalesce(bl.city, ''), b.category::text, r.status::text,
          to_char(r.arrival, 'YYYY-MM-DD') || ' → ' || to_char(r.departure, 'YYYY-MM-DD'),
          to_char(r.arrival, 'YYYY-MM-DD'), '', to_char(r.arrival, 'YYYY-MM-DD'),
          r.created_at, r.customer_phone, r.customer_wa_id, r.notes, '', '', '', '', r.source, null
        from public.listing_stays r
        join public.businesses b on b.id = r.business_id
        left join public.business_locations bl on bl.business_id = b.id
        union all
        select 'beauty', r.id, coalesce(nullif(btrim(r.reference), ''), public.nexora_booking_reference(r.id)),
          r.customer_name, b.name, b.id, coalesce(bl.city, ''), b.category::text, r.status::text,
          to_char(r.starts_at, 'YYYY-MM-DD HH24:MI'),
          to_char(r.starts_at, 'YYYY-MM-DD'), to_char(r.starts_at, 'HH24:MI'),
          to_char(r.starts_at, 'YYYY-MM-DD HH24:MI'),
          r.created_at, r.customer_phone, r.customer_wa_id, r.notes, '', '', '', '', r.source, null
        from public.appointments r
        join public.businesses b on b.id = r.business_id
        left join public.business_locations bl on bl.business_id = b.id
      ) all_rows
      where (coalesce(p_kind, '') = '' or kind = p_kind)
        and (coalesce(p_status, '') = '' or status = p_status)
        and (p_business_id is null or business_id = p_business_id)
        and (coalesce(p_category, '') = '' or category = p_category)
        and (v_city = '' or city ilike '%' || v_city || '%')
        and (p_from is null or reserved_on::date >= p_from)
        and (p_to is null or reserved_on::date <= p_to)
        and (
          v_query = ''
          or customer_name ilike '%' || v_query || '%'
          or business_name ilike '%' || v_query || '%'
          or customer_phone ilike '%' || v_query || '%'
          or reference ilike '%' || v_query || '%'
        )
      order by created_at desc
      limit v_limit offset v_offset
    ) hit
  ), '[]'::jsonb);
end;
$$;

-- Fix get_booking_form_token: join business_locations, return form_config, menu_pdf_path, and restaurant menu items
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
  v_menu jsonb := '[]'::jsonb;
begin
  select * into v_row from public.booking_form_tokens where token = btrim(p_token);
  if not found then raise exception 'Lien invalide'; end if;
  if v_row.used_at is not null then raise exception 'Lien déjà utilisé'; end if;
  if v_row.expires_at < now() then raise exception 'Lien expiré'; end if;
  select b.id, b.name, b.category::text as category,
         coalesce(bl.city, '') as city, coalesce(bl.commune, '') as commune,
         coalesce(b.form_config, '{}'::jsonb) as form_config,
         coalesce(b.menu_pdf_path, '') as menu_pdf_path
  into v_business
  from public.businesses b
  left join public.business_locations bl on bl.business_id = b.id
  where b.id = v_row.business_id and b.active and b.status = 'approved';
  if not found then raise exception 'Établissement indisponible'; end if;

  if v_row.category = 'restaurant' then
    select coalesce(jsonb_agg(jsonb_build_object(
      'id', m.id,
      'name', m.name,
      'category', m.category,
      'description', m.description,
      'price_cents', m.price_cents
    ) order by m.category, m.name), '[]'::jsonb)
    into v_menu
    from public.menu_items m
    where m.business_id = v_row.business_id and m.available;
  elsif v_row.category = 'hotel' then
    select coalesce(jsonb_agg(jsonb_build_object(
      'id', r.id,
      'label', r.name || ' — ' || to_char(r.nightly_cents / 100.0, 'FM999990.00') || ' $/nuit',
      'price_cents', r.nightly_cents
    ) order by r.nightly_cents, r.name), '[]'::jsonb)
    into v_options
    from public.room_types r
    where r.business_id = v_row.business_id and r.published;
  elsif v_row.category = 'apartment' then
    select coalesce(jsonb_agg(jsonb_build_object(
      'id', l.id,
      'label', l.name || ' — ' || to_char(l.nightly_cents / 100.0, 'FM999990.00') || ' $/nuit',
      'price_cents', l.nightly_cents
    ) order by l.nightly_cents, l.name), '[]'::jsonb)
    into v_options
    from public.listings l
    where l.business_id = v_row.business_id and l.published;
  elsif v_row.category = 'beauty' then
    select coalesce(jsonb_agg(jsonb_build_object(
      'id', s.id,
      'label', s.name || ' — ' || to_char(s.price_cents / 100.0, 'FM999990.00') || ' $',
      'price_cents', s.price_cents
    ) order by s.name), '[]'::jsonb)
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
    'staff', v_staff,
    'menu_items', v_menu,
    'form_config', v_business.form_config,
    'menu_pdf_path', v_business.menu_pdf_path
  );
end;
$$;

-- Extend submit_booking_form_token to support real customer phone + restaurant food orders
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
  v_phone text;
  v_mode text;
  v_item jsonb;
  v_menu_row record;
  v_qty integer;
  v_total integer := 0;
begin
  select * into v_row from public.booking_form_tokens where token = btrim(p_token) for update;
  if not found then raise exception 'Lien invalide'; end if;
  if v_row.used_at is not null then raise exception 'Lien déjà utilisé'; end if;
  if v_row.expires_at < now() then raise exception 'Lien expiré'; end if;
  if char_length(btrim(coalesce(p_customer_name, ''))) < 2 then raise exception 'Nom du client requis'; end if;
  select name, timezone into v_business, v_tz from public.businesses where id = v_row.business_id;
  v_notes := left(coalesce(btrim(p_payload ->> 'special_requests'), ''), 1000);
  v_phone := left(coalesce(nullif(btrim(p_payload ->> 'contact'), ''), v_row.customer_phone, ''), 32);

  if v_row.category = 'restaurant' and coalesce(p_payload ->> 'kind', 'reservation') = 'order' then
    v_mode := coalesce(nullif(btrim(p_payload ->> 'mode'), ''), 'pickup');
    if v_mode not in ('dine_in', 'pickup', 'delivery') then
      raise exception 'Mode de commande invalide';
    end if;
    if jsonb_typeof(p_payload -> 'items') is distinct from 'array' or jsonb_array_length(p_payload -> 'items') = 0 then
      raise exception 'Sélectionnez au moins un plat du menu';
    end if;
    v_ref := 'CMD-' || nextval('public.food_order_ref_seq')::text;
    insert into public.food_orders (
      business_id, ref, customer_name, mode, total_cents, status
    ) values (
      v_row.business_id, v_ref, btrim(p_customer_name), v_mode::public.order_mode, 0, 'received'
    ) returning id into v_id;

    for v_item in select * from jsonb_array_elements(p_payload -> 'items') loop
      v_offer := (v_item ->> 'menu_item_id')::uuid;
      v_qty := coalesce((v_item ->> 'quantity')::integer, 0);
      if v_qty < 1 or v_qty > 50 then raise exception 'Quantité invalide'; end if;
      select id, name, price_cents into v_menu_row
      from public.menu_items
      where id = v_offer and business_id = v_row.business_id and available;
      if not found then raise exception 'Un plat sélectionné n''est plus disponible'; end if;
      insert into public.food_order_items (
        order_id, menu_item_id, name_snapshot, unit_price_cents, quantity
      ) values (
        v_id, v_menu_row.id, v_menu_row.name, v_menu_row.price_cents, v_qty
      );
      v_total := v_total + (v_menu_row.price_cents * v_qty);
    end loop;
    update public.food_orders set total_cents = v_total where id = v_id;

  elsif v_row.category = 'restaurant' then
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
      v_row.customer_wa_id, v_phone,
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
      v_row.customer_wa_id, v_phone, v_notes, 'whatsapp'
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
      v_row.customer_wa_id, v_phone, v_notes, 'whatsapp'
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
      raise exception 'Date, heure ou prestation invalide';
    end;
    select duration_minutes into v_duration
    from public.beauty_services
    where id = v_offer and business_id = v_row.business_id and active;
    if not found then raise exception 'Aucune prestation publiée ne correspond'; end if;
    v_start := ((v_on + v_at)::timestamp at time zone coalesce(nullif(v_tz, ''), 'Africa/Kinshasa'));
    v_finish := v_start + make_interval(mins => greatest(coalesce(v_duration, 30), 15));
    if v_staff is not null and exists (
      select 1 from public.appointments
      where staff_id = v_staff and status in ('pending', 'confirmed')
        and starts_at < v_finish and ends_at > v_start
    ) then
      raise exception 'Ce créneau est déjà réservé';
    end if;
    insert into public.appointments (
      business_id, service_id, staff_id, customer_name, starts_at, ends_at, status,
      customer_wa_id, customer_phone, notes, source
    ) values (
      v_row.business_id, v_offer, v_staff, btrim(p_customer_name), v_start, v_finish, 'pending',
      v_row.customer_wa_id, v_phone, v_notes, 'whatsapp'
    ) returning id into v_id;
    v_ref := public.nexora_booking_reference(v_id);
    update public.appointments set reference = v_ref where id = v_id;
  else
    raise exception 'Catégorie non prise en charge';
  end if;

  update public.booking_form_tokens set used_at = now() where id = v_row.id;

  if v_row.customer_wa_id <> '' then
    perform public.enqueue_whatsapp_outbound(
      v_row.customer_wa_id,
      'Votre demande (' || v_ref || ') chez ' || v_business || ' a bien été enregistrée. L''établissement va vous confirmer sur WhatsApp.',
      v_row.business_id,
      v_row.conversation_id
    );
  end if;

  return jsonb_build_object('reservation_id', v_id, 'reference', v_ref, 'total_cents', v_total);
end;
$$;
