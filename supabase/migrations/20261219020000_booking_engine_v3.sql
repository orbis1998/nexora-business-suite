-- NEXORA Booking Engine V3 (additive, backward-compatible migration)
-- 1. Multi-image galleries, structured attributes & typed options/variants/extras on all offer tables
-- 2. Server-validated selected_options & computed_total_cents on booking/order tables
-- 3. Enriched get_public_business_catalog & get_booking_form_token (including business cover/hero media)
-- 4. Clean test-session reset & instant preview token RPC without touching business data

alter table public.room_types
  add column if not exists gallery_paths jsonb not null default '[]'::jsonb,
  add column if not exists structured_attributes jsonb not null default '{}'::jsonb,
  add column if not exists offer_options jsonb not null default '[]'::jsonb,
  add column if not exists subcategory text not null default 'room';

alter table public.hotel_spaces
  add column if not exists gallery_paths jsonb not null default '[]'::jsonb,
  add column if not exists structured_attributes jsonb not null default '{}'::jsonb,
  add column if not exists offer_options jsonb not null default '[]'::jsonb;

alter table public.listings
  add column if not exists gallery_paths jsonb not null default '[]'::jsonb,
  add column if not exists structured_attributes jsonb not null default '{}'::jsonb,
  add column if not exists offer_options jsonb not null default '[]'::jsonb,
  add column if not exists property_type text not null default 'apartment';

alter table public.menu_items
  add column if not exists gallery_paths jsonb not null default '[]'::jsonb,
  add column if not exists structured_attributes jsonb not null default '{}'::jsonb,
  add column if not exists offer_options jsonb not null default '[]'::jsonb;

alter table public.beauty_services
  add column if not exists gallery_paths jsonb not null default '[]'::jsonb,
  add column if not exists structured_attributes jsonb not null default '{}'::jsonb,
  add column if not exists offer_options jsonb not null default '[]'::jsonb;

-- Structured selected options & server-validated totals on bookings/orders
alter table public.hotel_stays
  add column if not exists guests integer not null default 2,
  add column if not exists selected_options jsonb not null default '[]'::jsonb,
  add column if not exists computed_total_cents integer not null default 0;

alter table public.space_bookings
  add column if not exists selected_options jsonb not null default '[]'::jsonb,
  add column if not exists computed_total_cents integer not null default 0;

alter table public.listing_stays
  add column if not exists guests integer not null default 2,
  add column if not exists selected_options jsonb not null default '[]'::jsonb,
  add column if not exists computed_total_cents integer not null default 0;

alter table public.appointments
  add column if not exists selected_options jsonb not null default '[]'::jsonb,
  add column if not exists computed_total_cents integer not null default 0;

alter table public.table_reservations
  add column if not exists selected_options jsonb not null default '[]'::jsonb,
  add column if not exists computed_total_cents integer not null default 0;

alter table public.food_orders
  add column if not exists selected_options jsonb not null default '[]'::jsonb,
  add column if not exists computed_total_cents integer not null default 0;

-- Server-side option total validator (never trusts client-submitted prices)
create or replace function public.nexora_compute_options_cents(
  p_offer_options jsonb,
  p_selected jsonb,
  p_nights integer default 1,
  p_guests integer default 1
)
returns jsonb
language plpgsql
immutable
as $$
declare
  v_sel jsonb;
  v_opt jsonb;
  v_opt_id text;
  v_qty integer;
  v_price integer;
  v_mode text;
  v_line_cents integer;
  v_total integer := 0;
  v_normalized jsonb := '[]'::jsonb;
  v_nights integer := greatest(coalesce(p_nights, 1), 1);
  v_guests integer := greatest(coalesce(p_guests, 1), 1);
