-- Forms, automations, webhooks, knowledge base, and supervision RPCs.

create extension if not exists pgcrypto;

create table if not exists public.booking_form_tokens (
  id uuid primary key default gen_random_uuid(),
  token text not null unique,
  business_id uuid not null references public.businesses (id) on delete cascade,
  category text not null,
  customer_wa_id text not null default '',
  customer_phone text not null default '',
  conversation_id uuid,
  expires_at timestamptz not null,
  used_at timestamptz,
  created_at timestamptz not null default now(),
  constraint booking_form_tokens_token check (char_length(token) between 16 and 80),
  constraint booking_form_tokens_category check (category in ('restaurant', 'hotel', 'apartment', 'beauty'))
);

create index if not exists booking_form_tokens_expires_idx on public.booking_form_tokens (expires_at) where used_at is null;

create table if not exists public.automations (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  trigger text not null,
  conditions jsonb not null default '{}'::jsonb,
  actions jsonb not null default '[]'::jsonb,
  message_template text not null default '',
  enabled boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint automations_name check (char_length(btrim(name)) between 2 and 120),
  constraint automations_trigger check (char_length(trigger) between 2 and 80)
);

create table if not exists public.automation_runs (
  id uuid primary key default gen_random_uuid(),
  automation_id uuid not null references public.automations (id) on delete cascade,
  related_id uuid,
  status text not null default 'queued',
  detail text not null default '',
  created_at timestamptz not null default now(),
  finished_at timestamptz,
  constraint automation_runs_status check (status in ('queued', 'running', 'done', 'failed'))
);

create table if not exists public.webhook_endpoints (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  url text not null,
  events text[] not null default '{}',
  secret_hash text not null default '',
  headers jsonb not null default '{}'::jsonb,
  enabled boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint webhook_endpoints_name check (char_length(btrim(name)) between 2 and 120),
  constraint webhook_endpoints_url check (url ~ '^https://')
);

create table if not exists public.webhook_deliveries (
  id uuid primary key default gen_random_uuid(),
  endpoint_id uuid not null references public.webhook_endpoints (id) on delete cascade,
  event text not null,
  payload jsonb not null,
  status text not null default 'queued',
  attempts integer not null default 0,
  last_status_code integer,
  last_error text,
  idempotency_key text not null unique,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint webhook_deliveries_status check (status in ('queued', 'processing', 'done', 'dead'))
);

create table if not exists public.knowledge_documents (
  id uuid primary key default gen_random_uuid(),
  scope text not null,
  category text,
  business_id uuid references public.businesses (id) on delete cascade,
  title text not null,
  body text not null default '',
  enabled boolean not null default true,
  published_version integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint knowledge_documents_scope check (scope in ('global', 'category', 'business')),
  constraint knowledge_documents_title check (char_length(btrim(title)) between 2 and 160)
);

create table if not exists public.knowledge_versions (
  id uuid primary key default gen_random_uuid(),
  document_id uuid not null references public.knowledge_documents (id) on delete cascade,
  version integer not null,
  title text not null,
  body text not null,
  published boolean not null default false,
  created_by uuid,
  created_at timestamptz not null default now(),
  unique (document_id, version)
);

create table if not exists public.supervision_events (
  id uuid primary key default gen_random_uuid(),
  kind text not null,
  severity text not null default 'info',
  related_id uuid,
  business_id uuid,
  detail text not null default '',
  payload jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  constraint supervision_events_kind check (char_length(kind) between 2 and 80),
  constraint supervision_events_severity check (severity in ('info', 'warn', 'error'))
);

create index if not exists supervision_events_created_idx on public.supervision_events (created_at desc);

alter table public.booking_form_tokens enable row level security;
alter table public.automations enable row level security;
alter table public.automation_runs enable row level security;
alter table public.webhook_endpoints enable row level security;
alter table public.webhook_deliveries enable row level security;
alter table public.knowledge_documents enable row level security;
alter table public.knowledge_versions enable row level security;
alter table public.supervision_events enable row level security;

revoke all on public.booking_form_tokens from public, anon, authenticated;
revoke all on public.automations from public, anon, authenticated;
revoke all on public.automation_runs from public, anon, authenticated;
revoke all on public.webhook_endpoints from public, anon, authenticated;
revoke all on public.webhook_deliveries from public, anon, authenticated;
revoke all on public.knowledge_documents from public, anon, authenticated;
revoke all on public.knowledge_versions from public, anon, authenticated;
revoke all on public.supervision_events from public, anon, authenticated;
grant all on public.booking_form_tokens to service_role;
grant all on public.automations to service_role;
grant all on public.automation_runs to service_role;
grant all on public.webhook_endpoints to service_role;
grant all on public.webhook_deliveries to service_role;
grant all on public.knowledge_documents to service_role;
grant all on public.knowledge_versions to service_role;
grant all on public.supervision_events to service_role;

