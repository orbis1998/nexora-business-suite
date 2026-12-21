-- Add description and image_path to all service/offer tables so establishments can upload photos for carousels
alter table public.room_types
  add column if not exists description text not null default '',
  add column if not exists image_path text not null default '';

alter table public.listings
  add column if not exists description text not null default '',
  add column if not exists image_path text not null default '';

alter table public.beauty_services
  add column if not exists description text not null default '',
  add column if not exists image_path text not null default '';

drop function if exists public.get_public_menu(uuid);
create function public.get_public_menu(p_business_id uuid)
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(jsonb_agg(jsonb_build_object(
    'id', m.id,
    'name', m.name,
    'category', m.category,
    'description', m.description,
    'image_path', m.image_path,
    'price_cents', m.price_cents
  ) order by m.category, m.name), '[]'::jsonb)
  from public.menu_items m
  join public.businesses b on b.id = m.business_id
  where m.business_id = p_business_id and m.available and b.active and b.status = 'approved';
$$;
grant execute on function public.get_public_menu(uuid) to anon, authenticated, service_role;

drop function if exists public.get_public_room_types(uuid);
create function public.get_public_room_types(p_business_id uuid)
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(jsonb_agg(jsonb_build_object(
    'id', r.id,
    'name', r.name,
    'description', r.description,
    'image_path', r.image_path,
    'nightly_cents', r.nightly_cents,
    'inventory', r.inventory
  ) order by r.nightly_cents, r.name), '[]'::jsonb)
  from public.room_types r
  join public.businesses b on b.id = r.business_id
  where r.business_id = p_business_id and r.published and b.active and b.status = 'approved';
$$;
grant execute on function public.get_public_room_types(uuid) to anon, authenticated, service_role;

drop function if exists public.get_public_listings(uuid);
create function public.get_public_listings(p_business_id uuid)
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(jsonb_agg(jsonb_build_object(
    'id', l.id,
    'name', l.name,
    'description', l.description,
    'image_path', l.image_path,
    'bedrooms', l.bedrooms,
    'capacity', l.capacity,
    'nightly_cents', l.nightly_cents,
    'weekly_cents', l.weekly_cents,
    'deposit_cents', l.deposit_cents
  ) order by l.nightly_cents, l.name), '[]'::jsonb)
  from public.listings l
  join public.businesses b on b.id = l.business_id
  where l.business_id = p_business_id and l.published and b.active and b.status = 'approved';
$$;
grant execute on function public.get_public_listings(uuid) to anon, authenticated, service_role;

drop function if exists public.get_public_services(uuid);
create function public.get_public_services(p_business_id uuid)
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(jsonb_agg(jsonb_build_object(
    'id', s.id,
    'name', s.name,
    'category', s.category,
    'description', s.description,
    'image_path', s.image_path,
    'duration_minutes', s.duration_minutes,
    'price_cents', s.price_cents
  ) order by s.category, s.name), '[]'::jsonb)
  from public.beauty_services s
  join public.businesses b on b.id = s.business_id
  where s.business_id = p_business_id and s.active and b.active and b.status = 'approved';
$$;
grant execute on function public.get_public_services(uuid) to anon, authenticated, service_role;