begin
  if jsonb_typeof(coalesce(p_offer_options, '[]'::jsonb)) <> 'array'
     or jsonb_typeof(coalesce(p_selected, '[]'::jsonb)) <> 'array' then
    return jsonb_build_object('total_cents', 0, 'items', '[]'::jsonb);
  end if;

  for v_sel in select * from jsonb_array_elements(p_selected) loop
    v_opt_id := coalesce(v_sel ->> 'id', '');
    v_qty := greatest(coalesce((v_sel ->> 'quantity')::integer, 1), 1);
    select elem into v_opt
    from jsonb_array_elements(p_offer_options) as elem
    where elem ->> 'id' = v_opt_id
    limit 1;
    if v_opt is not null then
      v_price := greatest(coalesce((v_opt ->> 'price_cents')::integer, 0), 0);
      v_mode := coalesce(nullif(v_opt ->> 'pricing_mode', ''), 'fixed');
      if v_opt ->> 'kind' = 'included' then
        v_line_cents := 0;
      elsif v_mode = 'per_night' then
        v_line_cents := v_price * v_nights * v_qty;
      elsif v_mode = 'per_guest_night' then
        v_line_cents := v_price * v_guests * v_nights * v_qty;
      elsif v_mode = 'per_guest' then
        v_line_cents := v_price * v_guests * v_qty;
      else
        v_line_cents := v_price * v_qty;
      end if;
      v_total := v_total + v_line_cents;
      v_normalized := v_normalized || jsonb_build_array(jsonb_build_object(
        'id', v_opt_id,
        'name', coalesce(v_opt ->> 'name', ''),
        'kind', coalesce(v_opt ->> 'kind', 'extra'),
        'pricing_mode', v_mode,
        'unit_price_cents', v_price,
        'quantity', v_qty,
        'line_total_cents', v_line_cents
      ));
    end if;
  end loop;

  return jsonb_build_object('total_cents', v_total, 'items', v_normalized);
end;
$$;

-- Enriched Unified Public Catalog RPC (includes gallery_paths, structured_attributes, offer_options)
create or replace function public.get_public_business_catalog(
  p_business_id uuid,
  p_offer_group text default null
)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_cat text;
  v_group text := lower(btrim(coalesce(p_offer_group, '')));
  v_items jsonb := '[]'::jsonb;