create or replace function public.create_booking_form_token(
  p_business_id uuid,
  p_category text,
  p_customer_wa_id text default '',
  p_customer_phone text default '',
  p_conversation_id uuid default null,
  p_ttl_minutes integer default 120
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
  if not exists (select 1 from public.businesses where id = p_business_id and active and status = 'approved') then
    raise exception 'Établissement non autorisé';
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
begin
  select * into v_row from public.booking_form_tokens where token = btrim(p_token);
  if not found then raise exception 'Lien invalide'; end if;
  if v_row.used_at is not null then raise exception 'Lien déjà utilisé'; end if;
  if v_row.expires_at < now() then raise exception 'Lien expiré'; end if;
  select id, name, category::text, city, commune into v_business
  from public.businesses where id = v_row.business_id and active and status = 'approved';
  if not found then raise exception 'Établissement indisponible'; end if;
  return jsonb_build_object(
    'token', v_row.token,
    'business_id', v_business.id,
    'business_name', v_business.name,
    'category', v_row.category,
    'city', v_business.city,
    'commune', v_business.commune,
    'customer_phone', v_row.customer_phone,
    'expires_at', v_row.expires_at
  );
end;
$$;

create or replace function public.submit_booking_form_token(
  p_token text,
  p_customer_name text,
  p_payload jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_row public.booking_form_tokens%rowtype;
  v_table uuid;
  v_id uuid;
  v_on date;
  v_at time;
  v_guests integer;
  v_notes text;
begin
  select * into v_row from public.booking_form_tokens where token = btrim(p_token) for update;
  if not found then raise exception 'Lien invalide'; end if;
  if v_row.used_at is not null then raise exception 'Lien déjà utilisé'; end if;
  if v_row.expires_at < now() then raise exception 'Lien expiré'; end if;
  if char_length(btrim(coalesce(p_customer_name, ''))) < 2 then raise exception 'Nom du client requis'; end if;
  if v_row.category <> 'restaurant' then
    raise exception 'Ce formulaire accepte pour l’instant les réservations restaurant';
  end if;
  begin
    v_on := (p_payload ->> 'date')::date;
    v_at := (p_payload ->> 'time')::time;
  exception when others then
    raise exception 'Date ou heure invalide';
  end;
  v_guests := coalesce((p_payload ->> 'guests')::integer, 0);
  if v_guests < 1 or v_guests > 40 then raise exception 'Nombre de personnes invalide'; end if;
  v_notes := left(coalesce(btrim(p_payload ->> 'occasion'), '') || case when btrim(coalesce(p_payload ->> 'special_requests', '')) <> '' then ' · ' || btrim(p_payload ->> 'special_requests') else '' end, 1000);
  select id into v_table
  from public.restaurant_tables
  where business_id = v_row.business_id and state <> 'out_of_service' and capacity >= v_guests
  order by capacity
  limit 1;
  if v_table is null then raise exception 'Aucune table adaptée'; end if;
  if exists (
    select 1 from public.table_reservations
    where table_id = v_table and reserved_on = v_on and reserved_at = v_at and status in ('pending', 'confirmed')
  ) then
    raise exception 'Ce créneau est déjà réservé';
  end if;
  insert into public.table_reservations (
    business_id, table_id, customer_name, reserved_on, reserved_at, guests, status,
    customer_wa_id, customer_phone, notes, source, occasion, special_requests,
    seating_preference, table_preference
  ) values (
    v_row.business_id, v_table, btrim(p_customer_name), v_on, v_at, v_guests, 'pending',
    v_row.customer_wa_id, v_row.customer_phone, v_notes, 'whatsapp',
    left(coalesce(btrim(p_payload ->> 'occasion'), ''), 200),
    left(coalesce(btrim(p_payload ->> 'special_requests'), ''), 1000),
    left(coalesce(btrim(p_payload ->> 'seating_preference'), ''), 120),
    left(coalesce(btrim(p_payload ->> 'table_preference'), ''), 120)
  ) returning id into v_id;
  update public.table_reservations set reference = public.nexora_booking_reference(v_id) where id = v_id;
  update public.booking_form_tokens set used_at = now() where id = v_row.id;
  insert into public.supervision_events (kind, severity, related_id, business_id, detail)
  values ('form_submitted', 'info', v_id, v_row.business_id, 'Formulaire web de réservation soumis');
  return jsonb_build_object('reservation_id', v_id, 'reference', public.nexora_booking_reference(v_id));
end;
$$;

create or replace function public.admin_list_automations()
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  perform public.assert_admin();
  return coalesce((select jsonb_agg(row_to_json(a) order by a.created_at desc) from public.automations a), '[]'::jsonb);
end;
$$;

create or replace function public.admin_save_automation(
  p_id uuid,
  p_name text,
  p_trigger text,
  p_actions jsonb,
  p_message_template text,
  p_enabled boolean,
  p_conditions jsonb default '{}'::jsonb
)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_id uuid;
begin
  perform public.assert_admin();
  if p_id is null then
    insert into public.automations (name, trigger, actions, message_template, enabled, conditions)
    values (btrim(p_name), btrim(p_trigger), coalesce(p_actions, '[]'::jsonb), coalesce(p_message_template, ''), coalesce(p_enabled, true), coalesce(p_conditions, '{}'::jsonb))
    returning id into v_id;
  else
    update public.automations
    set name = btrim(p_name),
        trigger = btrim(p_trigger),
        actions = coalesce(p_actions, '[]'::jsonb),
        message_template = coalesce(p_message_template, ''),
        enabled = coalesce(p_enabled, true),
        conditions = coalesce(p_conditions, '{}'::jsonb),
        updated_at = now()
    where id = p_id
    returning id into v_id;
    if v_id is null then raise exception 'Automatisation introuvable'; end if;
  end if;
  return v_id;
end;
$$;

create or replace function public.admin_list_webhooks()
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  perform public.assert_admin();
  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'id', w.id, 'name', w.name, 'url', w.url, 'events', w.events,
      'enabled', w.enabled, 'created_at', w.created_at, 'has_secret', w.secret_hash <> ''
    ) order by w.created_at desc)
    from public.webhook_endpoints w
  ), '[]'::jsonb);
