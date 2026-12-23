-- Remaining Web App / WhatsApp hardening after notify + media grants.
-- 1) Legacy 4-arg enqueue used by space-booking status updates
-- 2) Cover image fallback from the first catalog photo
-- 3) Beauty bookings can omit staff_id (column was NOT NULL)

create or replace function public.enqueue_whatsapp_outbound(
  p_chat text,
  p_body text,
  p_business_id uuid,
  p_conversation_id uuid
)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
begin
  perform set_config('nexora.trusted_worker', 'on', true);
  return public.enqueue_whatsapp_outbound(
    p_chat,
    p_body,
    'notice',
    coalesce(p_conversation_id, p_business_id),
    'legacy:' || coalesce(p_conversation_id::text, p_business_id::text, 'none') || ':' || md5(coalesce(p_chat, '') || coalesce(p_body, ''))
  );
end;
$$;

revoke all on function public.enqueue_whatsapp_outbound(text, text, uuid, uuid) from public, anon, authenticated;
grant execute on function public.enqueue_whatsapp_outbound(text, text, uuid, uuid) to service_role;

alter table public.appointments
  alter column staff_id drop not null;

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
  if coalesce(v_cover, '') = '' then
    select coalesce(item ->> 'image_path', '') into v_cover
    from jsonb_array_elements(v_catalog) as item
    where coalesce(item ->> 'image_path', '') <> ''
    limit 1;
  end if;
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

grant execute on function public.get_booking_form_token(text) to anon, authenticated, service_role;

notify pgrst, 'reload schema';
