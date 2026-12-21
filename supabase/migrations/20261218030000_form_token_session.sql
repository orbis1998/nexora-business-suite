-- Allow OpenWA sql() helper (always sends p_session_id) to create form tokens.

drop function if exists public.create_booking_form_token(uuid, text, text, text, uuid, integer);

create function public.create_booking_form_token(
  p_business_id uuid,
  p_category text,
  p_customer_wa_id text default '',
  p_customer_phone text default '',
  p_conversation_id uuid default null,
  p_ttl_minutes integer default 120,
  p_session_id text default null
)
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  v_token text;
begin
  if coalesce(auth.role(), '') is distinct from 'service_role' and auth.uid() is null then
    raise exception 'Accès refusé';
  end if;
  if coalesce(auth.role(), '') = 'service_role' and coalesce(btrim(p_session_id), '') <> '' then
    if not exists (
      select 1 from public.whatsapp_accounts
      where scope = 'central' and session_id = p_session_id and suspended = false
    ) then
      raise exception 'Session centrale invalide';
    end if;
  end if;
  if not exists (select 1 from public.businesses where id = p_business_id and active and status = 'approved') then
    raise exception 'Établissement non autorisé';
  end if;
  if p_category is distinct from 'restaurant'
     and p_category is distinct from 'hotel'
     and p_category is distinct from 'apartment'
     and p_category is distinct from 'beauty' then
    raise exception 'Catégorie invalide';
  end if;
  v_token := encode(gen_random_bytes(18), 'hex');
  insert into public.booking_form_tokens (
    token, business_id, category, customer_wa_id, customer_phone, conversation_id, expires_at
  ) values (
    v_token, p_business_id, p_category,
    left(coalesce(btrim(p_customer_wa_id), ''), 80),
    left(coalesce(btrim(p_customer_phone), ''), 32),
    p_conversation_id,
    now() + make_interval(mins => least(greatest(coalesce(p_ttl_minutes, 120), 15), 1440))
  );
  return v_token;
end;
$$;

grant execute on function public.create_booking_form_token(uuid, text, text, text, uuid, integer, text) to authenticated, service_role;
