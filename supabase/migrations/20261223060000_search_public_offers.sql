-- Search published offers (dishes, rooms, listings, beauty services) across approved businesses.
-- Lets the assistant resolve "je veux une pizza" to real menu rows with prices.

create or replace function public.search_public_offers(p_query text)
returns table (
  business_id uuid,
  business_name text,
  business_category text,
  commune text,
  city text,
  offer_id uuid,
  offer_name text,
  offer_kind text,
  price_cents integer,
  description text
)
language sql
stable
security definer
set search_path = public
as $$
  with needle as (
    select replace(replace(btrim(coalesce(p_query, '')), '%', ''), '_', '') as q
  ),
  hits as (
    select
      b.id as business_id,
      b.name as business_name,
      b.category::text as business_category,
      coalesce(l.commune, '') as commune,
      coalesce(l.city, '') as city,
      m.id as offer_id,
      m.name as offer_name,
      'menu_item'::text as offer_kind,
      m.price_cents,
      left(coalesce(m.description, ''), 200) as description
    from public.menu_items m
    join public.businesses b on b.id = m.business_id
    left join public.business_locations l on l.business_id = b.id
    cross join needle n
    where b.active and b.status = 'approved' and m.available
      and n.q <> ''
      and char_length(n.q) >= 3
      and (
        m.name ilike '%' || n.q || '%'
        or coalesce(m.category, '') ilike '%' || n.q || '%'
        or coalesce(m.description, '') ilike '%' || n.q || '%'
      )

    union all

    select
      b.id, b.name, b.category::text, coalesce(l.commune, ''), coalesce(l.city, ''),
      r.id, r.name, 'room_type'::text, r.nightly_cents, left(coalesce(r.description, ''), 200)
    from public.room_types r
    join public.businesses b on b.id = r.business_id
    left join public.business_locations l on l.business_id = b.id
    cross join needle n
    where b.active and b.status = 'approved' and r.published
      and n.q <> '' and char_length(n.q) >= 3
      and (r.name ilike '%' || n.q || '%' or coalesce(r.description, '') ilike '%' || n.q || '%')

    union all

    select
      b.id, b.name, b.category::text, coalesce(l.commune, ''), coalesce(l.city, ''),
      s.id, s.name, 'hotel_space'::text, s.price_cents, left(coalesce(s.description, ''), 200)
    from public.hotel_spaces s
    join public.businesses b on b.id = s.business_id
    left join public.business_locations l on l.business_id = b.id
    cross join needle n
    where b.active and b.status = 'approved' and s.published
      and n.q <> '' and char_length(n.q) >= 3
      and (s.name ilike '%' || n.q || '%' or coalesce(s.description, '') ilike '%' || n.q || '%')

    union all

    select
      b.id, b.name, b.category::text, coalesce(l.commune, ''), coalesce(l.city, ''),
      li.id, li.name, 'listing'::text, li.nightly_cents, left(coalesce(li.description, ''), 200)
    from public.listings li
    join public.businesses b on b.id = li.business_id
    left join public.business_locations l on l.business_id = b.id
    cross join needle n
    where b.active and b.status = 'approved' and li.published
      and n.q <> '' and char_length(n.q) >= 3
      and (li.name ilike '%' || n.q || '%' or coalesce(li.description, '') ilike '%' || n.q || '%')

    union all

    select
      b.id, b.name, b.category::text, coalesce(l.commune, ''), coalesce(l.city, ''),
      bs.id, bs.name, 'beauty_service'::text, bs.price_cents, left(coalesce(bs.description, ''), 200)
    from public.beauty_services bs
    join public.businesses b on b.id = bs.business_id
    left join public.business_locations l on l.business_id = b.id
    cross join needle n
    where b.active and b.status = 'approved' and bs.active
      and n.q <> '' and char_length(n.q) >= 3
      and (
        bs.name ilike '%' || n.q || '%'
        or coalesce(bs.category, '') ilike '%' || n.q || '%'
        or coalesce(bs.description, '') ilike '%' || n.q || '%'
      )
  )
  select *
  from hits
  order by business_name, offer_name
  limit 24;
$$;

revoke all on function public.search_public_offers(text) from public;
grant execute on function public.search_public_offers(text) to anon, authenticated, service_role;

-- Also tokenize establishment search so "je veux commander une pizza" still returns restaurants
-- when matched via tagline/name fragments (full-phrase ILIKE was too strict).
create or replace function public.search_approved_businesses(p_query text, p_category text)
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
  ),
  tokens as (
    select distinct lower(t.token) as token
    from needle n
    cross join lateral unnest(
      regexp_split_to_array(lower(n.q), '[^[:alnum:]àâäéèêëïîôùûüç]+')
    ) as t(token)
    where char_length(t.token) >= 4
      and t.token not in (
        'veux', 'voudrais', 'souhaite', 'aimerais', 'chez', 'pour', 'avec', 'dans',
        'bonjour', 'bonsoir', 'merci', 'salut', 'plait', 'commander', 'commande',
        'reserver', 'reservation', 'prendre', 'trouver', 'chercher'
      )
    limit 8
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
      or exists (
        select 1 from tokens tok
        where b.name ilike '%' || tok.token || '%'
           or coalesce(b.tagline, '') ilike '%' || tok.token || '%'
           or coalesce(l.commune, '') ilike '%' || tok.token || '%'
           or coalesce(l.city, '') ilike '%' || tok.token || '%'
      )
    )
  order by b.name
  limit 50;
$$;

grant execute on function public.search_approved_businesses(text, text) to anon, authenticated, service_role;

notify pgrst, 'reload schema';
