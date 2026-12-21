-- NEXORA V2 Major Restructure (backward-compatible, additive migration)
-- 1. Enrich offer tables + add hotel_spaces & space_bookings
-- 2. Dynamic Form Builder schemas (business / offer_group / offer)
-- 3. Conversation Journey state machine table
-- 4. Structured custom_answers on all booking/order tables
-- 5. Mobile Money payment intents (server-verified only)

alter table public.room_types
  add column if not exists capacity integer not null default 2,
  add column if not exists beds text not null default '',
  add column if not exists amenities jsonb not null default '[]'::jsonb,
  add column if not exists conditions text not null default '';

alter table public.listings
  add column if not exists bathrooms integer not null default 1,
  add column if not exists amenities jsonb not null default '[]'::jsonb,
  add column if not exists conditions text not null default '';

alter table public.beauty_services
  add column if not exists max_price_cents integer;

alter table public.table_reservations add column if not exists custom_answers jsonb not null default '{}'::jsonb;
alter table public.hotel_stays add column if not exists custom_answers jsonb not null default '{}'::jsonb;
alter table public.listing_stays add column if not exists custom_answers jsonb not null default '{}'::jsonb;
alter table public.appointments add column if not exists custom_answers jsonb not null default '{}'::jsonb;
alter table public.food_orders add column if not exists custom_answers jsonb not null default '{}'::jsonb;

-- Hotel bookable spaces (conference room, reception hall, event space, pool, etc.) — distinct from rooms
create table if not exists public.hotel_spaces (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses (id) on delete cascade,
  name text not null,
  space_type text not null default 'conference',
  description text not null default '',
  image_path text not null default '',
  price_cents integer not null default 0,
  price_unit text not null default 'day',
  capacity integer not null default 20,
  amenities jsonb not null default '[]'::jsonb,
  conditions text not null default '',
  published boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint hotel_spaces_price check (price_cents >= 0),
  constraint hotel_spaces_capacity check (capacity > 0)
);

alter table public.hotel_spaces enable row level security;
drop policy if exists hotel_spaces_member on public.hotel_spaces;
create policy hotel_spaces_member on public.hotel_spaces
  for all to authenticated
  using (public.is_business_member(business_id) or coalesce(public.is_platform_admin(auth.uid()), false))
  with check (public.is_business_member(business_id) or coalesce(public.is_platform_admin(auth.uid()), false));
grant select, insert, update, delete on public.hotel_spaces to authenticated, service_role;

create table if not exists public.space_bookings (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses (id) on delete cascade,
  space_id uuid not null references public.hotel_spaces (id) on delete restrict,
  reference text not null default '',
  customer_name text not null,
  customer_phone text not null default '',
  customer_wa_id text not null default '',
  event_date date not null,
  start_time time,
  guests integer not null default 10,
  notes text not null default '',
  custom_answers jsonb not null default '{}'::jsonb,
  status public.booking_status not null default 'pending',
  source text not null default 'whatsapp',
  viewed_at timestamptz,
  internal_notes text not null default '',
  created_at timestamptz not null default now()
);

alter table public.space_bookings enable row level security;
drop policy if exists space_bookings_member on public.space_bookings;
create policy space_bookings_member on public.space_bookings
  for all to authenticated
  using (public.is_business_member(business_id) or coalesce(public.is_platform_admin(auth.uid()), false))
  with check (public.is_business_member(business_id) or coalesce(public.is_platform_admin(auth.uid()), false));
grant select, insert, update on public.space_bookings to authenticated, service_role;

