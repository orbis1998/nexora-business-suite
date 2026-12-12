-- NEXORA core. No sample businesses, prices, menus, or bookings.

create type public.business_category as enum ('restaurant', 'hotel', 'apartment', 'beauty');
create type public.approval_status as enum ('pending', 'approved', 'suspended');
create type public.member_role as enum ('owner', 'manager', 'staff');
create type public.booking_status as enum ('pending', 'confirmed', 'completed', 'cancelled', 'checked_in', 'checked_out');
create type public.order_status as enum ('received', 'preparing', 'ready', 'delivered', 'cancelled');
create type public.order_mode as enum ('delivery', 'pickup', 'dine_in');
create type public.table_state as enum ('available', 'occupied', 'out_of_service');

create function public.touch_updated_at()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

create table public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  full_name text not null default '',
  created_at timestamptz not null default now()
);

create table public.platform_admins (
  user_id uuid primary key references auth.users (id) on delete cascade,
  created_at timestamptz not null default now()
);

create table public.businesses (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  category public.business_category not null,
  tagline text not null default '',
  hours_text text not null default '',
  timezone text not null default 'Africa/Kinshasa',
  status public.approval_status not null default 'pending',
  active boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint businesses_name_length check (char_length(btrim(name)) between 2 and 120)
);

