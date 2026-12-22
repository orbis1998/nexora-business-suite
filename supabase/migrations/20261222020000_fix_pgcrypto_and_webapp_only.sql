-- Hotfix: gen_random_bytes not visible on search_path + schema drift recovery
-- 1. Ensure pgcrypto in extensions schema (Supabase standard)
-- 2. Replace token minting with gen_random_uuid (always available on Supabase)
-- 3. Re-assert booking engine columns including food_orders.computed_total_cents
-- 4. Align member_create_clean_test_session return payload with the dashboard client

create extension if not exists pgcrypto with schema extensions;

-- Make common crypto helpers resolvable from public search_path
do $$
begin
  begin
    create or replace function public.gen_random_bytes(integer)
    returns bytea
    language sql
    volatile
    as $fn$ select extensions.gen_random_bytes($1) $fn$;
  exception when others then
    -- ignore if already present via extension
    null;
  end;
end
$$;

-- Force V3 columns (idempotent)
alter table public.food_orders
  add column if not exists selected_options jsonb not null default '[]'::jsonb,
  add column if not exists computed_total_cents integer not null default 0;

alter table public.hotel_stays
  add column if not exists guests integer not null default 2,
  add column if not exists selected_options jsonb not null default '[]'::jsonb,
  add column if not exists computed_total_cents integer not null default 0;

alter table public.space_bookings
  add column if not exists selected_options jsonb not null default '[]'::jsonb,
  add column if not exists computed_total_cents integer not null default 0;

alter table public.listing_stays
  add column if not exists guests integer not null default 2,
  add column if not exists selected_options jsonb not null default '[]'::jsonb,
  add column if not exists computed_total_cents integer not null default 0;

alter table public.appointments
  add column if not exists selected_options jsonb not null default '[]'::jsonb,
  add column if not exists computed_total_cents integer not null default 0;

alter table public.table_reservations
  add column if not exists selected_options jsonb not null default '[]'::jsonb,
  add column if not exists computed_total_cents integer not null default 0;

alter table public.room_types
  add column if not exists gallery_paths jsonb not null default '[]'::jsonb,
  add column if not exists structured_attributes jsonb not null default '{}'::jsonb,
  add column if not exists offer_options jsonb not null default '[]'::jsonb,
  add column if not exists subcategory text not null default 'room';

alter table public.hotel_spaces
  add column if not exists gallery_paths jsonb not null default '[]'::jsonb,
  add column if not exists structured_attributes jsonb not null default '{}'::jsonb,
  add column if not exists offer_options jsonb not null default '[]'::jsonb;

alter table public.listings
  add column if not exists gallery_paths jsonb not null default '[]'::jsonb,
  add column if not exists structured_attributes jsonb not null default '{}'::jsonb,
  add column if not exists offer_options jsonb not null default '[]'::jsonb,
  add column if not exists property_type text not null default 'apartment';

alter table public.menu_items
  add column if not exists gallery_paths jsonb not null default '[]'::jsonb,
  add column if not exists structured_attributes jsonb not null default '{}'::jsonb,
  add column if not exists offer_options jsonb not null default '[]'::jsonb;

alter table public.beauty_services
  add column if not exists gallery_paths jsonb not null default '[]'::jsonb,
  add column if not exists structured_attributes jsonb not null default '{}'::jsonb,
  add column if not exists offer_options jsonb not null default '[]'::jsonb;

update public.food_orders
set computed_total_cents = coalesce(total_cents, 0)
where computed_total_cents is distinct from coalesce(total_cents, 0);

-- Safe token helper (no dependency on search_path for gen_random_bytes)
create or replace function public.nexora_mint_form_token()
returns text
language sql
volatile
as $$
  select replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '');
$$;

-- Align clean test session RPC with dashboard expectations
create or replace function public.member_create_clean_test_session(
  p_business_id uuid,
  p_reset_customer_wa_id text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  v_cat text;
  v_token text;
  v_expires timestamptz := now() + interval '180 minutes';
  v_reset_count integer := 0;
begin
  if not public.is_business_member(p_business_id)
     and not coalesce(public.is_platform_admin(auth.uid()), false) then
    raise exception 'Accès refusé';
  end if;

  select category::text into v_cat from public.businesses where id = p_business_id;
  if v_cat is null then raise exception 'Établissement introuvable'; end if;

  -- Reset stale journey states only (never touches offers/reservations/orders)
  if btrim(coalesce(p_reset_customer_wa_id, '')) <> '' then
    delete from public.conversation_journeys
    where customer_wa_id = btrim(p_reset_customer_wa_id)
       or business_id = p_business_id;
    get diagnostics v_reset_count = row_count;
  else
    delete from public.conversation_journeys where business_id = p_business_id;
    get diagnostics v_reset_count = row_count;
  end if;

  v_token := public.nexora_mint_form_token();
  insert into public.booking_form_tokens (
    token, business_id, category, customer_wa_id, customer_phone, prefilled_data, expires_at
  ) values (
    v_token, p_business_id, v_cat, '', '', '{}'::jsonb, v_expires
  );

  return jsonb_build_object(
    'token', v_token,
    'business_id', p_business_id,
    'category', v_cat,
    'purged_journeys', v_reset_count,
    'expires_at', v_expires
  );
end;
$$;

grant execute on function public.member_create_clean_test_session(uuid, text) to authenticated, service_role;
grant execute on function public.nexora_mint_form_token() to authenticated, service_role;

-- Harden create_booking_form_token against missing gen_random_bytes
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
set search_path = public, extensions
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

  v_token := public.nexora_mint_form_token();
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

grant execute on function public.create_booking_form_token(uuid, text, text, text, uuid, integer, uuid, text, jsonb, uuid)
  to authenticated, service_role;

notify pgrst, 'reload schema';