-- Dynamic Form Builder Schemas (per business, per offer group, or per specific offer)
create table if not exists public.business_form_schemas (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses (id) on delete cascade,
  scope text not null default 'business' check (scope in ('business', 'offer_group', 'offer')),
  offer_group text not null default '',
  offer_id uuid,
  title text not null default 'Formulaire de demande',
  description text not null default '',
  sections jsonb not null default '[]'::jsonb,
  payment_policy text not null default 'pay_at_establishment'
    check (payment_policy in ('pay_at_establishment', 'pay_on_arrival', 'pay_on_delivery', 'fixed_deposit', 'percent_deposit', 'full')),
  deposit_amount_cents integer not null default 0,
  deposit_percent integer not null default 0,
  mobile_money_operators jsonb not null default '["mpesa","airtel_money","orange_money","afrimoney"]'::jsonb,
  enabled boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_business_form_schemas_biz on public.business_form_schemas (business_id, scope, offer_group);
alter table public.business_form_schemas enable row level security;
drop policy if exists business_form_schemas_member on public.business_form_schemas;
create policy business_form_schemas_member on public.business_form_schemas
  for all to authenticated
  using (public.is_business_member(business_id) or coalesce(public.is_platform_admin(auth.uid()), false))
  with check (public.is_business_member(business_id) or coalesce(public.is_platform_admin(auth.uid()), false));
grant select, insert, update, delete on public.business_form_schemas to authenticated, service_role;

-- Persisted Conversation Journey State Machine (shared across text, voice_note, call, web)
create table if not exists public.conversation_journeys (
  id uuid primary key default gen_random_uuid(),
  conversation_id uuid unique,
  customer_wa_id text not null default '',
  channel text not null default 'whatsapp_text',
  state text not null default 'DISCOVERY' check (state in (
    'DISCOVERY', 'ESTABLISHMENT_SELECTED', 'OFFERS_PRESENTED', 'OFFER_SELECTED',
    'FORM_IN_PROGRESS', 'FORM_COMPLETED', 'SUMMARY_PENDING', 'AWAITING_CONFIRMATION',
    'PAYMENT_PENDING', 'COMPLETED', 'CANCELLED', 'ABANDONED', 'UNAVAILABLE', 'HUMAN_HANDOFF'
  )),
  requested_category text not null default '',
  requested_operation text not null default '',
  business_id uuid references public.businesses (id) on delete set null,
  offer_group text not null default '',
  selected_offer_id uuid,
  selected_offer_name text not null default '',
  selected_offer_price_cents integer,
  prefilled_data jsonb not null default '{}'::jsonb,
  last_message_id text not null default '',
  updated_at timestamptz not null default now(),
  created_at timestamptz not null default now()
);

create index if not exists idx_conversation_journeys_wa on public.conversation_journeys (customer_wa_id, updated_at desc);
alter table public.conversation_journeys enable row level security;
grant all on public.conversation_journeys to service_role;
grant select on public.conversation_journeys to authenticated;

-- Extend booking_form_tokens for pre-selected offers, prefilled voice/text data & journey sync
alter table public.booking_form_tokens
  add column if not exists offer_id uuid,
  add column if not exists offer_group text not null default '',
  add column if not exists prefilled_data jsonb not null default '{}'::jsonb,
  add column if not exists journey_id uuid references public.conversation_journeys (id) on delete set null;

-- Mobile Money Payment Intents (never marked paid without trusted server provider confirmation)
create table if not exists public.booking_payment_intents (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses (id) on delete cascade,
  reference_type text not null check (reference_type in ('table', 'hotel', 'hotel_space', 'apartment', 'beauty', 'order')),
  reference_id uuid not null,
  booking_reference text not null default '',
  amount_cents integer not null check (amount_cents >= 0),
  currency text not null default 'USD',
  policy text not null default 'full',
  country text not null default 'CD',
  operator text not null default '',
  customer_phone text not null default '',
  ussd_code text not null default '',
  instructions text not null default '',
  status text not null default 'pending' check (status in (
    'pending', 'initiated', 'verifying', 'paid', 'failed', 'expired', 'refunded'
  )),
  provider text not null default 'mobile_money',
  provider_reference text not null default '',
  idempotency_key text unique,
  expires_at timestamptz not null default (now() + interval '45 minutes'),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_booking_payment_intents_ref on public.booking_payment_intents (reference_type, reference_id);
alter table public.booking_payment_intents enable row level security;
drop policy if exists booking_payment_intents_member on public.booking_payment_intents;
create policy booking_payment_intents_member on public.booking_payment_intents
  for select to authenticated
  using (public.is_business_member(business_id) or coalesce(public.is_platform_admin(auth.uid()), false));
grant all on public.booking_payment_intents to service_role;
grant select on public.booking_payment_intents to authenticated;

-- Unified Public Catalog RPC (works across restaurant, hotel rooms, hotel spaces, apartments, beauty)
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
      'category', coalesce(nullif(m.category, ''), 'Menu'),
      'description', m.description,
      'image_path', m.image_path,
      'price_cents', m.price_cents,
      'max_price_cents', null,
      'price_unit', 'item',
      'capacity', null,
      'duration_minutes', null,
      'amenities', '[]'::jsonb,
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
        'name', r.name,
        'category', 'Chambres',
        'description', r.description,
        'image_path', r.image_path,
        'price_cents', r.nightly_cents,
        'max_price_cents', null,
        'price_unit', 'night',
        'capacity', r.capacity,
        'beds', r.beds,
        'inventory', r.inventory,
        'duration_minutes', null,
        'amenities', r.amenities,
        'conditions', r.conditions,
        'available', r.published
      ) as item
      from public.room_types r
      where r.business_id = p_business_id and r.published
        and (v_group = '' or v_group = 'room' or v_group = 'rooms')
      union all
      select jsonb_build_object(
        'id', s.id,
        'offer_kind', 'hotel_space',
        'offer_group', 'space',
        'name', s.name,
        'category', 'Espaces & salles',
        'description', s.description,
        'image_path', s.image_path,
        'price_cents', s.price_cents,
        'max_price_cents', null,
        'price_unit', s.price_unit,
        'capacity', s.capacity,
        'space_type', s.space_type,
        'duration_minutes', null,
        'amenities', s.amenities,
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
      'name', l.name,
      'category', 'Logements',
      'description', l.description,
      'image_path', l.image_path,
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
      'price_cents', s.price_cents,
      'max_price_cents', s.max_price_cents,
      'price_unit', 'service',
      'capacity', null,
      'duration_minutes', s.duration_minutes,
      'amenities', '[]'::jsonb,
      'conditions', '',
      'available', s.active
    ) order by s.category, s.name), '[]'::jsonb) into v_items
    from public.beauty_services s
    where s.business_id = p_business_id and s.active;
  end if;

  return v_items;
