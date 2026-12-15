-- Expose only the WhatsApp phone on approved public profiles, never the contact email.

drop policy if exists business_contacts_public_phone on public.business_contacts;

create or replace function public.get_public_business_phone(p_business_id uuid)
returns text
language sql
stable
security definer
set search_path = public
as $$
  select c.phone
  from public.business_contacts c
  join public.businesses b on b.id = c.business_id
  where c.business_id = p_business_id
    and b.active and b.status = 'approved'
  limit 1;
$$;

revoke all on function public.get_public_business_phone(uuid) from public;
grant execute on function public.get_public_business_phone(uuid) to anon, authenticated, service_role;
