-- Fix member_update_business_form_config and member_get_business_form_config: check admin_users instead of non-existent is_admin()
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
     and not exists (select 1 from public.admin_users where user_id = auth.uid()) then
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
     and not exists (select 1 from public.admin_users where user_id = auth.uid()) then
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