end;
$$;
grant execute on function public.get_public_business_catalog(uuid, text) to anon, authenticated, service_role;

-- Public Form Schema resolver (priority: offer-specific > offer_group > business default)
create or replace function public.get_resolved_form_schema(
  p_business_id uuid,
  p_offer_group text default '',
  p_offer_id uuid default null
)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_row public.business_form_schemas%rowtype;
begin
  if p_offer_id is not null then
    select * into v_row from public.business_form_schemas
    where business_id = p_business_id and enabled and scope = 'offer' and offer_id = p_offer_id
    order by updated_at desc limit 1;
    if found then return to_jsonb(v_row); end if;
  end if;

  if btrim(coalesce(p_offer_group, '')) <> '' then
    select * into v_row from public.business_form_schemas
    where business_id = p_business_id and enabled and scope = 'offer_group' and lower(offer_group) = lower(btrim(p_offer_group))
    order by updated_at desc limit 1;
    if found then return to_jsonb(v_row); end if;
  end if;

  select * into v_row from public.business_form_schemas
  where business_id = p_business_id and enabled and scope = 'business'
  order by updated_at desc limit 1;
  if found then return to_jsonb(v_row); end if;

  return null;
end;
$$;
grant execute on function public.get_resolved_form_schema(uuid, text, uuid) to anon, authenticated, service_role;

