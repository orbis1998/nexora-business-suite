-- Workspace operations. No sample businesses, prices, payments, or messages.

alter table public.businesses
  add column if not exists review_kind text not null default '';

alter table public.businesses
  drop constraint if exists businesses_review_kind;

alter table public.businesses
  add constraint businesses_review_kind check (review_kind in ('', 'refused', 'suspended'));

alter table public.businesses
  add column if not exists review_note text not null default '';

create table if not exists public.subscription_plans (
  code text primary key,
  name text not null,
  summary text not null,
  price_cents integer,
  constraint subscription_plans_price check (price_cents is null or price_cents >= 0)
);

insert into public.subscription_plans (code, name, summary, price_cents)
values
  ('starter', 'Starter', 'Être présent dans le registre, une fois la fiche approuvée.', null),
  ('business', 'Business', 'Gérer les offres, les demandes et l''équipe depuis le tableau de bord.', null),
  ('premium', 'Premium', 'Tenir plusieurs établissements dans le même compte.', null)
on conflict (code) do nothing;

create table if not exists public.business_subscriptions (
  business_id uuid primary key references public.businesses (id) on delete cascade,
  plan_code text not null references public.subscription_plans (code),
  status text not null default 'unbilled',
  started_at timestamptz,
  renews_at timestamptz,
  updated_at timestamptz not null default now(),
  constraint business_subscriptions_status check (status in ('unbilled', 'cancelled'))
);

create table if not exists public.subscription_events (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses (id) on delete cascade,
  plan_code text not null,
  action text not null,
  actor_id uuid,
  created_at timestamptz not null default now()
);

create table if not exists public.subscription_payments (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses (id) on delete cascade,
  amount_cents integer not null,
  paid_at timestamptz not null,
  reference text not null,
  constraint subscription_payments_amount check (amount_cents >= 0)
);

create table if not exists public.platform_settings (
  id integer primary key default 1,
  display_name text not null default 'NEXORA',
  timezone text not null default 'Africa/Kinshasa',
  locale text not null default 'fr',
  updated_at timestamptz not null default now(),
  constraint platform_settings_singleton check (id = 1)
);

insert into public.platform_settings (id)
values (1)
on conflict (id) do nothing;

alter table public.subscription_plans enable row level security;
alter table public.business_subscriptions enable row level security;
alter table public.subscription_events enable row level security;
alter table public.subscription_payments enable row level security;
alter table public.platform_settings enable row level security;

revoke all on public.subscription_plans from public, anon, authenticated;
revoke all on public.business_subscriptions from public, anon, authenticated;
revoke all on public.subscription_events from public, anon, authenticated;
revoke all on public.subscription_payments from public, anon, authenticated;
revoke all on public.platform_settings from public, anon, authenticated;

grant all on public.subscription_plans to service_role;
grant all on public.business_subscriptions to service_role;
grant all on public.subscription_events to service_role;
grant all on public.subscription_payments to service_role;
grant all on public.platform_settings to service_role;

create or replace function public.set_business_approval(p_business_id uuid, p_status text, p_active boolean)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_status public.approval_status;
begin
  perform public.assert_admin();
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
  set
    status = v_status,
    active = p_active,
    review_kind = case when v_status = 'approved' then '' else 'suspended' end,
    review_note = case when v_status = 'approved' then '' else review_note end
  where id = p_business_id;
  if not found then
    raise exception 'Établissement introuvable';
  end if;
  insert into public.operator_activity_logs (actor_id, action, detail)
  values (auth.uid(), 'business_approval', p_business_id::text || ':' || v_status::text);
end;
$$;

create or replace function public.admin_refuse_business(p_business_id uuid, p_reason text)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_reason text := btrim(coalesce(p_reason, ''));
begin
  perform public.assert_admin();
  if char_length(v_reason) < 3 or char_length(v_reason) > 500 then
    raise exception 'Le motif doit compter entre 3 et 500 caractères';
  end if;
  update public.businesses
  set status = 'suspended', active = false, review_kind = 'refused', review_note = v_reason
  where id = p_business_id;
  if not found then
    raise exception 'Établissement introuvable';
  end if;
  insert into public.business_notes (business_id, kind, title, body)
  values (p_business_id, 'note', 'Refus', v_reason);
  insert into public.operator_activity_logs (actor_id, action, detail)
  values (auth.uid(), 'business_refused', p_business_id::text);