begin
  select category::text into v_cat
  from public.businesses
  where id = p_business_id and active and status = 'approved';
  if v_cat is null then return '[]'::jsonb; end if;

  if v_cat = 'restaurant' then
    select coalesce(jsonb_agg(jsonb_build_object(
      'id', m.id,
      'offer_kind', 'menu_item',
      'offer_group', 'menu',
      'name', m.name,
      'category', coalesce(nullif(m.category, ''), 'Plats'),
      'description', m.description,
      'image_path', m.image_path,
      'gallery_paths', m.gallery_paths,
      'price_cents', m.price_cents,
      'max_price_cents', null,
      'price_unit', 'item',
      'capacity', null,
      'duration_minutes', null,
      'amenities', '[]'::jsonb,
      'structured_attributes', m.structured_attributes,
      'offer_options', m.offer_options,
      'conditions', '',
      'available', m.available
    ) order by m.category, m.name), '[]'::jsonb) into v_items
    from public.menu_items m
    where m.business_id = p_business_id and m.available;

  elsif v_cat = 'hotel' then
    select coalesce(jsonb_agg(item order by item ->> 'offer_group', (item ->> 'price_cents')::integer, item ->> 'name'), '[]'::jsonb)
    into v_items
    from (
      select jsonb_build_object(
        'id', r.id,
        'offer_kind', 'room_type',
        'offer_group', 'room',
        'subcategory', coalesce(nullif(r.subcategory, ''), case when lower(r.name) like '%suite%' then 'suite' else 'room' end),
        'name', r.name,
        'category', case when coalesce(r.subcategory, '') = 'suite' or lower(r.name) like '%suite%' then 'Suites' else 'Chambres' end,
        'description', r.description,
        'image_path', r.image_path,
        'gallery_paths', r.gallery_paths,
        'price_cents', r.nightly_cents,
        'max_price_cents', null,
        'price_unit', 'night',
        'capacity', r.capacity,
        'beds', r.beds,
        'inventory', r.inventory,
        'duration_minutes', null,
        'amenities', r.amenities,
        'structured_attributes', r.structured_attributes,
        'offer_options', r.offer_options,
        'conditions', r.conditions,
        'available', r.published
      ) as item
      from public.room_types r
      where r.business_id = p_business_id and r.published
        and (v_group = '' or v_group = 'room' or v_group = 'rooms' or v_group = 'suite')
      union all
      select jsonb_build_object(
        'id', s.id,
        'offer_kind', 'hotel_space',
        'offer_group', 'space',
        'subcategory', 'space',
        'name', s.name,
        'category', 'Espaces & salles',
        'description', s.description,
        'image_path', s.image_path,
        'gallery_paths', s.gallery_paths,
        'price_cents', s.price_cents,
        'max_price_cents', null,
        'price_unit', s.price_unit,
        'capacity', s.capacity,
        'space_type', s.space_type,
        'duration_minutes', null,
        'amenities', s.amenities,
        'structured_attributes', s.structured_attributes,
        'offer_options', s.offer_options,
        'conditions', s.conditions,
        'available', s.published
      ) as item
      from public.hotel_spaces s
      where s.business_id = p_business_id and s.published
        and (v_group = '' or v_group = 'space' or v_group = 'spaces')
    ) combined;

  elsif v_cat = 'apartment' then
    select coalesce(jsonb_agg(jsonb_build_object(
      'id', l.id,
      'offer_kind', 'listing',
      'offer_group', 'listing',
      'subcategory', coalesce(nullif(l.property_type, ''), 'apartment'),
      'name', l.name,
      'category', case coalesce(l.property_type, '')
        when 'studio' then 'Studios'
        when 'villa' then 'Villas'
        else 'Appartements'
      end,
      'description', l.description,
      'image_path', l.image_path,
      'gallery_paths', l.gallery_paths,
      'price_cents', l.nightly_cents,
      'weekly_cents', l.weekly_cents,
      'deposit_cents', l.deposit_cents,
      'max_price_cents', null,
      'price_unit', 'night',
      'capacity', l.capacity,
      'bedrooms', l.bedrooms,
      'bathrooms', l.bathrooms,
      'duration_minutes', null,
      'amenities', l.amenities,
      'structured_attributes', l.structured_attributes,
      'offer_options', l.offer_options,
      'conditions', l.conditions,
      'available', l.published
    ) order by l.nightly_cents, l.name), '[]'::jsonb) into v_items
    from public.listings l
    where l.business_id = p_business_id and l.published;

  elsif v_cat = 'beauty' then
    select coalesce(jsonb_agg(jsonb_build_object(
      'id', s.id,
      'offer_kind', 'beauty_service',
      'offer_group', 'service',
      'name', s.name,
      'category', coalesce(nullif(s.category, ''), 'Prestations'),
      'description', s.description,
      'image_path', s.image_path,
      'gallery_paths', s.gallery_paths,
      'price_cents', s.price_cents,
      'max_price_cents', s.max_price_cents,
      'price_unit', 'service',
      'capacity', null,
      'duration_minutes', s.duration_minutes,
      'amenities', '[]'::jsonb,
      'structured_attributes', s.structured_attributes,
      'offer_options', s.offer_options,
      'conditions', '',
      'available', s.active
    ) order by s.category, s.name), '[]'::jsonb) into v_items
    from public.beauty_services s
    where s.business_id = p_business_id and s.active;
  end if;

  return v_items;
end;
$$;

-- Enrich get_booking_form_token with business hero/cover image & staff specialties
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
  v_staff jsonb := '[]'::jsonb;
  v_catalog jsonb := '[]'::jsonb;
  v_schema jsonb;
  v_cover text := '';