end;
$$;

create or replace function public.admin_save_webhook(
  p_id uuid,
  p_name text,
  p_url text,
  p_events text[],
  p_enabled boolean,
  p_secret text default null
)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_id uuid;
  v_hash text;
begin
  perform public.assert_admin();
  if p_url is null or p_url !~ '^https://' then raise exception 'URL HTTPS requise'; end if;
  v_hash := case when coalesce(btrim(p_secret), '') = '' then null else encode(digest(p_secret, 'sha256'), 'hex') end;
  if p_id is null then
    insert into public.webhook_endpoints (name, url, events, enabled, secret_hash)
    values (btrim(p_name), btrim(p_url), coalesce(p_events, '{}'), coalesce(p_enabled, true), coalesce(v_hash, ''))
    returning id into v_id;
  else
    update public.webhook_endpoints
    set name = btrim(p_name),
        url = btrim(p_url),
        events = coalesce(p_events, '{}'),
        enabled = coalesce(p_enabled, true),
        secret_hash = coalesce(v_hash, secret_hash),
        updated_at = now()
    where id = p_id
    returning id into v_id;
    if v_id is null then raise exception 'Webhook introuvable'; end if;
  end if;
  return v_id;
end;
$$;

create or replace function public.admin_list_knowledge()
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  perform public.assert_admin();
  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'id', d.id, 'scope', d.scope, 'category', d.category, 'business_id', d.business_id,
      'title', d.title, 'body', d.body, 'enabled', d.enabled, 'published_version', d.published_version,
      'updated_at', d.updated_at
    ) order by d.updated_at desc)
    from public.knowledge_documents d
  ), '[]'::jsonb);
end;
$$;

create or replace function public.admin_save_knowledge(
  p_id uuid,
  p_scope text,
  p_title text,
  p_body text,
  p_enabled boolean,
  p_category text default null,
  p_business_id uuid default null,
  p_publish boolean default true
)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_id uuid;
  v_version integer;
begin
  perform public.assert_admin();
  if p_scope not in ('global', 'category', 'business') then raise exception 'Portée invalide'; end if;
  if p_id is null then
    insert into public.knowledge_documents (scope, category, business_id, title, body, enabled, published_version)
    values (p_scope, nullif(p_category, ''), p_business_id, btrim(p_title), coalesce(p_body, ''), coalesce(p_enabled, true), case when p_publish then 1 else 0 end)
    returning id into v_id;
    v_version := 1;
  else
    update public.knowledge_documents
    set scope = p_scope,
        category = nullif(p_category, ''),
        business_id = p_business_id,
        title = btrim(p_title),
        body = coalesce(p_body, ''),
        enabled = coalesce(p_enabled, true),
        published_version = case when p_publish then published_version + 1 else published_version end,
        updated_at = now()
    where id = p_id
    returning id, published_version into v_id, v_version;
    if v_id is null then raise exception 'Document introuvable'; end if;
  end if;
  if p_publish then
    insert into public.knowledge_versions (document_id, version, title, body, published, created_by)
    values (v_id, greatest(v_version, 1), btrim(p_title), coalesce(p_body, ''), true, auth.uid());
  end if;
  return v_id;
end;
$$;

