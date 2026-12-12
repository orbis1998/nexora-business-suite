-- Tells the signed-in user whether the platform dashboard is theirs.

create function public.current_access()
returns table (is_admin boolean, claim_open boolean)
language sql
stable
security definer
set search_path = public
as $$
  select
    coalesce(public.is_platform_admin(auth.uid()), false),
    auth.uid() is not null
      and not exists (select 1 from public.platform_admins);
$$;

revoke all on function public.current_access() from public, anon, authenticated;
grant execute on function public.current_access() to authenticated;