begin
  select * into v_row from public.booking_form_tokens where token = btrim(p_token);
  if not found then raise exception 'Lien invalide'; end if;
  if v_row.used_at is not null then raise exception 'Lien déjà utilisé'; end if;
  if v_row.expires_at < now() then raise exception 'Lien expiré'; end if;

  select b.id, b.name, b.category::text as category, coalesce(b.tagline, '') as tagline,
         coalesce(bl.city, '') as city, coalesce(bl.commune, '') as commune,
         coalesce(b.form_config, '{}'::jsonb) as form_config,
         coalesce(b.menu_pdf_path, '') as menu_pdf_path
  into v_business
  from public.businesses b
  left join public.business_locations bl on bl.business_id = b.id
  where b.id = v_row.business_id and b.active and b.status = 'approved';
  if not found then raise exception 'Établissement indisponible'; end if;

  select coalesce(object_path, '') into v_cover
  from public.business_media
  where business_id = v_row.business_id and media_type = 'image'
  order by is_cover desc, position asc, created_at asc
  limit 1;

  v_catalog := public.get_public_business_catalog(v_row.business_id, null);
  v_schema := public.get_resolved_form_schema(v_row.business_id, v_row.offer_group, v_row.offer_id);

  if v_row.category = 'beauty' then
    select coalesce(jsonb_agg(jsonb_build_object(
      'id', m.id,
      'label', m.name,
      'specialty', coalesce(m.specialty, ''),
      'hours', coalesce(m.hours_text, '')
    ) order by m.name), '[]'::jsonb)
    into v_staff
    from public.staff_members m
    where m.business_id = v_row.business_id and m.active;
  end if;

  return jsonb_build_object(
    'token', v_row.token,
    'business_id', v_business.id,
    'business_name', v_business.name,
    'tagline', v_business.tagline,
    'cover_path', coalesce(v_cover, ''),
    'category', v_row.category,
    'city', v_business.city,
    'commune', v_business.commune,
    'customer_phone', v_row.customer_phone,
    'expires_at', v_row.expires_at,
    'offer_id', v_row.offer_id,
    'offer_group', v_row.offer_group,
    'prefilled_data', coalesce(v_row.prefilled_data, '{}'::jsonb),
    'catalog', v_catalog,
    'staff', v_staff,
    'form_config', v_business.form_config,
    'form_schema', v_schema,
    'menu_pdf_path', v_business.menu_pdf_path
  );
end;
$$;

-- Upgrade submit_booking_form_token with server-validated option pricing across ALL domains!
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
  v_ref_type text;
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
  v_custom jsonb := coalesce(p_payload -> 'custom_answers', '{}'::jsonb);
  v_selected_opts jsonb := coalesce(p_payload -> 'selected_options', '[]'::jsonb);
  v_offer_opts jsonb := '[]'::jsonb;
  v_opt_calc jsonb;
  v_opt_cents integer := 0;
  v_norm_opts jsonb := '[]'::jsonb;
  v_kind text := coalesce(nullif(btrim(p_payload ->> 'kind'), ''), 'reservation');
  v_nights integer := 1;
  v_unit_cents integer := 0;
  v_schema jsonb;
  v_pay_policy text := 'pay_at_establishment';
  v_pay_amount integer := 0;
  v_payment_intent_id uuid;