create or replace function public.get_published_knowledge(p_business_id uuid default null, p_category text default null)
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(jsonb_agg(jsonb_build_object(
    'scope', d.scope, 'title', d.title, 'body', left(d.body, 2500)
  ) order by d.scope, d.updated_at desc), '[]'::jsonb)
  from public.knowledge_documents d
  where d.enabled and d.published_version > 0
    and (
      d.scope = 'global'
      or (d.scope = 'category' and d.category = coalesce(p_category, d.category))
      or (d.scope = 'business' and d.business_id = p_business_id)
    );
$$;

create or replace function public.admin_supervision_board()
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  perform public.assert_admin();
  return jsonb_build_object(
    'auto_reservations', (select count(*) from public.table_reservations where source = 'whatsapp'),
    'incomplete_reservations', (
      select count(*) from public.table_reservations
      where status = 'pending' and (customer_name = 'Client' or btrim(customer_wa_id) = '')
    ),
    'outbound_dead', (select count(*) from public.whatsapp_outbound_jobs where status = 'dead'),
    'outbound_queued', (select count(*) from public.whatsapp_outbound_jobs where status = 'queued'),
    'webhook_dead', (select count(*) from public.webhook_deliveries where status = 'dead'),
    'forms_used_24h', (select count(*) from public.booking_form_tokens where used_at >= now() - interval '24 hours'),
    'human_conversations', (
      select count(*) from public.conversations
      where source = 'whatsapp' and (mode = 'human' or needs_human)
    ),
    'recent_events', coalesce((
      select jsonb_agg(row_to_json(e) order by e.created_at desc)
      from (
        select id, kind, severity, related_id, business_id, detail, created_at
        from public.supervision_events
        order by created_at desc
        limit 40
      ) e
    ), '[]'::jsonb),
    'recent_dead_outbound', coalesce((
      select jsonb_agg(row_to_json(j) order by j.updated_at desc)
      from (
        select id, chat, kind, related_id, attempts, last_error, updated_at
        from public.whatsapp_outbound_jobs
        where status = 'dead'
        order by updated_at desc
        limit 20
      ) j
    ), '[]'::jsonb)
  );
end;
$$;

create or replace function public.log_supervision_event(
  p_kind text,
  p_detail text,
  p_severity text default 'info',
  p_related_id uuid default null,
  p_business_id uuid default null,
  p_payload jsonb default '{}'::jsonb
)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_id uuid;
begin
  if coalesce(auth.role(), '') is distinct from 'service_role' and auth.uid() is null then
    raise exception 'Accès refusé';
  end if;
  insert into public.supervision_events (kind, severity, related_id, business_id, detail, payload)
  values (
    left(btrim(p_kind), 80),
    coalesce(nullif(p_severity, ''), 'info'),
    p_related_id,
    p_business_id,
    left(coalesce(p_detail, ''), 1000),
    coalesce(p_payload, '{}'::jsonb)
  ) returning id into v_id;
  return v_id;
end;
$$;

create or replace function public.get_public_business_media(p_business_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  if not exists (
    select 1 from public.businesses
    where id = p_business_id and active and status = 'approved'
  ) then
    return '[]'::jsonb;
  end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'id', m.id,
      'media_type', m.media_type,
      'alt_text', m.alt_text,
      'object_path', m.object_path,
      'is_cover', m.is_cover,
      'position', m.position
    ) order by m.is_cover desc, m.position, m.created_at)
    from public.business_media m
    where m.business_id = p_business_id
  ), '[]'::jsonb);
end;
$$;

grant execute on function public.get_public_business_media(uuid) to anon, authenticated, service_role;
grant execute on function public.create_booking_form_token(uuid, text, text, text, uuid, integer) to authenticated, service_role;
grant execute on function public.get_booking_form_token(text) to anon, authenticated, service_role;
grant execute on function public.submit_booking_form_token(text, text, jsonb) to anon, authenticated, service_role;
grant execute on function public.admin_list_automations() to authenticated, service_role;
grant execute on function public.admin_save_automation(uuid, text, text, jsonb, text, boolean, jsonb) to authenticated, service_role;
grant execute on function public.admin_list_webhooks() to authenticated, service_role;
grant execute on function public.admin_save_webhook(uuid, text, text, text[], boolean, text) to authenticated, service_role;
grant execute on function public.admin_list_knowledge() to authenticated, service_role;
grant execute on function public.admin_save_knowledge(uuid, text, text, text, boolean, text, uuid, boolean) to authenticated, service_role;
grant execute on function public.get_published_knowledge(uuid, text) to anon, authenticated, service_role;
grant execute on function public.admin_supervision_board() to authenticated, service_role;
grant execute on function public.log_supervision_event(text, text, text, uuid, uuid, jsonb) to authenticated, service_role;
