-- Owner dashboard guidance for the WhatsApp assistant, and safer public reads.

alter table public.businesses
  add column if not exists assistant_instructions text not null default '';

alter table public.businesses
  drop constraint if exists businesses_assistant_instructions_length;

alter table public.businesses
  add constraint businesses_assistant_instructions_length
  check (char_length(assistant_instructions) <= 4000);

drop function if exists public.create_business(text, text, text, text, text, text, text, text, text, text);
drop function if exists public.create_business(text, text, text, text, text, text, text, text, text, text, text);
drop function if exists public.update_business_profile(uuid, text, text, text, text, text, text, text, text, text);
drop function if exists public.update_business_profile(uuid, text, text, text, text, text, text, text, text, text, text);

create or replace function public.create_business(
  p_name text,
  p_category text,
  p_tagline text,
  p_hours text,
  p_phone text,
  p_address text,
  p_commune text,
  p_city text,
  p_country text,
  p_timezone text,
  p_assistant_instructions text default ''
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
  insert into public.businesses (name, category, tagline, hours_text, timezone, status, active, assistant_instructions)
  values (
    btrim(p_name),
    v_category,
    coalesce(btrim(p_tagline), ''),
    coalesce(btrim(p_hours), ''),
    p_timezone,
    'pending',
    false,
    left(coalesce(btrim(p_assistant_instructions), ''), 4000)
  )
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

create or replace function public.update_business_profile(
  p_business_id uuid,
  p_name text,
  p_tagline text,
  p_hours text,
  p_phone text,
  p_address text,
  p_commune text,
  p_city text,
  p_country text,
  p_timezone text,
  p_assistant_instructions text default null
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
      timezone = p_timezone,
      assistant_instructions = case
        when p_assistant_instructions is null then assistant_instructions
        else left(coalesce(btrim(p_assistant_instructions), ''), 4000)
      end,
      updated_at = now()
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

create or replace function public.get_public_business_guidance(p_business_id uuid)
returns table (
  tagline text,
  hours_text text,
  assistant_instructions text,
  house_rules text
)
language sql
stable
security definer
set search_path = public
as $$
  select
    b.tagline,
    b.hours_text,
    b.assistant_instructions,
    coalesce((
      select string_agg(n.title || case when btrim(n.body) = '' then '' else ' : ' || n.body end, E'\n' order by n.created_at)
      from public.business_notes n
      where n.business_id = b.id and n.kind in ('house_rule', 'note')
    ), '') as house_rules
  from public.businesses b
  where b.id = p_business_id
    and b.active
    and b.status = 'approved';
$$;

-- Keep storage MIME aliases usable when browsers send image/jpg.
update storage.buckets
set allowed_mime_types = array[
  'image/jpeg', 'image/jpg', 'image/pjpeg', 'image/png', 'image/x-png',
  'image/webp', 'image/avif', 'video/mp4', 'video/webm'
]::text[]
where id = 'business-media';

revoke all on function public.get_public_business_guidance(uuid) from public, anon, authenticated;
grant execute on function public.get_public_business_guidance(uuid) to anon, authenticated, service_role;
grant execute on function public.create_business(text, text, text, text, text, text, text, text, text, text, text) to authenticated, service_role;
grant execute on function public.update_business_profile(uuid, text, text, text, text, text, text, text, text, text, text) to authenticated, service_role;