begin
  select * into v_row from public.booking_form_tokens where token = btrim(p_token) for update;
  if not found then raise exception 'Lien invalide'; end if;
  if v_row.used_at is not null then raise exception 'Lien déjà utilisé'; end if;
  if v_row.expires_at < now() then raise exception 'Lien expiré'; end if;
  if char_length(btrim(coalesce(p_customer_name, ''))) < 2 then raise exception 'Nom du client requis'; end if;
  select name, timezone into v_business, v_tz from public.businesses where id = v_row.business_id;
  v_notes := left(coalesce(btrim(p_payload ->> 'special_requests'), ''), 1000);
  v_phone := left(coalesce(nullif(btrim(p_payload ->> 'contact'), ''), v_row.customer_phone, ''), 32);

  if v_row.category = 'restaurant' and v_kind = 'order' then
    v_ref_type := 'order';
    v_mode := coalesce(nullif(btrim(p_payload ->> 'mode'), ''), 'pickup');
    if v_mode not in ('dine_in', 'pickup', 'delivery') then raise exception 'Mode de commande invalide'; end if;
    if jsonb_typeof(p_payload -> 'items') is distinct from 'array' or jsonb_array_length(p_payload -> 'items') = 0 then
      raise exception 'Sélectionnez au moins un plat du menu';
    end if;
    v_ref := 'CMD-' || nextval('public.food_order_ref_seq')::text;
    insert into public.food_orders (
      business_id, ref, customer_name, mode, total_cents, status, custom_answers, selected_options
    ) values (
      v_row.business_id, v_ref, btrim(p_customer_name), v_mode::public.order_mode, 0, 'received', v_custom, '[]'::jsonb
    ) returning id into v_id;

    for v_item in select * from jsonb_array_elements(p_payload -> 'items') loop
      v_offer := (v_item ->> 'menu_item_id')::uuid;
      v_qty := coalesce((v_item ->> 'quantity')::integer, 0);
      if v_qty < 1 or v_qty > 50 then raise exception 'Quantité invalide'; end if;
      select id, name, price_cents, offer_options into v_menu_row
      from public.menu_items
      where id = v_offer and business_id = v_row.business_id and available;
      if not found then raise exception 'Un plat sélectionné n''est plus disponible'; end if;
      v_opt_calc := public.nexora_compute_options_cents(v_menu_row.offer_options, coalesce(v_item -> 'selected_options', '[]'::jsonb), 1, 1);
      v_opt_cents := coalesce((v_opt_calc ->> 'total_cents')::integer, 0);
      insert into public.food_order_items (
        order_id, menu_item_id, name_snapshot, unit_price_cents, quantity
      ) values (
        v_id, v_menu_row.id, v_menu_row.name, v_menu_row.price_cents + v_opt_cents, v_qty
      );
      v_total := v_total + ((v_menu_row.price_cents + v_opt_cents) * v_qty);
      v_norm_opts := v_norm_opts || coalesce(v_opt_calc -> 'items', '[]'::jsonb);
    end loop;
    update public.food_orders
      set total_cents = v_total,
          computed_total_cents = v_total,
          selected_options = v_norm_opts
    where id = v_id;

  elsif v_row.category = 'restaurant' then
    v_ref_type := 'table';
    begin
      v_on := (p_payload ->> 'date')::date;
      v_at := (p_payload ->> 'time')::time;
    exception when others then raise exception 'Date ou heure invalide'; end;
    v_guests := coalesce((p_payload ->> 'guests')::integer, 0);
    if v_guests < 1 or v_guests > 40 then raise exception 'Nombre de personnes invalide'; end if;
    select id into v_table
    from public.restaurant_tables
    where business_id = v_row.business_id and state <> 'out_of_service' and capacity >= v_guests
    order by capacity limit 1;
    if v_table is null then raise exception 'Aucune table adaptée'; end if;
    if exists (
      select 1 from public.table_reservations
      where table_id = v_table and reserved_on = v_on and reserved_at = v_at and status in ('pending', 'confirmed')
    ) then raise exception 'Ce créneau est déjà réservé'; end if;
    insert into public.table_reservations (
      business_id, table_id, customer_name, reserved_on, reserved_at, guests, status,
      customer_wa_id, customer_phone, notes, source, occasion, special_requests,
      seating_preference, table_preference, custom_answers, selected_options, computed_total_cents
    ) values (
      v_row.business_id, v_table, btrim(p_customer_name), v_on, v_at, v_guests, 'pending',
      v_row.customer_wa_id, v_phone,
      left(coalesce(btrim(p_payload ->> 'occasion'), '') || case when v_notes <> '' then ' · ' || v_notes else '' end, 1000),
      'whatsapp', left(coalesce(btrim(p_payload ->> 'occasion'), ''), 200), v_notes,
      left(coalesce(btrim(p_payload ->> 'seating_preference'), ''), 120),
      left(coalesce(btrim(p_payload ->> 'table_preference'), ''), 120),
      v_custom, '[]'::jsonb, 0
    ) returning id into v_id;
    v_ref := public.nexora_booking_reference(v_id);
    update public.table_reservations set reference = v_ref where id = v_id;

  elsif v_row.category = 'hotel' and v_kind = 'hotel_space' then
    v_ref_type := 'hotel_space';
    begin
      v_on := (p_payload ->> 'date')::date;
      v_at := nullif(btrim(coalesce(p_payload ->> 'time', '')), '')::time;
      v_offer := (p_payload ->> 'offer_id')::uuid;
    exception when others then raise exception 'Date ou espace invalide'; end;
    v_guests := greatest(coalesce((p_payload ->> 'guests')::integer, 10), 1);
    select price_cents, offer_options into v_unit_cents, v_offer_opts from public.hotel_spaces
    where id = v_offer and business_id = v_row.business_id and published;
    if not found then raise exception 'Aucun espace publié ne correspond'; end if;
    v_opt_calc := public.nexora_compute_options_cents(v_offer_opts, v_selected_opts, 1, v_guests);
    v_opt_cents := coalesce((v_opt_calc ->> 'total_cents')::integer, 0);
    v_norm_opts := coalesce(v_opt_calc -> 'items', '[]'::jsonb);
    v_total := coalesce(v_unit_cents, 0) + v_opt_cents;
    insert into public.space_bookings (
      business_id, space_id, customer_name, customer_phone, customer_wa_id,
      event_date, start_time, guests, notes, custom_answers, selected_options, computed_total_cents, status, source
    ) values (
      v_row.business_id, v_offer, btrim(p_customer_name), v_phone, v_row.customer_wa_id,
      v_on, v_at, v_guests, v_notes, v_custom, v_norm_opts, v_total, 'pending', 'whatsapp'
    ) returning id into v_id;
    v_ref := public.nexora_booking_reference(v_id);
    update public.space_bookings set reference = v_ref where id = v_id;

  elsif v_row.category = 'hotel' then
    v_ref_type := 'hotel';
    begin
      v_on := (p_payload ->> 'arrival')::date;
      v_end := (p_payload ->> 'departure')::date;
      v_offer := (p_payload ->> 'offer_id')::uuid;
    exception when others then raise exception 'Dates ou chambre invalides'; end;
    if v_on is null or v_end is null or v_end <= v_on then
      raise exception 'La date de départ doit suivre la date d''arrivée';
    end if;
    v_guests := greatest(coalesce((p_payload ->> 'guests')::integer, 2), 1);
    select inventory, nightly_cents, offer_options into v_inventory, v_unit_cents, v_offer_opts
    from public.room_types
    where id = v_offer and business_id = v_row.business_id and published;
    if not found then raise exception 'Aucune chambre publiée ne correspond'; end if;
    select count(*) into v_taken from public.hotel_stays
    where room_type_id = v_offer and status in ('pending', 'confirmed', 'checked_in')
      and arrival < v_end and v_on < departure;
    if v_taken >= v_inventory then raise exception 'Aucune disponibilité enregistrée pour ces dates'; end if;
    v_nights := greatest((v_end - v_on), 1);
    v_opt_calc := public.nexora_compute_options_cents(v_offer_opts, v_selected_opts, v_nights, v_guests);
    v_opt_cents := coalesce((v_opt_calc ->> 'total_cents')::integer, 0);
    v_norm_opts := coalesce(v_opt_calc -> 'items', '[]'::jsonb);
    v_total := (coalesce(v_unit_cents, 0) * v_nights) + v_opt_cents;
    insert into public.hotel_stays (
      business_id, room_type_id, customer_name, arrival, departure, guests, status,
      customer_wa_id, customer_phone, notes, source, custom_answers, selected_options, computed_total_cents
    ) values (
      v_row.business_id, v_offer, btrim(p_customer_name), v_on, v_end, v_guests, 'pending',
      v_row.customer_wa_id, v_phone, v_notes, 'whatsapp', v_custom, v_norm_opts, v_total
    ) returning id into v_id;
    v_ref := public.nexora_booking_reference(v_id);
    update public.hotel_stays set reference = v_ref where id = v_id;

  elsif v_row.category = 'apartment' then
    v_ref_type := 'apartment';
    begin
      v_on := (p_payload ->> 'arrival')::date;
      v_end := (p_payload ->> 'departure')::date;
      v_offer := (p_payload ->> 'offer_id')::uuid;
    exception when others then raise exception 'Dates ou logement invalides'; end;
    if v_on is null or v_end is null or v_end <= v_on then
      raise exception 'La date de départ doit suivre la date d''arrivée';
    end if;
    v_guests := greatest(coalesce((p_payload ->> 'guests')::integer, 2), 1);
    select nightly_cents, offer_options into v_unit_cents, v_offer_opts from public.listings
    where id = v_offer and business_id = v_row.business_id and published;
    if not found then raise exception 'Aucun logement publié ne correspond'; end if;
    if exists (
      select 1 from public.listing_stays
      where listing_id = v_offer and status in ('pending', 'confirmed')
        and arrival < v_end and v_on < departure
    ) then raise exception 'Aucune disponibilité enregistrée pour ces dates'; end if;
    v_nights := greatest((v_end - v_on), 1);
    v_opt_calc := public.nexora_compute_options_cents(v_offer_opts, v_selected_opts, v_nights, v_guests);
    v_opt_cents := coalesce((v_opt_calc ->> 'total_cents')::integer, 0);
    v_norm_opts := coalesce(v_opt_calc -> 'items', '[]'::jsonb);
    v_total := (coalesce(v_unit_cents, 0) * v_nights) + v_opt_cents;
    insert into public.listing_stays (
      business_id, listing_id, customer_name, arrival, departure, guests, status,
      customer_wa_id, customer_phone, notes, source, custom_answers, selected_options, computed_total_cents
    ) values (
      v_row.business_id, v_offer, btrim(p_customer_name), v_on, v_end, v_guests, 'pending',
      v_row.customer_wa_id, v_phone, v_notes, 'whatsapp', v_custom, v_norm_opts, v_total
    ) returning id into v_id;
    v_ref := public.nexora_booking_reference(v_id);
    update public.listing_stays set reference = v_ref where id = v_id;

  elsif v_row.category = 'beauty' then
    v_ref_type := 'beauty';
    begin
      v_on := (p_payload ->> 'date')::date;
      v_at := (p_payload ->> 'time')::time;
      v_offer := (p_payload ->> 'offer_id')::uuid;
      v_staff := nullif(p_payload ->> 'staff_id', '')::uuid;
    exception when others then raise exception 'Date, heure ou prestation invalide'; end;
    select duration_minutes, price_cents, offer_options into v_duration, v_unit_cents, v_offer_opts
    from public.beauty_services
    where id = v_offer and business_id = v_row.business_id and active;
    if not found then raise exception 'Aucune prestation publiée ne correspond'; end if;
    v_opt_calc := public.nexora_compute_options_cents(v_offer_opts, v_selected_opts, 1, 1);
    v_opt_cents := coalesce((v_opt_calc ->> 'total_cents')::integer, 0);
    v_norm_opts := coalesce(v_opt_calc -> 'items', '[]'::jsonb);
    v_total := coalesce(v_unit_cents, 0) + v_opt_cents;
    v_start := ((v_on + v_at)::timestamp at time zone coalesce(nullif(v_tz, ''), 'Africa/Kinshasa'));
    v_finish := v_start + make_interval(mins => greatest(coalesce(v_duration, 30), 15));
    if v_staff is not null and exists (
      select 1 from public.appointments
      where staff_id = v_staff and status in ('pending', 'confirmed')
        and starts_at < v_finish and ends_at > v_start
    ) then raise exception 'Ce créneau est déjà réservé'; end if;
    insert into public.appointments (
      business_id, service_id, staff_id, customer_name, starts_at, ends_at, status,
      customer_wa_id, customer_phone, notes, source, custom_answers, selected_options, computed_total_cents
    ) values (
      v_row.business_id, v_offer, v_staff, btrim(p_customer_name), v_start, v_finish, 'pending',
      v_row.customer_wa_id, v_phone, v_notes, 'whatsapp', v_custom, v_norm_opts, v_total
    ) returning id into v_id;
    v_ref := public.nexora_booking_reference(v_id);
    update public.appointments set reference = v_ref where id = v_id;
  else
    raise exception 'Catégorie non prise en charge';
  end if;

  update public.booking_form_tokens set used_at = now() where id = v_row.id;

  v_schema := public.get_resolved_form_schema(v_row.business_id, v_row.offer_group, v_offer);
  if v_schema is not null then
    v_pay_policy := coalesce(v_schema ->> 'payment_policy', 'pay_at_establishment');
    if v_pay_policy = 'full' then
      v_pay_amount := v_total;
    elsif v_pay_policy = 'fixed_deposit' then
      v_pay_amount := coalesce((v_schema ->> 'deposit_amount_cents')::integer, 0);
    elsif v_pay_policy = 'percent_deposit' then
      v_pay_amount := round(v_total * coalesce((v_schema ->> 'deposit_percent')::numeric, 0) / 100.0)::integer;
    end if;
  end if;

  if v_pay_policy in ('full', 'fixed_deposit', 'percent_deposit') and v_pay_amount > 0 then
    insert into public.booking_payment_intents (
      business_id, reference_type, reference_id, booking_reference, amount_cents, currency,
      policy, customer_phone, status, idempotency_key
    ) values (
      v_row.business_id, v_ref_type, v_id, v_ref, v_pay_amount, 'USD',
      v_pay_policy, v_phone, 'pending', v_ref_type || ':' || v_id::text
    ) returning id into v_payment_intent_id;
  end if;

  if v_row.journey_id is not null then
    update public.conversation_journeys
    set state = case when v_payment_intent_id is not null then 'PAYMENT_PENDING' else 'AWAITING_CONFIRMATION' end,
        updated_at = now()
    where id = v_row.journey_id;
  end if;

  if v_row.customer_wa_id <> '' then
    perform public.enqueue_whatsapp_outbound(
      v_row.customer_wa_id,
      'Votre demande (' || v_ref || ') chez ' || v_business || ' a bien été enregistrée.' ||
      case when v_payment_intent_id is not null then ' Un règlement Mobile Money reste en attente de confirmation.' else ' L''établissement va vous confirmer sur WhatsApp.' end,
      v_row.business_id,
      v_row.conversation_id
    );
  end if;

  return jsonb_build_object(
    'reservation_id', v_id,
    'reference', v_ref,
    'reference_type', v_ref_type,
    'total_cents', v_total,
    'selected_options', v_norm_opts,
    'payment_required', (v_payment_intent_id is not null),
    'payment_intent_id', v_payment_intent_id,
    'payment_amount_cents', v_pay_amount,
    'payment_policy', v_pay_policy
  );