create table public.business_members (
  business_id uuid not null references public.businesses (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  role public.member_role not null,
  created_at timestamptz not null default now(),
  primary key (business_id, user_id)
);

create table public.business_locations (
  business_id uuid primary key references public.businesses (id) on delete cascade,
  address text not null default '',
  commune text not null default '',
  city text not null default '',
  country text not null default '',
  latitude double precision,
  longitude double precision
);

create table public.business_contacts (
  business_id uuid primary key references public.businesses (id) on delete cascade,
  phone text not null default '',
  email text not null default ''
);

create table public.business_notes (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses (id) on delete cascade,
  kind text not null,
  title text not null,
  body text not null default '',
  created_at timestamptz not null default now(),
  constraint business_notes_kind check (kind in ('cancellation', 'house_rule', 'note')),
  constraint business_notes_title check (char_length(btrim(title)) between 2 and 120)
);

create table public.restaurant_tables (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses (id) on delete cascade,
  name text not null,
  capacity integer not null,
  zone text not null default '',
  state public.table_state not null default 'available',
  constraint restaurant_tables_capacity check (capacity > 0),
  constraint restaurant_tables_name unique (business_id, name)
);

create table public.menu_items (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses (id) on delete cascade,
  name text not null,
  category text not null default '',
  price_cents integer not null,
  available boolean not null default true,
  constraint menu_items_price check (price_cents >= 0),
  constraint menu_items_name check (char_length(btrim(name)) between 1 and 120)
);

create table public.table_reservations (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses (id) on delete cascade,
  table_id uuid not null references public.restaurant_tables (id) on delete restrict,
  customer_name text not null,
  reserved_on date not null,
  reserved_at time not null,
  guests integer not null,
  status public.booking_status not null default 'pending',
  created_at timestamptz not null default now(),
  constraint table_reservations_guests check (guests > 0)
);

create sequence public.food_order_ref_seq start 1000;

create table public.food_orders (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses (id) on delete cascade,
  ref text not null unique,
  customer_name text not null,
  mode public.order_mode not null,
  total_cents integer not null default 0,
  status public.order_status not null default 'received',
  created_at timestamptz not null default now(),
  constraint food_orders_total check (total_cents >= 0)
);

create table public.food_order_items (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.food_orders (id) on delete cascade,
  menu_item_id uuid not null references public.menu_items (id) on delete restrict,
  name_snapshot text not null,
  unit_price_cents integer not null,
  quantity integer not null,
  constraint food_order_items_qty check (quantity > 0),
  constraint food_order_items_price check (unit_price_cents >= 0)
);

create table public.room_types (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses (id) on delete cascade,
  name text not null,
  nightly_cents integer not null,
  inventory integer not null,
  amenities text not null default '',
  published boolean not null default false,
  constraint room_types_price check (nightly_cents >= 0),
  constraint room_types_inventory check (inventory > 0),
  constraint room_types_name unique (business_id, name)
);

create table public.hotel_stays (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses (id) on delete cascade,
  room_type_id uuid not null references public.room_types (id) on delete restrict,
  customer_name text not null,
  arrival date not null,
  departure date not null,
  status public.booking_status not null default 'pending',
  created_at timestamptz not null default now(),
  constraint hotel_stays_dates check (departure > arrival)
);

create table public.listings (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses (id) on delete cascade,
  name text not null,
  bedrooms integer not null default 1,
  capacity integer not null,
  nightly_cents integer not null,
  weekly_cents integer not null default 0,
  deposit_cents integer not null default 0,
  published boolean not null default false,
  constraint listings_capacity check (capacity > 0),
  constraint listings_prices check (nightly_cents >= 0 and weekly_cents >= 0 and deposit_cents >= 0),
  constraint listings_name unique (business_id, name)
);

create table public.listing_stays (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses (id) on delete cascade,
  listing_id uuid not null references public.listings (id) on delete restrict,
  customer_name text not null,
  arrival date not null,
  departure date not null,
  status public.booking_status not null default 'pending',
  created_at timestamptz not null default now(),
  constraint listing_stays_dates check (departure > arrival)
);

create table public.beauty_services (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses (id) on delete cascade,
  name text not null,
  category text not null default '',
  duration_minutes integer not null,
  price_cents integer not null,
  active boolean not null default true,
  constraint beauty_services_duration check (duration_minutes > 0),
  constraint beauty_services_price check (price_cents >= 0)
);

create table public.staff_members (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses (id) on delete cascade,
  name text not null,
  specialty text not null default '',
  hours_text text not null default '',
  active boolean not null default true
);

create table public.appointments (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses (id) on delete cascade,
  service_id uuid not null references public.beauty_services (id) on delete restrict,
  staff_id uuid not null references public.staff_members (id) on delete restrict,
  customer_name text not null,
  starts_at timestamptz not null,
  ends_at timestamptz not null,
  status public.booking_status not null default 'pending',
  created_at timestamptz not null default now(),
  constraint appointments_range check (ends_at > starts_at)
);

create index business_members_user_idx on public.business_members (user_id);
create index menu_items_business_idx on public.menu_items (business_id);
create index restaurant_tables_business_idx on public.restaurant_tables (business_id);
create index table_reservations_slot_idx on public.table_reservations (table_id, reserved_on, reserved_at);
create index hotel_stays_range_idx on public.hotel_stays (room_type_id, arrival, departure);
create index listing_stays_range_idx on public.listing_stays (listing_id, arrival, departure);
create index appointments_staff_idx on public.appointments (staff_id, starts_at, ends_at);
create index businesses_approval_idx on public.businesses (status, active);

create trigger businesses_touch before update on public.businesses
for each row execute function public.touch_updated_at();

create function public.is_business_member(p_business_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.business_members m
    where m.business_id = p_business_id and m.user_id = auth.uid()
  );
$$;

create function public.is_platform_admin(p_user_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.platform_admins a where a.user_id = p_user_id
  );
$$;

create function public.protect_business_approval()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.category is distinct from old.category then
    raise exception 'La catégorie ne peut pas être modifiée';
  end if;
  if new.status is distinct from old.status or new.active is distinct from old.active then
    if auth.uid() is not null and public.is_platform_admin(auth.uid()) then
      return new;
    end if;
    if auth.uid() is null and current_user in ('postgres', 'supabase_admin') then
      return new;
    end if;
    raise exception 'Seul un administrateur NEXORA peut modifier le statut ou l''activation';
  end if;
  return new;
end;
$$;

create trigger businesses_protect_approval before update on public.businesses
for each row execute function public.protect_business_approval();

create function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.profiles (id, full_name)
  values (new.id, coalesce(new.raw_user_meta_data ->> 'full_name', ''))
  on conflict (id) do nothing;
  return new;
end;
$$;

create trigger on_auth_user_created
after insert on auth.users
for each row execute function public.handle_new_user();

create function public.assert_member(p_business_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if auth.uid() is null or not public.is_business_member(p_business_id) then
    raise exception 'Accès refusé';
  end if;
end;
$$;

create function public.create_business(
  p_name text,
  p_category text,
  p_tagline text,
  p_hours text,
  p_phone text,
  p_address text,
  p_commune text,
  p_city text,
  p_country text,
  p_timezone text
)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_id uuid;
  v_category public.business_category;
begin
  if auth.uid() is null then
    raise exception 'Authentification requise';
  end if;
  if char_length(btrim(p_name)) < 2 then
    raise exception 'Le nom de l''établissement est requis';
  end if;
  if btrim(p_phone) = '' or btrim(p_city) = '' or btrim(p_country) = '' then
    raise exception 'Téléphone, ville et pays sont requis';
  end if;
  if not exists (select 1 from pg_timezone_names where name = p_timezone) then
    raise exception 'Fuseau horaire invalide';
  end if;
  begin
    v_category := p_category::public.business_category;
  exception when invalid_text_representation then
    raise exception 'Catégorie invalide';
  end;
  insert into public.businesses (name, category, tagline, hours_text, timezone, status, active)
  values (btrim(p_name), v_category, coalesce(btrim(p_tagline), ''), coalesce(btrim(p_hours), ''), p_timezone, 'pending', false)
  returning id into v_id;
  insert into public.business_locations (business_id, address, commune, city, country)
  values (v_id, btrim(p_address), btrim(p_commune), btrim(p_city), upper(btrim(p_country)));
  insert into public.business_contacts (business_id, phone)
  values (v_id, btrim(p_phone));
  insert into public.business_members (business_id, user_id, role)
  values (v_id, auth.uid(), 'owner');
  return v_id;
end;
$$;

create function public.update_business_profile(
  p_business_id uuid,
  p_name text,
  p_tagline text,
  p_hours text,
  p_phone text,
  p_address text,
  p_commune text,
  p_city text,
  p_country text,
  p_timezone text
)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  perform public.assert_member(p_business_id);
  if char_length(btrim(p_name)) < 2 then
    raise exception 'Le nom de l''établissement est requis';
  end if;
  if not exists (select 1 from pg_timezone_names where name = p_timezone) then
    raise exception 'Fuseau horaire invalide';
  end if;
  update public.businesses
  set name = btrim(p_name),
      tagline = coalesce(btrim(p_tagline), ''),
      hours_text = coalesce(btrim(p_hours), ''),
      timezone = p_timezone
  where id = p_business_id;
  update public.business_locations
  set address = btrim(p_address),
      commune = btrim(p_commune),
      city = btrim(p_city),
      country = upper(btrim(p_country))
  where business_id = p_business_id;
  update public.business_contacts
  set phone = btrim(p_phone)
  where business_id = p_business_id;
end;
$$;

create function public.search_approved_businesses(p_query text, p_category text)
returns table (
  id uuid,
  name text,
  category text,
  tagline text,
  commune text,
  city text,
  country text
)
language sql
stable
security definer
set search_path = public
as $$
  with needle as (
    select replace(replace(btrim(coalesce(p_query, '')), '%', ''), '_', '') as q
  )
  select b.id, b.name, b.category::text, b.tagline, l.commune, l.city, l.country
  from public.businesses b
  left join public.business_locations l on l.business_id = b.id
  cross join needle n
  where b.active
    and b.status = 'approved'
    and (p_category is null or btrim(p_category) = '' or b.category::text = p_category)
    and (
      n.q = ''
      or b.name ilike '%' || n.q || '%'
      or coalesce(l.commune, '') ilike '%' || n.q || '%'
      or coalesce(l.city, '') ilike '%' || n.q || '%'
      or coalesce(b.tagline, '') ilike '%' || n.q || '%'
    )
  order by b.name
  limit 50;
$$;

create function public.get_public_menu(p_business_id uuid)
returns table (id uuid, name text, category text, price_cents integer)
language sql
stable
security definer
set search_path = public
as $$
  select m.id, m.name, m.category, m.price_cents
  from public.menu_items m
  join public.businesses b on b.id = m.business_id
  where m.business_id = p_business_id
    and m.available
    and b.active
    and b.status = 'approved'
  order by m.category, m.name;
$$;

create function public.get_public_room_types(p_business_id uuid)
returns table (id uuid, name text, nightly_cents integer, amenities text)
language sql
stable
security definer
set search_path = public
as $$
  select r.id, r.name, r.nightly_cents, r.amenities
  from public.room_types r
  join public.businesses b on b.id = r.business_id
  where r.business_id = p_business_id
    and r.published
    and b.active
    and b.status = 'approved'
  order by r.name;
$$;

create function public.get_public_listings(p_business_id uuid)
returns table (
  id uuid,
  name text,
  bedrooms integer,
  capacity integer,
  nightly_cents integer,
  weekly_cents integer,
  deposit_cents integer
)
language sql
stable
security definer
set search_path = public
as $$
  select l.id, l.name, l.bedrooms, l.capacity, l.nightly_cents, l.weekly_cents, l.deposit_cents
  from public.listings l
  join public.businesses b on b.id = l.business_id
  where l.business_id = p_business_id
    and l.published
    and b.active
    and b.status = 'approved'
  order by l.name;
$$;

create function public.get_public_services(p_business_id uuid)
returns table (id uuid, name text, category text, duration_minutes integer, price_cents integer)
language sql
stable
security definer
set search_path = public
as $$
  select s.id, s.name, s.category, s.duration_minutes, s.price_cents
  from public.beauty_services s
  join public.businesses b on b.id = s.business_id
  where s.business_id = p_business_id
    and s.active
    and b.active
    and b.status = 'approved'
  order by s.name;
$$;

create function public.create_table_reservation(
  p_business_id uuid,
  p_table_id uuid,
  p_customer_name text,
  p_reserved_on date,
  p_reserved_at time,
  p_guests integer
)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_capacity integer;
  v_state public.table_state;
  v_id uuid;
begin
  perform public.assert_member(p_business_id);
  if char_length(btrim(p_customer_name)) < 2 then
    raise exception 'Nom du client requis';
  end if;
  if p_guests is null or p_guests < 1 then
    raise exception 'Nombre de couverts invalide';
  end if;
  perform pg_advisory_xact_lock(hashtext(p_table_id::text || p_reserved_on::text || p_reserved_at::text));
  select capacity, state into v_capacity, v_state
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
  insert into public.table_reservations (business_id, table_id, customer_name, reserved_on, reserved_at, guests, status)
  values (p_business_id, p_table_id, btrim(p_customer_name), p_reserved_on, p_reserved_at, p_guests, 'pending')
  returning id into v_id;
  return v_id;
end;
$$;

create function public.set_table_reservation_status(p_id uuid, p_status text)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_row public.table_reservations%rowtype;
  v_status public.booking_status;
  v_capacity integer;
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
    (v_row.status = 'pending' and v_status in ('confirmed', 'cancelled'))
    or (v_row.status = 'confirmed' and v_status in ('completed', 'cancelled'))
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
  update public.table_reservations set status = v_status where id = p_id;
end;
$$;

create function public.create_food_order(
  p_business_id uuid,
  p_customer_name text,
  p_mode text,
  p_items jsonb
)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_order uuid;
  v_item jsonb;
  v_element record;
  v_menu public.menu_items%rowtype;
  v_qty integer;
  v_total integer := 0;
  v_mode public.order_mode;
  v_ref text;
begin
  perform public.assert_member(p_business_id);
  if char_length(btrim(p_customer_name)) < 2 then
    raise exception 'Nom du client requis';
  end if;
  begin
    v_mode := p_mode::public.order_mode;
  exception when invalid_text_representation then
    raise exception 'Mode de commande invalide';
  end;
  if jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0 then
    raise exception 'La commande doit contenir au moins un plat enregistré';
  end if;
  v_ref := 'CMD-' || lpad(nextval('public.food_order_ref_seq')::text, 4, '0');
  insert into public.food_orders (business_id, ref, customer_name, mode, total_cents, status)
  values (p_business_id, v_ref, btrim(p_customer_name), v_mode, 0, 'received')
  returning id into v_order;
  for v_element in select value as item from jsonb_array_elements(p_items)
  loop
    v_item := v_element.item;
    v_qty := (v_item ->> 'quantity')::integer;
    if v_qty is null or v_qty < 1 then
      raise exception 'Quantité invalide';
    end if;
    select * into v_menu
    from public.menu_items
    where id = (v_item ->> 'menu_item_id')::uuid
      and business_id = p_business_id
      and available;
    if not found then
      raise exception 'Ce plat n''est pas disponible dans le menu enregistré';
    end if;
    insert into public.food_order_items (order_id, menu_item_id, name_snapshot, unit_price_cents, quantity)
    values (v_order, v_menu.id, v_menu.name, v_menu.price_cents, v_qty);
    v_total := v_total + v_menu.price_cents * v_qty;
  end loop;
  update public.food_orders set total_cents = v_total where id = v_order;
  return v_order;
end;
$$;

create function public.set_food_order_status(p_id uuid, p_status text)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_row public.food_orders%rowtype;
  v_status public.order_status;
begin
  select * into v_row from public.food_orders where id = p_id;
  if not found then
    raise exception 'Commande introuvable';
  end if;
  perform public.assert_member(v_row.business_id);
  begin
    v_status := p_status::public.order_status;
  exception when invalid_text_representation then
    raise exception 'Statut invalide';
  end;
  if not (
    (v_row.status = 'received' and v_status in ('preparing', 'cancelled'))
    or (v_row.status = 'preparing' and v_status in ('ready', 'cancelled'))
    or (v_row.status = 'ready' and v_status in ('delivered', 'cancelled'))
  ) then
    raise exception 'Changement de statut refusé';
  end if;
  update public.food_orders set status = v_status where id = p_id;
end;
$$;

create function public.create_hotel_stay(
  p_business_id uuid,
  p_room_type_id uuid,
  p_customer_name text,
  p_arrival date,
  p_departure date
)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_inventory integer;
  v_published boolean;
  v_taken integer;
  v_id uuid;
begin
  perform public.assert_member(p_business_id);
  if char_length(btrim(p_customer_name)) < 2 then
    raise exception 'Nom du client requis';
  end if;
  if p_arrival is null or p_departure is null or p_departure <= p_arrival then
    raise exception 'La date de départ doit suivre la date d''arrivée';
  end if;
  perform pg_advisory_xact_lock(hashtext(p_room_type_id::text));
  select inventory, published into v_inventory, v_published
  from public.room_types
  where id = p_room_type_id and business_id = p_business_id;
  if not found or not v_published then
    raise exception 'Aucun type de chambre publié ne correspond';
  end if;
  select count(*) into v_taken
  from public.hotel_stays
  where room_type_id = p_room_type_id
    and status in ('pending', 'confirmed', 'checked_in')
    and arrival < p_departure
    and p_arrival < departure;
  if v_taken >= v_inventory then
    raise exception 'Aucune disponibilité enregistrée pour ces dates';
  end if;
  insert into public.hotel_stays (business_id, room_type_id, customer_name, arrival, departure, status)
  values (p_business_id, p_room_type_id, btrim(p_customer_name), p_arrival, p_departure, 'pending')
  returning id into v_id;
  return v_id;
end;
$$;

create function public.set_hotel_stay_status(p_id uuid, p_status text)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_row public.hotel_stays%rowtype;
  v_status public.booking_status;
  v_inventory integer;
  v_taken integer;
begin
  select * into v_row from public.hotel_stays where id = p_id;
  if not found then
    raise exception 'Séjour introuvable';
  end if;
  perform public.assert_member(v_row.business_id);
  begin
    v_status := p_status::public.booking_status;
  exception when invalid_text_representation then
    raise exception 'Statut invalide';
  end;
  if not (
    (v_row.status = 'pending' and v_status in ('confirmed', 'cancelled'))
    or (v_row.status = 'confirmed' and v_status in ('checked_in', 'cancelled'))
    or (v_row.status = 'checked_in' and v_status = 'checked_out')
  ) then
    raise exception 'Changement de statut refusé';
  end if;
  if v_status = 'confirmed' then
    perform pg_advisory_xact_lock(hashtext(v_row.room_type_id::text));
    select inventory into v_inventory from public.room_types where id = v_row.room_type_id;
    select count(*) into v_taken
    from public.hotel_stays
    where room_type_id = v_row.room_type_id
      and id <> v_row.id
      and status in ('pending', 'confirmed', 'checked_in')
      and arrival < v_row.departure
      and v_row.arrival < departure;
    if v_taken >= v_inventory then
      raise exception 'Aucune disponibilité enregistrée pour ces dates';
    end if;
  end if;
  update public.hotel_stays set status = v_status where id = p_id;
end;
$$;

create function public.create_listing_stay(
  p_business_id uuid,
  p_listing_id uuid,
  p_customer_name text,
  p_arrival date,
  p_departure date
)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_published boolean;
  v_id uuid;
begin
  perform public.assert_member(p_business_id);
  if char_length(btrim(p_customer_name)) < 2 then
    raise exception 'Nom du client requis';
  end if;
  if p_arrival is null or p_departure is null or p_departure <= p_arrival then
    raise exception 'La date de départ doit suivre la date d''arrivée';
  end if;
  perform pg_advisory_xact_lock(hashtext(p_listing_id::text));
  select published into v_published
  from public.listings
  where id = p_listing_id and business_id = p_business_id;
  if not found or not v_published then
    raise exception 'Aucun logement publié ne correspond';
  end if;
  if exists (
    select 1 from public.listing_stays
    where listing_id = p_listing_id
      and status in ('pending', 'confirmed')
      and arrival < p_departure
      and p_arrival < departure
  ) then
    raise exception 'Aucune disponibilité enregistrée pour ces dates';
  end if;
  insert into public.listing_stays (business_id, listing_id, customer_name, arrival, departure, status)
  values (p_business_id, p_listing_id, btrim(p_customer_name), p_arrival, p_departure, 'pending')
  returning id into v_id;
  return v_id;
end;
$$;

create function public.set_listing_stay_status(p_id uuid, p_status text)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_row public.listing_stays%rowtype;
  v_status public.booking_status;
begin
  select * into v_row from public.listing_stays where id = p_id;
  if not found then
    raise exception 'Séjour introuvable';
  end if;
  perform public.assert_member(v_row.business_id);
  begin
    v_status := p_status::public.booking_status;
  exception when invalid_text_representation then
    raise exception 'Statut invalide';
  end;
  if not (
    (v_row.status = 'pending' and v_status in ('confirmed', 'cancelled'))
    or (v_row.status = 'confirmed' and v_status in ('completed', 'cancelled'))
  ) then
    raise exception 'Changement de statut refusé';
  end if;
  if v_status = 'confirmed' and exists (
    select 1 from public.listing_stays
    where listing_id = v_row.listing_id
      and id <> v_row.id
      and status in ('pending', 'confirmed')
      and arrival < v_row.departure
      and v_row.arrival < departure
  ) then
    raise exception 'Aucune disponibilité enregistrée pour ces dates';
  end if;
  update public.listing_stays set status = v_status where id = p_id;
end;
$$;

create function public.create_appointment(
  p_business_id uuid,
  p_service_id uuid,
  p_staff_id uuid,
  p_customer_name text,
  p_on date,
  p_at time
)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_duration integer;
  v_tz text;
  v_start timestamptz;
  v_end timestamptz;
  v_id uuid;
begin
  perform public.assert_member(p_business_id);
  if char_length(btrim(p_customer_name)) < 2 then
    raise exception 'Nom du client requis';
  end if;
  if p_on is null or p_at is null then
    raise exception 'Date et heure requises';
  end if;
  select duration_minutes into v_duration
  from public.beauty_services
  where id = p_service_id and business_id = p_business_id and active;
  if not found then
    raise exception 'Prestation inactive ou introuvable';
  end if;
  if not exists (
    select 1 from public.staff_members
    where id = p_staff_id and business_id = p_business_id and active
  ) then
    raise exception 'Membre de l''équipe indisponible';
  end if;
  select timezone into v_tz from public.businesses where id = p_business_id;
  v_start := (p_on::text || ' ' || p_at::text)::timestamp at time zone v_tz;
  v_end := v_start + make_interval(mins => v_duration);
  perform pg_advisory_xact_lock(hashtext(p_staff_id::text || p_on::text));
  if exists (
    select 1 from public.appointments
    where staff_id = p_staff_id
      and status in ('pending', 'confirmed')
      and starts_at < v_end
      and v_start < ends_at
  ) then
    raise exception 'Ce créneau est déjà réservé';
  end if;
  insert into public.appointments (business_id, service_id, staff_id, customer_name, starts_at, ends_at, status)
  values (p_business_id, p_service_id, p_staff_id, btrim(p_customer_name), v_start, v_end, 'pending')
  returning id into v_id;
  return v_id;
end;
$$;

create function public.set_appointment_status(p_id uuid, p_status text)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_row public.appointments%rowtype;
  v_status public.booking_status;
begin
  select * into v_row from public.appointments where id = p_id;
  if not found then
    raise exception 'Rendez-vous introuvable';
  end if;
  perform public.assert_member(v_row.business_id);
  begin
    v_status := p_status::public.booking_status;
  exception when invalid_text_representation then
    raise exception 'Statut invalide';
  end;
  if not (
    (v_row.status = 'pending' and v_status in ('confirmed', 'cancelled'))
    or (v_row.status = 'confirmed' and v_status in ('completed', 'cancelled'))
  ) then
    raise exception 'Changement de statut refusé';
  end if;
  if v_status = 'confirmed' and exists (
    select 1 from public.appointments
    where staff_id = v_row.staff_id
      and id <> v_row.id
      and status in ('pending', 'confirmed')
      and starts_at < v_row.ends_at
      and v_row.starts_at < ends_at
  ) then
    raise exception 'Ce créneau est déjà réservé';
  end if;
  update public.appointments set status = v_status where id = p_id;
end;
$$;

create function public.claim_first_admin()
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if auth.uid() is null then
    raise exception 'Authentification requise';
  end if;
  if exists (select 1 from public.platform_admins) then
    raise exception 'Un administrateur existe déjà';
  end if;
  insert into public.platform_admins (user_id) values (auth.uid());
end;
$$;

create function public.set_business_approval(p_business_id uuid, p_status text, p_active boolean)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_status public.approval_status;
begin
  if auth.uid() is null or not public.is_platform_admin(auth.uid()) then
    raise exception 'Accès refusé';
  end if;
  begin
    v_status := p_status::public.approval_status;
  exception when invalid_text_representation then
    raise exception 'Statut invalide';
  end;
  if v_status = 'approved' and p_active is distinct from true then
    raise exception 'Un établissement approuvé doit être actif';
  end if;
  if v_status <> 'approved' and p_active then
    raise exception 'Seul un établissement approuvé peut être actif';
  end if;
  update public.businesses
  set status = v_status, active = p_active
  where id = p_business_id;
  if not found then
    raise exception 'Établissement introuvable';
  end if;
end;
$$;

create function public.admin_list_businesses()
returns table (
  id uuid,
  name text,
  category text,
  status text,
  active boolean,
  created_at timestamptz,
  phone text,
  city text,
  owner_email text
)
language plpgsql
security definer
set search_path = public
as $$
begin
  if auth.uid() is null or not public.is_platform_admin(auth.uid()) then
    raise exception 'Accès refusé';
  end if;
  return query
  select b.id, b.name, b.category::text, b.status::text, b.active, b.created_at, c.phone, l.city, u.email::text
  from public.businesses b
  left join public.business_contacts c on c.business_id = b.id
  left join public.business_locations l on l.business_id = b.id
  left join lateral (
    select m.user_id
    from public.business_members m
    where m.business_id = b.id and m.role = 'owner'
    limit 1
  ) owner on true
  left join auth.users u on u.id = owner.user_id
  order by b.created_at desc;
end;
$$;

alter table public.profiles enable row level security;
alter table public.platform_admins enable row level security;
alter table public.businesses enable row level security;
alter table public.business_members enable row level security;
alter table public.business_locations enable row level security;
alter table public.business_contacts enable row level security;
alter table public.business_notes enable row level security;
alter table public.restaurant_tables enable row level security;
alter table public.menu_items enable row level security;
alter table public.table_reservations enable row level security;
alter table public.food_orders enable row level security;
alter table public.food_order_items enable row level security;
alter table public.room_types enable row level security;
alter table public.hotel_stays enable row level security;
alter table public.listings enable row level security;
alter table public.listing_stays enable row level security;
alter table public.beauty_services enable row level security;
alter table public.staff_members enable row level security;
alter table public.appointments enable row level security;

create policy profiles_select on public.profiles
for select to authenticated using (id = auth.uid());
create policy profiles_update on public.profiles
for update to authenticated using (id = auth.uid()) with check (id = auth.uid());

create policy platform_admins_select on public.platform_admins
for select to authenticated using (user_id = auth.uid());

create policy businesses_public_select on public.businesses
for select to anon using (active and status = 'approved');
create policy businesses_member_select on public.businesses
for select to authenticated using (public.is_business_member(id) or (active and status = 'approved'));
create policy businesses_member_update on public.businesses
for update to authenticated
using (public.is_business_member(id))
with check (public.is_business_member(id));

create policy members_select on public.business_members
for select to authenticated using (user_id = auth.uid() or public.is_business_member(business_id));

create policy locations_public_select on public.business_locations
for select to anon using (
  exists (
    select 1 from public.businesses b
    where b.id = business_id and b.active and b.status = 'approved'
  )
);
create policy locations_member_select on public.business_locations
for select to authenticated using (
  public.is_business_member(business_id)
  or exists (
    select 1 from public.businesses b
    where b.id = business_id and b.active and b.status = 'approved'
  )
);
create policy locations_member_update on public.business_locations
for update to authenticated
using (public.is_business_member(business_id))
with check (public.is_business_member(business_id));

create policy contacts_member on public.business_contacts
for select to authenticated using (public.is_business_member(business_id));
create policy contacts_member_update on public.business_contacts
for update to authenticated
using (public.is_business_member(business_id))
with check (public.is_business_member(business_id));

create policy notes_member on public.business_notes
for all to authenticated
using (public.is_business_member(business_id))
with check (public.is_business_member(business_id));

create policy tables_member on public.restaurant_tables
for all to authenticated
using (public.is_business_member(business_id))
with check (public.is_business_member(business_id));
create policy menu_member on public.menu_items
for all to authenticated
using (public.is_business_member(business_id))
with check (public.is_business_member(business_id));
create policy reservations_member_select on public.table_reservations
for select to authenticated using (public.is_business_member(business_id));
create policy orders_member_select on public.food_orders
for select to authenticated using (public.is_business_member(business_id));
create policy order_items_member_select on public.food_order_items
for select to authenticated using (
  exists (
    select 1 from public.food_orders o
    where o.id = order_id and public.is_business_member(o.business_id)
  )
);

create policy rooms_member on public.room_types
for all to authenticated
using (public.is_business_member(business_id))
with check (public.is_business_member(business_id));
create policy hotel_stays_select on public.hotel_stays
for select to authenticated using (public.is_business_member(business_id));
create policy listings_member on public.listings
for all to authenticated
using (public.is_business_member(business_id))
with check (public.is_business_member(business_id));
create policy listing_stays_select on public.listing_stays
for select to authenticated using (public.is_business_member(business_id));
create policy services_member on public.beauty_services
for all to authenticated
using (public.is_business_member(business_id))
with check (public.is_business_member(business_id));
create policy staff_member on public.staff_members
for all to authenticated
using (public.is_business_member(business_id))
with check (public.is_business_member(business_id));
create policy appointments_select on public.appointments
for select to authenticated using (public.is_business_member(business_id));

revoke all on all tables in schema public from anon, authenticated;
revoke all on all sequences in schema public from anon, authenticated;

grant usage on schema public to anon, authenticated;

grant select (id, name, category, tagline, active, status) on public.businesses to anon;
grant select (business_id, address, commune, city, country) on public.business_locations to anon;

grant select, update on public.profiles to authenticated;
grant select on public.platform_admins to authenticated;
grant select, update on public.businesses to authenticated;
grant select on public.business_members to authenticated;
grant select, update on public.business_locations to authenticated;
grant select, update on public.business_contacts to authenticated;
grant select, insert, update, delete on public.business_notes to authenticated;
grant select, insert, update, delete on public.restaurant_tables to authenticated;
grant select, insert, update, delete on public.menu_items to authenticated;
grant select on public.table_reservations to authenticated;
grant select on public.food_orders to authenticated;
grant select on public.food_order_items to authenticated;
grant select, insert, update, delete on public.room_types to authenticated;
grant select on public.hotel_stays to authenticated;
grant select, insert, update, delete on public.listings to authenticated;
grant select on public.listing_stays to authenticated;
grant select, insert, update, delete on public.beauty_services to authenticated;
grant select, insert, update, delete on public.staff_members to authenticated;
grant select on public.appointments to authenticated;

do $$
declare
  fn regprocedure;
  member_fns text[] := array[
    'assert_member',
    'create_business',
    'update_business_profile',
    'create_table_reservation',
    'set_table_reservation_status',
    'create_food_order',
    'set_food_order_status',
    'create_hotel_stay',
    'set_hotel_stay_status',
    'create_listing_stay',
    'set_listing_stay_status',
    'create_appointment',
    'set_appointment_status',
    'claim_first_admin',
    'is_business_member',
    'is_platform_admin',
    'touch_updated_at',
    'protect_business_approval'
  ];
  public_fns text[] := array[
    'search_approved_businesses',
    'get_public_menu',
    'get_public_room_types',
    'get_public_listings',
    'get_public_services'
  ];
  admin_fns text[] := array[
    'set_business_approval',
    'admin_list_businesses'
  ];
begin
  for fn in
    select p.oid::regprocedure
    from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public'
      and p.proname = any (member_fns || public_fns || admin_fns || array['handle_new_user'])
  loop
    execute format('revoke all on function %s from public, anon, authenticated', fn);
  end loop;

  for fn in
    select p.oid::regprocedure
    from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.proname = any (member_fns || public_fns)
  loop
    execute format('grant execute on function %s to authenticated', fn);
  end loop;

  for fn in
    select p.oid::regprocedure
    from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.proname = any (public_fns)
  loop
    execute format('grant execute on function %s to anon', fn);
  end loop;

  for fn in
    select p.oid::regprocedure
    from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.proname = any (admin_fns)
  loop
    execute format('grant execute on function %s to authenticated', fn);
  end loop;
end $$;

grant execute on all functions in schema public to service_role;
grant all on all tables in schema public to service_role;
grant all on all sequences in schema public to service_role;

do $$
begin
  if exists (select 1 from pg_roles where rolname = 'supabase_auth_admin') then
    grant usage on schema public to supabase_auth_admin;
    grant execute on function public.handle_new_user() to supabase_auth_admin;
  end if;
end $$;