end;
$$;

create or replace function public.admin_delete_business(p_business_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_linked integer;
begin
  perform public.assert_admin();
  select
    (select count(*) from public.table_reservations where business_id = p_business_id)
    + (select count(*) from public.hotel_stays where business_id = p_business_id)
    + (select count(*) from public.listing_stays where business_id = p_business_id)
    + (select count(*) from public.appointments where business_id = p_business_id)
    + (select count(*) from public.food_orders where business_id = p_business_id)
    + (select count(*) from public.conversations where business_id = p_business_id)
  into v_linked;
  if v_linked > 0 then
    raise exception 'Des demandes ou des conversations sont liées à cet établissement. La suppression est refusée.';
  end if;
  delete from public.businesses where id = p_business_id;
  if not found then
    raise exception 'Établissement introuvable';
  end if;
  insert into public.operator_activity_logs (actor_id, action, detail)
  values (auth.uid(), 'business_deleted', p_business_id::text);
end;
$$;

create or replace function public.admin_business_register(p_query text, p_category text, p_status text, p_city text)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_query text := replace(replace(btrim(coalesce(p_query, '')), '%', ''), '_', '');
begin
  perform public.assert_admin();
  return coalesce((
    select jsonb_agg(row_to_json(hit) order by hit.created_at desc)
    from (
      select
        b.id,
        b.name,
        b.category::text as category,
        b.status::text as status,
        b.active,
        b.review_kind,
        b.review_note,
        b.created_at,
        c.phone,
        l.city,
        u.email::text as owner_email,
        s.plan_code,
        (
          (select count(*) from public.table_reservations r where r.business_id = b.id)
          + (select count(*) from public.hotel_stays r where r.business_id = b.id)
          + (select count(*) from public.listing_stays r where r.business_id = b.id)
          + (select count(*) from public.appointments r where r.business_id = b.id)
        )::integer as reservations,
        (select count(*) from public.food_orders o where o.business_id = b.id)::integer as orders
      from public.businesses b
      left join public.business_contacts c on c.business_id = b.id
      left join public.business_locations l on l.business_id = b.id
      left join public.business_subscriptions s on s.business_id = b.id
      left join lateral (
        select m.user_id from public.business_members m
        where m.business_id = b.id and m.role = 'owner'
        limit 1
      ) owner on true
      left join auth.users u on u.id = owner.user_id
      where (v_query = '' or b.name ilike '%' || v_query || '%' or coalesce(u.email::text, '') ilike '%' || v_query || '%')
        and (coalesce(p_category, '') = '' or b.category::text = p_category)
        and (coalesce(p_status, '') = '' or b.status::text = p_status or (p_status = 'refused' and b.review_kind = 'refused'))
        and (coalesce(p_city, '') = '' or coalesce(l.city, '') ilike '%' || replace(replace(btrim(p_city), '%', ''), '_', '') || '%')
      order by b.created_at desc
      limit 200
    ) hit
  ), '[]'::jsonb);
end;
$$;

create or replace function public.admin_control_center(p_days integer)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_days integer := least(greatest(coalesce(p_days, 14), 7), 90);
begin
  perform public.assert_admin();
  return jsonb_build_object(
    'pending', (select count(*) from public.businesses where status = 'pending'),
    'active', (select count(*) from public.businesses where active and status = 'approved'),
    'suspended', (select count(*) from public.businesses where status = 'suspended' and review_kind <> 'refused'),
    'refused', (select count(*) from public.businesses where review_kind = 'refused'),
    'new_customers', (select count(*) from public.customers where created_at >= now() - interval '7 days'),
    'reservation_pending', (
      (select count(*) from public.table_reservations where status = 'pending')
      + (select count(*) from public.hotel_stays where status = 'pending')
      + (select count(*) from public.listing_stays where status = 'pending')
      + (select count(*) from public.appointments where status = 'pending')
    ),
    'reservation_confirmed', (
      (select count(*) from public.table_reservations where status = 'confirmed')
      + (select count(*) from public.hotel_stays where status = 'confirmed')
      + (select count(*) from public.listing_stays where status = 'confirmed')
      + (select count(*) from public.appointments where status = 'confirmed')
    ),
    'reservation_cancelled', (
      (select count(*) from public.table_reservations where status = 'cancelled')
      + (select count(*) from public.hotel_stays where status = 'cancelled')
      + (select count(*) from public.listing_stays where status = 'cancelled')
      + (select count(*) from public.appointments where status = 'cancelled')
    ),
    'orders_received', (select count(*) from public.food_orders where status = 'received'),
    'orders_open', (select count(*) from public.food_orders where status in ('preparing', 'ready')),
    'orders_done', (select count(*) from public.food_orders where status in ('delivered')),
    'orders_cancelled', (select count(*) from public.food_orders where status = 'cancelled'),
    'revenue_cents', null,
    'categories', coalesce((
      select jsonb_object_agg(category, total)
      from (
        select b.category::text as category, count(*) as total
        from public.businesses b
        group by b.category
      ) grouped
    ), '{}'::jsonb),
    'days', coalesce((
      select jsonb_agg(jsonb_build_object('day', day::date, 'count', total) order by day)
      from (
        select d.day, count(c.id) as total
        from generate_series(date_trunc('day', now()) - make_interval(days => v_days - 1), date_trunc('day', now()), interval '1 day') as d(day)
        left join public.conversations c on date_trunc('day', c.created_at) = d.day
        group by d.day
      ) series
    ), '[]'::jsonb),
    'recent_businesses', coalesce((
      select jsonb_agg(row_to_json(hit))
      from (
        select b.id, b.name, b.category::text as category, b.status::text as status, b.created_at
        from public.businesses b
        order by b.created_at desc
        limit 5
      ) hit
    ), '[]'::jsonb),
    'recent_reservations', coalesce((
      select jsonb_agg(row_to_json(hit))
      from (
        select * from (
          select 'table'::text as kind, r.customer_name, b.name as business_name, r.status::text as status, r.created_at
          from public.table_reservations r join public.businesses b on b.id = r.business_id
          union all
          select 'hotel', r.customer_name, b.name, r.status::text, r.created_at
          from public.hotel_stays r join public.businesses b on b.id = r.business_id
          union all
          select 'apartment', r.customer_name, b.name, r.status::text, r.created_at
          from public.listing_stays r join public.businesses b on b.id = r.business_id
          union all
          select 'beauty', r.customer_name, b.name, r.status::text, r.created_at
          from public.appointments r join public.businesses b on b.id = r.business_id
        ) all_rows
        order by created_at desc
        limit 8
      ) hit
    ), '[]'::jsonb),
    'recent_orders', coalesce((
      select jsonb_agg(row_to_json(hit))
      from (
        select o.ref, o.customer_name, b.name as business_name, o.status::text as status, o.total_cents, o.created_at
        from public.food_orders o
        join public.businesses b on b.id = o.business_id
        order by o.created_at desc
        limit 8
      ) hit
    ), '[]'::jsonb)
  );
end;
$$;

create or replace function public.admin_list_reservations(p_query text, p_status text, p_kind text, p_limit integer, p_offset integer)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_query text := replace(replace(btrim(coalesce(p_query, '')), '%', ''), '_', '');
  v_limit integer := least(greatest(coalesce(p_limit, 30), 1), 100);
  v_offset integer := greatest(coalesce(p_offset, 0), 0);
begin
  perform public.assert_admin();
  return coalesce((
    select jsonb_agg(row_to_json(hit))
    from (
      select * from (
        select 'table'::text as kind, r.id, r.customer_name, b.name as business_name, r.status::text as status,
          r.guests::text as detail, to_char(r.reserved_on, 'YYYY-MM-DD') || ' ' || to_char(r.reserved_at, 'HH24:MI') as moment, r.created_at
        from public.table_reservations r join public.businesses b on b.id = r.business_id
        union all
        select 'hotel', r.id, r.customer_name, b.name, r.status::text, r.arrival::text || ' → ' || r.departure::text, r.arrival::text, r.created_at
        from public.hotel_stays r join public.businesses b on b.id = r.business_id
        union all
        select 'apartment', r.id, r.customer_name, b.name, r.status::text, r.arrival::text || ' → ' || r.departure::text, r.arrival::text, r.created_at
        from public.listing_stays r join public.businesses b on b.id = r.business_id
        union all
        select 'beauty', r.id, r.customer_name, b.name, r.status::text, to_char(r.starts_at, 'YYYY-MM-DD HH24:MI'), to_char(r.starts_at, 'YYYY-MM-DD HH24:MI'), r.created_at
        from public.appointments r join public.businesses b on b.id = r.business_id
      ) all_rows
      where (coalesce(p_kind, '') = '' or kind = p_kind)
        and (coalesce(p_status, '') = '' or status = p_status)
        and (v_query = '' or customer_name ilike '%' || v_query || '%' or business_name ilike '%' || v_query || '%')
      order by created_at desc
      limit v_limit offset v_offset
    ) hit
  ), '[]'::jsonb);
end;
$$;

create or replace function public.admin_list_orders(p_query text, p_status text, p_limit integer, p_offset integer)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_query text := replace(replace(btrim(coalesce(p_query, '')), '%', ''), '_', '');
  v_limit integer := least(greatest(coalesce(p_limit, 30), 1), 100);
  v_offset integer := greatest(coalesce(p_offset, 0), 0);
begin
  perform public.assert_admin();
  return coalesce((
    select jsonb_agg(row_to_json(hit))
    from (
      select
        o.id,
        o.ref,
        o.customer_name,
        b.name as business_name,
        o.mode::text as mode,
        o.status::text as status,
        o.total_cents,
        o.created_at,
        coalesce((
          select jsonb_agg(jsonb_build_object('name', i.name_snapshot, 'quantity', i.quantity, 'unit_price_cents', i.unit_price_cents))
          from public.food_order_items i where i.order_id = o.id
        ), '[]'::jsonb) as items
      from public.food_orders o
      join public.businesses b on b.id = o.business_id
      where (coalesce(p_status, '') = '' or o.status::text = p_status)
        and (v_query = '' or o.customer_name ilike '%' || v_query || '%' or o.ref ilike '%' || v_query || '%' or b.name ilike '%' || v_query || '%')
      order by o.created_at desc
      limit v_limit offset v_offset
    ) hit
  ), '[]'::jsonb);
end;
$$;

create or replace function public.admin_subscription_board()
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  perform public.assert_admin();
  return jsonb_build_object(
    'plans', coalesce((
      select jsonb_agg(jsonb_build_object('code', code, 'name', name, 'summary', summary, 'price_cents', price_cents) order by code)
      from public.subscription_plans
    ), '[]'::jsonb),
    'subscriptions', coalesce((
      select jsonb_agg(jsonb_build_object(
        'business_id', s.business_id,
        'business_name', b.name,
        'plan_code', s.plan_code,
        'status', s.status,
        'started_at', s.started_at,
        'renews_at', s.renews_at
      ) order by b.name)
      from public.business_subscriptions s
      join public.businesses b on b.id = s.business_id
    ), '[]'::jsonb),
    'events', coalesce((
      select jsonb_agg(jsonb_build_object('business_id', business_id, 'plan_code', plan_code, 'action', action, 'created_at', created_at) order by created_at desc)
      from (select * from public.subscription_events order by created_at desc limit 20) recent
    ), '[]'::jsonb),
    'payments', coalesce((
      select jsonb_agg(jsonb_build_object('business_id', business_id, 'amount_cents', amount_cents, 'paid_at', paid_at, 'reference', reference))
      from public.subscription_payments
    ), '[]'::jsonb)
  );
end;
$$;

create or replace function public.admin_set_subscription(p_business_id uuid, p_plan_code text)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  perform public.assert_admin();
  if not exists (select 1 from public.subscription_plans where code = p_plan_code) then
    raise exception 'Formule inconnue';
  end if;
  if not exists (select 1 from public.businesses where id = p_business_id) then
    raise exception 'Établissement introuvable';
  end if;
  insert into public.business_subscriptions (business_id, plan_code, status, started_at)
  values (p_business_id, p_plan_code, 'unbilled', now())
  on conflict (business_id) do update
  set plan_code = excluded.plan_code, status = 'unbilled', updated_at = now();
  insert into public.subscription_events (business_id, plan_code, action, actor_id)
  values (p_business_id, p_plan_code, 'assigned', auth.uid());
end;
$$;

create or replace function public.member_subscription(p_business_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  perform public.assert_member(p_business_id);
  return jsonb_build_object(
    'plans', coalesce((
      select jsonb_agg(jsonb_build_object('code', code, 'name', name, 'summary', summary, 'price_cents', price_cents) order by code)
      from public.subscription_plans
    ), '[]'::jsonb),
    'current', (
      select jsonb_build_object('plan_code', plan_code, 'status', status, 'started_at', started_at, 'renews_at', renews_at)
      from public.business_subscriptions where business_id = p_business_id
    ),
    'payments', '[]'::jsonb
  );
end;
$$;

create or replace function public.member_activity(p_business_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_requests integer;
  v_confirmed integer;
begin
  perform public.assert_member(p_business_id);
  select
    (select count(*) from public.table_reservations where business_id = p_business_id)
    + (select count(*) from public.hotel_stays where business_id = p_business_id)
    + (select count(*) from public.listing_stays where business_id = p_business_id)
    + (select count(*) from public.appointments where business_id = p_business_id)
  into v_requests;
  select
    (select count(*) from public.table_reservations where business_id = p_business_id and status = 'confirmed')
    + (select count(*) from public.hotel_stays where business_id = p_business_id and status = 'confirmed')
    + (select count(*) from public.listing_stays where business_id = p_business_id and status = 'confirmed')
    + (select count(*) from public.appointments where business_id = p_business_id and status = 'confirmed')
  into v_confirmed;
  return jsonb_build_object(
    'reservations_today', (
      (select count(*) from public.table_reservations where business_id = p_business_id and reserved_on = current_date)
      + (select count(*) from public.hotel_stays where business_id = p_business_id and arrival = current_date)
      + (select count(*) from public.listing_stays where business_id = p_business_id and arrival = current_date)
      + (select count(*) from public.appointments where business_id = p_business_id and starts_at::date = current_date)
    ),
    'reservations_pending', (
      (select count(*) from public.table_reservations where business_id = p_business_id and status = 'pending')
      + (select count(*) from public.hotel_stays where business_id = p_business_id and status = 'pending')
      + (select count(*) from public.listing_stays where business_id = p_business_id and status = 'pending')
      + (select count(*) from public.appointments where business_id = p_business_id and status = 'pending')
    ),
    'reservations', v_requests,
    'orders_today', (select count(*) from public.food_orders where business_id = p_business_id and created_at >= date_trunc('day', now())),
    'orders_open', (select count(*) from public.food_orders where business_id = p_business_id and status in ('received', 'preparing', 'ready')),
    'orders', (select count(*) from public.food_orders where business_id = p_business_id),
    'conversations', (select count(*) from public.conversations where business_id = p_business_id),
    'confirmation_rate', case when v_requests = 0 then null else round(v_confirmed::numeric / v_requests, 4) end
  );
end;
$$;

create or replace function public.member_conversations(p_business_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  perform public.assert_member(p_business_id);
  return coalesce((
    select jsonb_agg(row_to_json(hit))
    from (
      select c.id, c.customer_name, c.status, c.mode, c.last_body, c.updated_at, c.source
      from public.conversations c
      where c.business_id = p_business_id
      order by c.updated_at desc
      limit 50
    ) hit
  ), '[]'::jsonb);
end;
$$;

create or replace function public.admin_list_operators()
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  perform public.assert_admin();
  return coalesce((
    select jsonb_agg(row_to_json(hit))
    from (
      select a.user_id, a.created_at, u.email::text as email, coalesce(p.full_name, '') as full_name
      from public.platform_admins a
      join auth.users u on u.id = a.user_id
      left join public.profiles p on p.id = a.user_id
      order by a.created_at
    ) hit
  ), '[]'::jsonb);
end;
$$;

create or replace function public.admin_grant_operator(p_email text)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_id uuid;
begin
  perform public.assert_admin();
  select id into v_id from auth.users where lower(email) = lower(btrim(p_email));
  if v_id is null then
    raise exception 'Aucun compte NEXORA ne correspond à cet email';
  end if;
  insert into public.platform_admins (user_id) values (v_id)
  on conflict (user_id) do nothing;
  insert into public.operator_activity_logs (actor_id, action, detail)
  values (auth.uid(), 'operator_granted', v_id::text);
end;
$$;

create or replace function public.admin_revoke_operator(p_user_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_count integer;
begin
  perform public.assert_admin();
  if p_user_id = auth.uid() then
    select count(*) into v_count from public.platform_admins;
    if v_count <= 1 then
      raise exception 'Le dernier administrateur ne peut pas être retiré';
    end if;
  end if;
  delete from public.platform_admins where user_id = p_user_id;
  if not found then
    raise exception 'Opérateur introuvable';
  end if;
end;
$$;

create or replace function public.admin_platform_settings()
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  perform public.assert_admin();
  return (
    select jsonb_build_object('display_name', display_name, 'timezone', timezone, 'locale', locale)
    from public.platform_settings where id = 1
  );
end;
$$;

create or replace function public.admin_save_platform_settings(p_display_name text, p_timezone text, p_locale text)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  perform public.assert_admin();
  if char_length(btrim(coalesce(p_display_name, ''))) < 2 then
    raise exception 'Le nom affiché est trop court';
  end if;
  update public.platform_settings
  set display_name = btrim(p_display_name), timezone = btrim(p_timezone), locale = btrim(p_locale), updated_at = now()
  where id = 1;
end;
$$;

create or replace function public.admin_audit_feed()
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  perform public.assert_admin();
  return coalesce((
    select jsonb_agg(row_to_json(hit))
    from (
      select action, detail, created_at
      from public.operator_activity_logs
      order by created_at desc
      limit 30
    ) hit
  ), '[]'::jsonb);
end;
$$;

revoke all on function public.admin_refuse_business(uuid, text) from public, anon, authenticated;
revoke all on function public.admin_delete_business(uuid) from public, anon, authenticated;
revoke all on function public.admin_business_register(text, text, text, text) from public, anon, authenticated;
revoke all on function public.admin_control_center(integer) from public, anon, authenticated;
revoke all on function public.admin_list_reservations(text, text, text, integer, integer) from public, anon, authenticated;
revoke all on function public.admin_list_orders(text, text, integer, integer) from public, anon, authenticated;
revoke all on function public.admin_subscription_board() from public, anon, authenticated;
revoke all on function public.admin_set_subscription(uuid, text) from public, anon, authenticated;
revoke all on function public.member_subscription(uuid) from public, anon, authenticated;
revoke all on function public.member_activity(uuid) from public, anon, authenticated;
revoke all on function public.member_conversations(uuid) from public, anon, authenticated;
revoke all on function public.admin_list_operators() from public, anon, authenticated;
revoke all on function public.admin_grant_operator(text) from public, anon, authenticated;
revoke all on function public.admin_revoke_operator(uuid) from public, anon, authenticated;
revoke all on function public.admin_platform_settings() from public, anon, authenticated;
revoke all on function public.admin_save_platform_settings(text, text, text) from public, anon, authenticated;
revoke all on function public.admin_audit_feed() from public, anon, authenticated;

grant execute on function public.admin_refuse_business(uuid, text) to authenticated, service_role;
grant execute on function public.admin_delete_business(uuid) to authenticated, service_role;
grant execute on function public.admin_business_register(text, text, text, text) to authenticated, service_role;
grant execute on function public.admin_control_center(integer) to authenticated, service_role;
grant execute on function public.admin_list_reservations(text, text, text, integer, integer) to authenticated, service_role;
grant execute on function public.admin_list_orders(text, text, integer, integer) to authenticated, service_role;
grant execute on function public.admin_subscription_board() to authenticated, service_role;
grant execute on function public.admin_set_subscription(uuid, text) to authenticated, service_role;
grant execute on function public.member_subscription(uuid) to authenticated, service_role;
grant execute on function public.member_activity(uuid) to authenticated, service_role;
grant execute on function public.member_conversations(uuid) to authenticated, service_role;
grant execute on function public.admin_list_operators() to authenticated, service_role;
grant execute on function public.admin_grant_operator(text) to authenticated, service_role;
grant execute on function public.admin_revoke_operator(uuid) to authenticated, service_role;
grant execute on function public.admin_platform_settings() to authenticated, service_role;
grant execute on function public.admin_save_platform_settings(text, text, text) to authenticated, service_role;
grant execute on function public.admin_audit_feed() to authenticated, service_role;