end;
$$;

-- Section 7: Reset conversation journey & mint a fresh clean test Web App session WITHOUT touching any business data!
create or replace function public.member_create_clean_test_session(
  p_business_id uuid,
  p_reset_customer_wa_id text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_cat text;
  v_token text;
  v_reset_count integer := 0;
begin
  if not public.is_business_member(p_business_id)
     and not coalesce(public.is_platform_admin(auth.uid()), false) then
    raise exception 'Accès refusé';
  end if;
  select category::text into v_cat from public.businesses where id = p_business_id;
  if v_cat is null then raise exception 'Établissement introuvable'; end if;

  -- Reset stale journey states only (NEVER touches reservations, offers, menus, or business config!)
  if btrim(coalesce(p_reset_customer_wa_id, '')) <> '' then
    delete from public.conversation_journeys
    where customer_wa_id = btrim(p_reset_customer_wa_id) or business_id = p_business_id;
    get diagnostics v_reset_count = row_count;
  else
    delete from public.conversation_journeys where business_id = p_business_id;
    get diagnostics v_reset_count = row_count;
  end if;

  v_token := encode(gen_random_bytes(18), 'hex');
  insert into public.booking_form_tokens (
    token, business_id, category, customer_wa_id, customer_phone, prefilled_data, expires_at
  ) values (
    v_token, p_business_id, v_cat, '', '', '{}'::jsonb, now() + interval '180 minutes'
  );

  return jsonb_build_object(
    'token', v_token,
    'reset_journeys', v_reset_count,
    'category', v_cat
  );
end;
$$;
grant execute on function public.member_create_clean_test_session(uuid, text) to authenticated, service_role;