-- Member CRUD RPCs for Form Builder schemas
create or replace function public.member_list_form_schemas(p_business_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  if not public.is_business_member(p_business_id)
     and not coalesce(public.is_platform_admin(auth.uid()), false) then
    raise exception 'Accès refusé';
  end if;
  return coalesce((
    select jsonb_agg(to_jsonb(s) order by s.scope, s.offer_group, s.updated_at desc)
    from public.business_form_schemas s
    where s.business_id = p_business_id
  ), '[]'::jsonb);
end;
$$;
grant execute on function public.member_list_form_schemas(uuid) to authenticated, service_role;

create or replace function public.member_save_form_schema(
  p_id uuid,
  p_business_id uuid,
  p_scope text,
  p_offer_group text,
  p_offer_id uuid,
  p_title text,
  p_description text,
  p_sections jsonb,
  p_payment_policy text default 'pay_at_establishment',
  p_deposit_amount_cents integer default 0,
  p_deposit_percent integer default 0,
  p_mobile_money_operators jsonb default '["mpesa","airtel_money","orange_money","afrimoney"]'::jsonb,
  p_enabled boolean default true
)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_id uuid;
begin
  if not public.is_business_member(p_business_id)
     and not coalesce(public.is_platform_admin(auth.uid()), false) then
    raise exception 'Accès refusé';
  end if;
  if p_id is null then
    insert into public.business_form_schemas (
      business_id, scope, offer_group, offer_id, title, description, sections,
      payment_policy, deposit_amount_cents, deposit_percent, mobile_money_operators, enabled
    ) values (
      p_business_id, coalesce(nullif(p_scope, ''), 'business'), coalesce(p_offer_group, ''), p_offer_id,
      left(coalesce(nullif(btrim(p_title), ''), 'Formulaire de demande'), 140),
      left(coalesce(p_description, ''), 600),
      coalesce(p_sections, '[]'::jsonb),
      coalesce(nullif(p_payment_policy, ''), 'pay_at_establishment'),
      greatest(coalesce(p_deposit_amount_cents, 0), 0),
      least(greatest(coalesce(p_deposit_percent, 0), 0), 100),
      coalesce(p_mobile_money_operators, '["mpesa","airtel_money","orange_money","afrimoney"]'::jsonb),
      coalesce(p_enabled, true)
    ) returning id into v_id;
  else
    update public.business_form_schemas
    set scope = coalesce(nullif(p_scope, ''), scope),
        offer_group = coalesce(p_offer_group, offer_group),
        offer_id = p_offer_id,
        title = left(coalesce(nullif(btrim(p_title), ''), title), 140),
        description = left(coalesce(p_description, ''), 600),
        sections = coalesce(p_sections, sections),
        payment_policy = coalesce(nullif(p_payment_policy, ''), payment_policy),
        deposit_amount_cents = greatest(coalesce(p_deposit_amount_cents, 0), 0),
        deposit_percent = least(greatest(coalesce(p_deposit_percent, 0), 0), 100),
        mobile_money_operators = coalesce(p_mobile_money_operators, mobile_money_operators),
        enabled = coalesce(p_enabled, true),
        updated_at = now()
    where id = p_id and business_id = p_business_id
    returning id into v_id;
  end if;
  return v_id;
end;
$$;
grant execute on function public.member_save_form_schema(uuid, uuid, text, text, uuid, text, text, jsonb, text, integer, integer, jsonb, boolean) to authenticated, service_role;

create or replace function public.member_delete_form_schema(p_id uuid, p_business_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if not public.is_business_member(p_business_id)
     and not coalesce(public.is_platform_admin(auth.uid()), false) then
    raise exception 'Accès refusé';
  end if;
  delete from public.business_form_schemas where id = p_id and business_id = p_business_id;
end;
$$;
grant execute on function public.member_delete_form_schema(uuid, uuid) to authenticated, service_role;

-- Conversation Journey state RPCs (service_role from OpenWA / AI engine)
create or replace function public.get_conversation_journey(p_conversation_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_row public.conversation_journeys%rowtype;
begin
  select * into v_row from public.conversation_journeys where conversation_id = p_conversation_id;
  if not found then return null; end if;
  return to_jsonb(v_row);
end;
$$;
grant execute on function public.get_conversation_journey(uuid) to service_role, authenticated;

create or replace function public.upsert_conversation_journey(
  p_conversation_id uuid,
  p_customer_wa_id text,
  p_channel text,
  p_state text,
  p_requested_category text default '',
  p_requested_operation text default '',
  p_business_id uuid default null,
  p_offer_group text default '',
  p_selected_offer_id uuid default null,
  p_selected_offer_name text default '',
  p_selected_offer_price_cents integer default null,
  p_prefilled_data jsonb default '{}'::jsonb,
  p_last_message_id text default ''
)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_id uuid;
begin
  insert into public.conversation_journeys (
    conversation_id, customer_wa_id, channel, state, requested_category, requested_operation,
    business_id, offer_group, selected_offer_id, selected_offer_name, selected_offer_price_cents,
    prefilled_data, last_message_id, updated_at
  ) values (
    p_conversation_id, coalesce(p_customer_wa_id, ''), coalesce(nullif(p_channel, ''), 'whatsapp_text'),
    coalesce(nullif(p_state, ''), 'DISCOVERY'), coalesce(p_requested_category, ''), coalesce(p_requested_operation, ''),
    p_business_id, coalesce(p_offer_group, ''), p_selected_offer_id, coalesce(p_selected_offer_name, ''),
    p_selected_offer_price_cents, coalesce(p_prefilled_data, '{}'::jsonb), coalesce(p_last_message_id, ''), now()
  )
  on conflict (conversation_id) do update
  set channel = coalesce(nullif(excluded.channel, ''), conversation_journeys.channel),
      state = excluded.state,
      requested_category = case when excluded.requested_category <> '' then excluded.requested_category else conversation_journeys.requested_category end,
      requested_operation = case when excluded.requested_operation <> '' then excluded.requested_operation else conversation_journeys.requested_operation end,
      business_id = coalesce(excluded.business_id, conversation_journeys.business_id),
      offer_group = case when excluded.offer_group <> '' then excluded.offer_group else conversation_journeys.offer_group end,
      selected_offer_id = coalesce(excluded.selected_offer_id, conversation_journeys.selected_offer_id),
      selected_offer_name = case when excluded.selected_offer_name <> '' then excluded.selected_offer_name else conversation_journeys.selected_offer_name end,
      selected_offer_price_cents = coalesce(excluded.selected_offer_price_cents, conversation_journeys.selected_offer_price_cents),
      prefilled_data = conversation_journeys.prefilled_data || coalesce(excluded.prefilled_data, '{}'::jsonb),
      last_message_id = case when excluded.last_message_id <> '' then excluded.last_message_id else conversation_journeys.last_message_id end,
      updated_at = now()
  returning id into v_id;
  return v_id;
end;
$$;
grant execute on function public.upsert_conversation_journey(uuid, text, text, text, text, text, uuid, text, uuid, text, integer, jsonb, text) to service_role, authenticated;

-- Update create_booking_form_token with optional offer & prefilled_data support (keeping backward-compatible defaults)
drop function if exists public.create_booking_form_token(uuid, text, text, text, uuid, integer);
create or replace function public.create_booking_form_token(
  p_business_id uuid,
  p_category text,
  p_customer_wa_id text default '',
  p_customer_phone text default '',
  p_conversation_id uuid default null,
  p_ttl_minutes integer default 120,
  p_offer_id uuid default null,
  p_offer_group text default '',
  p_prefilled_data jsonb default '{}'::jsonb,
  p_journey_id uuid default null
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
  if v_category is null then raise exception 'Établissement non autorisé'; end if;
  v_token := encode(gen_random_bytes(18), 'hex');
  insert into public.booking_form_tokens (
    token, business_id, category, customer_wa_id, customer_phone, conversation_id,
    offer_id, offer_group, prefilled_data, journey_id, expires_at
  ) values (
    v_token, p_business_id, v_category,
    left(coalesce(btrim(p_customer_wa_id), ''), 80),
    left(coalesce(btrim(p_customer_phone), ''), 32),
    p_conversation_id,
    p_offer_id,
    left(coalesce(btrim(p_offer_group), ''), 40),
    coalesce(p_prefilled_data, '{}'::jsonb),
    p_journey_id,
    now() + make_interval(mins => least(greatest(coalesce(p_ttl_minutes, 120), 15), 1440))
  );
  return v_token;
end;
$$;
grant execute on function public.create_booking_form_token(uuid, text, text, text, uuid, integer, uuid, text, jsonb, uuid) to authenticated, service_role;

-- Enriched get_booking_form_token: returns unified catalog, resolved Form Builder schema, prefilled_data, payment policy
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

  v_catalog := public.get_public_business_catalog(v_row.business_id, null);
  v_schema := public.get_resolved_form_schema(v_row.business_id, v_row.offer_group, v_row.offer_id);

  if v_row.category = 'beauty' then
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

-- Enriched submit_booking_form_token: supports hotel_space, custom_answers, journey sync & optional payment intent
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
      business_id, ref, customer_name, mode, total_cents, status, custom_answers
    ) values (
      v_row.business_id, v_ref, btrim(p_customer_name), v_mode::public.order_mode, 0, 'received', v_custom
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
      seating_preference, table_preference, custom_answers
    ) values (
      v_row.business_id, v_table, btrim(p_customer_name), v_on, v_at, v_guests, 'pending',
      v_row.customer_wa_id, v_phone,
      left(coalesce(btrim(p_payload ->> 'occasion'), '') || case when v_notes <> '' then ' · ' || v_notes else '' end, 1000),
      'whatsapp', left(coalesce(btrim(p_payload ->> 'occasion'), ''), 200), v_notes,
      left(coalesce(btrim(p_payload ->> 'seating_preference'), ''), 120),
      left(coalesce(btrim(p_payload ->> 'table_preference'), ''), 120),
      v_custom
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
    select price_cents into v_unit_cents from public.hotel_spaces
    where id = v_offer and business_id = v_row.business_id and published;
    if not found then raise exception 'Aucun espace publié ne correspond'; end if;
    v_total := coalesce(v_unit_cents, 0);
    insert into public.space_bookings (
      business_id, space_id, customer_name, customer_phone, customer_wa_id,
      event_date, start_time, guests, notes, custom_answers, status, source
    ) values (
      v_row.business_id, v_offer, btrim(p_customer_name), v_phone, v_row.customer_wa_id,
      v_on, v_at, v_guests, v_notes, v_custom, 'pending', 'whatsapp'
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
    select inventory, nightly_cents into v_inventory, v_unit_cents
    from public.room_types
    where id = v_offer and business_id = v_row.business_id and published;
    if not found then raise exception 'Aucune chambre publiée ne correspond'; end if;
    select count(*) into v_taken from public.hotel_stays
    where room_type_id = v_offer and status in ('pending', 'confirmed', 'checked_in')
      and arrival < v_end and v_on < departure;
    if v_taken >= v_inventory then raise exception 'Aucune disponibilité enregistrée pour ces dates'; end if;
    v_nights := greatest((v_end - v_on), 1);
    v_total := coalesce(v_unit_cents, 0) * v_nights;
    insert into public.hotel_stays (
      business_id, room_type_id, customer_name, arrival, departure, status,
      customer_wa_id, customer_phone, notes, source, custom_answers
    ) values (
      v_row.business_id, v_offer, btrim(p_customer_name), v_on, v_end, 'pending',
      v_row.customer_wa_id, v_phone, v_notes, 'whatsapp', v_custom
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
    select nightly_cents into v_unit_cents from public.listings
    where id = v_offer and business_id = v_row.business_id and published;
    if not found then raise exception 'Aucun logement publié ne correspond'; end if;
    if exists (
      select 1 from public.listing_stays
      where listing_id = v_offer and status in ('pending', 'confirmed')
        and arrival < v_end and v_on < departure
    ) then raise exception 'Aucune disponibilité enregistrée pour ces dates'; end if;
    v_nights := greatest((v_end - v_on), 1);
    v_total := coalesce(v_unit_cents, 0) * v_nights;
    insert into public.listing_stays (
      business_id, listing_id, customer_name, arrival, departure, status,
      customer_wa_id, customer_phone, notes, source, custom_answers
    ) values (
      v_row.business_id, v_offer, btrim(p_customer_name), v_on, v_end, 'pending',
      v_row.customer_wa_id, v_phone, v_notes, 'whatsapp', v_custom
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
    select duration_minutes, price_cents into v_duration, v_unit_cents
    from public.beauty_services
    where id = v_offer and business_id = v_row.business_id and active;
    if not found then raise exception 'Aucune prestation publiée ne correspond'; end if;
    v_total := coalesce(v_unit_cents, 0);
    v_start := ((v_on + v_at)::timestamp at time zone coalesce(nullif(v_tz, ''), 'Africa/Kinshasa'));
    v_finish := v_start + make_interval(mins => greatest(coalesce(v_duration, 30), 15));
    if v_staff is not null and exists (
      select 1 from public.appointments
      where staff_id = v_staff and status in ('pending', 'confirmed')
        and starts_at < v_finish and ends_at > v_start
    ) then raise exception 'Ce créneau est déjà réservé'; end if;
    insert into public.appointments (
      business_id, service_id, staff_id, customer_name, starts_at, ends_at, status,
      customer_wa_id, customer_phone, notes, source, custom_answers
    ) values (
      v_row.business_id, v_offer, v_staff, btrim(p_customer_name), v_start, v_finish, 'pending',
      v_row.customer_wa_id, v_phone, v_notes, 'whatsapp', v_custom
    ) returning id into v_id;
    v_ref := public.nexora_booking_reference(v_id);
    update public.appointments set reference = v_ref where id = v_id;
  else
    raise exception 'Catégorie non prise en charge';
  end if;

  update public.booking_form_tokens set used_at = now() where id = v_row.id;

  -- Check if payment policy requires Mobile Money intent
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
    'payment_required', (v_payment_intent_id is not null),
    'payment_intent_id', v_payment_intent_id,
    'payment_amount_cents', v_pay_amount,
    'payment_policy', v_pay_policy
  );
end;
$$;

-- Mobile Money Payment initiation (never marks paid — only server webhook/provider API can mark paid!)
create or replace function public.initiate_mobile_money_payment(
  p_intent_id uuid,
  p_country text,
  p_operator text,
  p_phone text
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_row public.booking_payment_intents%rowtype;
  v_op text := lower(btrim(coalesce(p_operator, '')));
  v_phone text := regexp_replace(coalesce(p_phone, ''), '[^0-9+]', '', 'g');
  v_ussd text := '';
  v_instr text := '';
begin
  select * into v_row from public.booking_payment_intents where id = p_intent_id for update;
  if not found then raise exception 'Intention de paiement introuvable'; end if;
  if v_row.status = 'paid' then return to_jsonb(v_row); end if;
  if v_row.expires_at < now() then
    update public.booking_payment_intents set status = 'expired', updated_at = now() where id = p_intent_id returning * into v_row;
    return to_jsonb(v_row);
  end if;
  if char_length(v_phone) < 8 then raise exception 'Numéro Mobile Money invalide'; end if;

  if v_op = 'mpesa' then
    v_ussd := '*1122#';
    v_instr := 'Composez *1122# sur votre téléphone Vodacom M-Pesa ou validez la notification push pour confirmer le paiement.';
  elsif v_op = 'airtel_money' then
    v_ussd := '*501#';
    v_instr := 'Composez *501# sur votre ligne Airtel Money puis saisissez votre code PIN pour autoriser le règlement.';
  elsif v_op = 'orange_money' then
    v_ussd := '*144#';
    v_instr := 'Composez *144# sur Orange Money et validez la demande de paiement en attente.';
  elsif v_op = 'afrimoney' then
    v_ussd := '*111#';
    v_instr := 'Composez *111# sur Afrimoney pour valider la transaction.';
  elsif v_op = 'mtn_momo' then
    v_ussd := '*126#';
    v_instr := 'Composez *126# sur MTN MoMo et approuvez la demande de paiement.';
  else
    v_ussd := '';
    v_instr := 'Validez la demande Mobile Money sur votre téléphone. La confirmation sera vérifiée automatiquement côté serveur.';
  end if;

  update public.booking_payment_intents
  set country = left(upper(coalesce(nullif(btrim(p_country), ''), 'CD')), 4),
      operator = left(v_op, 40),
      customer_phone = left(v_phone, 32),
      ussd_code = v_ussd,
      instructions = v_instr,
      status = 'initiated',
      updated_at = now()
  where id = p_intent_id
  returning * into v_row;

  return to_jsonb(v_row);
end;
$$;
grant execute on function public.initiate_mobile_money_payment(uuid, text, text, text) to anon, authenticated, service_role;

create or replace function public.get_payment_intent_status(p_intent_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_row public.booking_payment_intents%rowtype;
begin
  select * into v_row from public.booking_payment_intents where id = p_intent_id;
  if not found then raise exception 'Intention de paiement introuvable'; end if;
  return jsonb_build_object(
    'id', v_row.id,
    'booking_reference', v_row.booking_reference,
    'amount_cents', v_row.amount_cents,
    'currency', v_row.currency,
    'operator', v_row.operator,
    'ussd_code', v_row.ussd_code,
    'instructions', v_row.instructions,
    'status', case when v_row.status in ('pending', 'initiated') and v_row.expires_at < now() then 'expired' else v_row.status end,
    'expires_at', v_row.expires_at,
    'updated_at', v_row.updated_at
  );
end;
$$;
grant execute on function public.get_payment_intent_status(uuid) to anon, authenticated, service_role;

-- Update member_list_reservations to expose space_bookings, offer names & structured custom_answers
create or replace function public.member_list_reservations(
  p_business_id uuid,
  p_status text,
  p_limit integer,
  p_offset integer,
  p_query text default '',
  p_kind text default '',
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
  v_limit integer := least(greatest(coalesce(p_limit, 40), 1), 100);
  v_offset integer := greatest(coalesce(p_offset, 0), 0);
  v_query text := replace(replace(btrim(coalesce(p_query, '')), '%', ''), '_', '');
begin
  if not public.is_business_member(p_business_id)
     and not coalesce(public.is_platform_admin(auth.uid()), false) then
    raise exception 'Accès refusé';
  end if;
  return coalesce((
    select jsonb_agg(row_to_json(hit) order by hit.created_at desc)
    from (
      select all_rows.*
      from (
        select
          'table'::text as kind,
          r.id,
          coalesce(nullif(btrim(r.reference), ''), public.nexora_booking_reference(r.id)) as reference,
          r.customer_name,
          b.name as business_name,
          b.id as business_id,
          r.status::text as status,
          r.guests::text || ' pers.' as detail,
          to_char(r.reserved_on, 'YYYY-MM-DD') as reserved_on,
          to_char(r.reserved_at, 'HH24:MI') as reserved_at,
          to_char(r.reserved_on, 'YYYY-MM-DD') || ' ' || to_char(r.reserved_at, 'HH24:MI') as moment,
          r.created_at,
          r.customer_phone,
          r.customer_wa_id,
          r.notes,
          r.occasion,
          r.special_requests,
          r.seating_preference,
          r.table_preference,
          r.internal_notes,
          r.viewed_at,
          r.confirmed_at,
          r.source,
          r.guests,
          t.name as table_name,
          t.zone as table_zone,
          r.custom_answers
        from public.table_reservations r
        join public.businesses b on b.id = r.business_id
        left join public.restaurant_tables t on t.id = r.table_id
        where r.business_id = p_business_id
        union all
        select 'hotel', r.id,
          coalesce(nullif(btrim(r.reference), ''), public.nexora_booking_reference(r.id)),
          r.customer_name, b.name, b.id, r.status::text,
          coalesce(rt.name || ' · ', '') || to_char(r.arrival, 'YYYY-MM-DD') || ' → ' || to_char(r.departure, 'YYYY-MM-DD'),
          to_char(r.arrival, 'YYYY-MM-DD'), '', to_char(r.arrival, 'YYYY-MM-DD'),
          r.created_at, r.customer_phone, r.customer_wa_id, r.notes, '', '', '', '', '', null, null, r.source, null, coalesce(rt.name, ''), '', r.custom_answers
        from public.hotel_stays r
        join public.businesses b on b.id = r.business_id
        left join public.room_types rt on rt.id = r.room_type_id
        where r.business_id = p_business_id
        union all
        select 'hotel_space', r.id,
          coalesce(nullif(btrim(r.reference), ''), public.nexora_booking_reference(r.id)),
          r.customer_name, b.name, b.id, r.status::text,
          coalesce(hs.name, 'Espace') || ' · ' || r.guests::text || ' pers.',
          to_char(r.event_date, 'YYYY-MM-DD'), coalesce(to_char(r.start_time, 'HH24:MI'), ''),
          to_char(r.event_date, 'YYYY-MM-DD') || coalesce(' ' || to_char(r.start_time, 'HH24:MI'), ''),
          r.created_at, r.customer_phone, r.customer_wa_id, r.notes, '', '', '', '', r.internal_notes, r.viewed_at, null, r.source, r.guests, coalesce(hs.name, ''), coalesce(hs.space_type, ''), r.custom_answers
        from public.space_bookings r
        join public.businesses b on b.id = r.business_id
        left join public.hotel_spaces hs on hs.id = r.space_id
        where r.business_id = p_business_id
        union all
        select 'apartment', r.id,
          coalesce(nullif(btrim(r.reference), ''), public.nexora_booking_reference(r.id)),
          r.customer_name, b.name, b.id, r.status::text,
          coalesce(l.name || ' · ', '') || to_char(r.arrival, 'YYYY-MM-DD') || ' → ' || to_char(r.departure, 'YYYY-MM-DD'),
          to_char(r.arrival, 'YYYY-MM-DD'), '', to_char(r.arrival, 'YYYY-MM-DD'),
          r.created_at, r.customer_phone, r.customer_wa_id, r.notes, '', '', '', '', '', null, null, r.source, null, coalesce(l.name, ''), '', r.custom_answers
        from public.listing_stays r
        join public.businesses b on b.id = r.business_id
        left join public.listings l on l.id = r.listing_id
        where r.business_id = p_business_id
        union all
        select 'beauty', r.id,
          coalesce(nullif(btrim(r.reference), ''), public.nexora_booking_reference(r.id)),
          r.customer_name, b.name, b.id, r.status::text,
          coalesce(s.name, 'Rendez-vous'),
          to_char(r.starts_at, 'YYYY-MM-DD'), to_char(r.starts_at, 'HH24:MI'),
          to_char(r.starts_at, 'YYYY-MM-DD HH24:MI'),
          r.created_at, r.customer_phone, r.customer_wa_id, r.notes, '', '', '', '', '', null, null, r.source, null, coalesce(s.name, ''), '', r.custom_answers
        from public.appointments r
        join public.businesses b on b.id = r.business_id
        left join public.beauty_services s on s.id = r.service_id
        where r.business_id = p_business_id
      ) all_rows
      where (coalesce(p_status, '') = '' or all_rows.status = p_status)
        and (coalesce(p_kind, '') = '' or all_rows.kind = p_kind)
        and (p_from is null or all_rows.reserved_on::date >= p_from)
        and (p_to is null or all_rows.reserved_on::date <= p_to)
        and (
          v_query = ''
          or all_rows.customer_name ilike '%' || v_query || '%'
          or all_rows.customer_phone ilike '%' || v_query || '%'
          or all_rows.reference ilike '%' || v_query || '%'
          or all_rows.customer_wa_id ilike '%' || v_query || '%'
        )
      order by all_rows.created_at desc
      limit v_limit offset v_offset
    ) hit
  ), '[]'::jsonb);
end;
$$;

create or replace function public.set_space_booking_status(p_id uuid, p_status text)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_row public.space_bookings%rowtype;
  v_business text;
  v_space text;
begin
  select * into v_row from public.space_bookings where id = p_id;
  if not found then raise exception 'Réservation d''espace introuvable'; end if;
  if not public.is_business_member(v_row.business_id)
     and not coalesce(public.is_platform_admin(auth.uid()), false) then
    raise exception 'Accès refusé';
  end if;
  update public.space_bookings
  set status = p_status::public.booking_status, viewed_at = coalesce(viewed_at, now())
  where id = p_id;
  if p_status in ('confirmed', 'cancelled', 'refused') and btrim(v_row.customer_wa_id) <> '' then
    select name into v_business from public.businesses where id = v_row.business_id;
    select name into v_space from public.hotel_spaces where id = v_row.space_id;
    perform public.enqueue_whatsapp_outbound(
      v_row.customer_wa_id,
      case p_status
        when 'confirmed' then format('Bonjour %s ! Votre réservation pour %s chez %s le %s est confirmée (Réf. %s).', v_row.customer_name, coalesce(v_space, 'l''espace'), coalesce(v_business, ''), to_char(v_row.event_date, 'DD/MM/YYYY'), v_row.reference)
        when 'refused' then format('%s, votre demande pour %s chez %s le %s n''a pas pu être acceptée (Réf. %s).', v_row.customer_name, coalesce(v_space, 'l''espace'), coalesce(v_business, ''), to_char(v_row.event_date, 'DD/MM/YYYY'), v_row.reference)
        else format('%s, votre réservation pour %s chez %s le %s a été annulée (Réf. %s).', v_row.customer_name, coalesce(v_space, 'l''espace'), coalesce(v_business, ''), to_char(v_row.event_date, 'DD/MM/YYYY'), v_row.reference)
      end,
      v_row.business_id,
      null
    );
  end if;
end;
$$;
grant execute on function public.set_space_booking_status(uuid, text) to authenticated, service_role;

-- Ensure legacy form config RPCs also use public.is_platform_admin(auth.uid())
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
  if not public.is_business_member(p_business_id)
     and not coalesce(public.is_platform_admin(auth.uid()), false) then
    raise exception 'Accès refusé';
  end if;
  update public.businesses
  set form_config = coalesce(p_form_config, '{}'::jsonb),
      menu_pdf_path = case when p_menu_pdf_path is null then menu_pdf_path else left(btrim(p_menu_pdf_path), 400) end,
      updated_at = now()
  where id = p_business_id;
end;
$$;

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
  if not public.is_business_member(p_business_id)
     and not coalesce(public.is_platform_admin(auth.uid()), false) then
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
