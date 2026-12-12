-- One NEXORA WhatsApp line. Establishment phones stay in business_contacts.

alter table public.whatsapp_accounts add column scope text;
update public.whatsapp_accounts
set scope = case when business_id is not null then 'retired' else 'central' end
where scope is null;
alter table public.whatsapp_accounts alter column scope set default 'central';
alter table public.whatsapp_accounts alter column scope set not null;
alter table public.whatsapp_accounts drop constraint if exists whatsapp_accounts_business_id_key;
alter table public.whatsapp_accounts alter column business_id drop not null;
alter table public.whatsapp_accounts
  add constraint whatsapp_accounts_scope check (scope in ('central', 'retired'));
create unique index whatsapp_accounts_one_central
  on public.whatsapp_accounts (scope)
  where scope = 'central';

create table public.customers (
  id uuid primary key default gen_random_uuid(),
  wa_id text not null unique,
  phone text not null,
  display_name text not null default '',
  blocked boolean not null default false,
  blocked_reason text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint customers_phone check (phone ~ '^[0-9]{8,15}$')
);

create trigger customers_touch before update on public.customers
for each row execute function public.touch_updated_at();

alter table public.conversations alter column business_id drop not null;
alter table public.conversations alter column account_id drop not null;
alter table public.conversations add column customer_id uuid references public.customers (id);
alter table public.conversations add column status text not null default 'open';
alter table public.conversations add column mode text not null default 'ai';
alter table public.conversations add column needs_human boolean not null default false;
alter table public.conversations add column category text not null default '';
alter table public.conversations add column unread_count integer not null default 0;
alter table public.conversations add column last_body text not null default '';
alter table public.conversations add column source text not null default 'whatsapp';
alter table public.conversations add column customer_name text not null default '';
alter table public.conversations add column assigned_user_id uuid;

alter table public.conversations
  add constraint conversations_status check (status in ('open', 'pending', 'closed', 'transferred'));
alter table public.conversations
  add constraint conversations_mode check (mode in ('ai', 'human'));
alter table public.conversations
  add constraint conversations_source check (source in ('whatsapp', 'sandbox'));
alter table public.conversations
  add constraint conversations_unread check (unread_count >= 0);

create unique index conversations_sandbox_customer
  on public.conversations (customer_wa_id)
  where source = 'sandbox';

alter table public.whatsapp_messages alter column business_id drop not null;
alter table public.whatsapp_events alter column business_id drop not null;
alter table public.whatsapp_messages add column transport_state text;
alter table public.whatsapp_messages add column media_kind text;
alter table public.whatsapp_messages add column transcript text;
alter table public.whatsapp_messages
  add constraint whatsapp_messages_transport check (
    transport_state is null or transport_state in ('accepted', 'sent', 'delivered', 'read')
  );

alter table public.ai_usage_logs alter column business_id drop not null;
alter table public.ai_tool_calls alter column business_id drop not null;

create table public.conversation_notes (
  id uuid primary key default gen_random_uuid(),
  conversation_id uuid not null references public.conversations (id) on delete cascade,
  author_id uuid not null,
  body text not null,
  created_at timestamptz not null default now(),
  constraint conversation_notes_body check (char_length(btrim(body)) between 1 and 2000)
);

create table public.conversation_assignments (
  id uuid primary key default gen_random_uuid(),
  conversation_id uuid not null references public.conversations (id) on delete cascade,
  operator_id uuid not null,
  assigned_by uuid not null,
  created_at timestamptz not null default now()
);

create table public.operator_activity_logs (
  id uuid primary key default gen_random_uuid(),
  actor_id uuid,
  conversation_id uuid references public.conversations (id) on delete set null,
  action text not null,
  detail text not null default '',
  created_at timestamptz not null default now()
);

create table public.ai_settings (
  id integer primary key default 1,
  enabled boolean not null default false,
  instructions text not null default '',
  tone text not null default '',
  languages text not null default 'fr',
  rules text not null default '',
  model text not null default '',
  daily_token_limit integer,
  updated_at timestamptz not null default now(),
  constraint ai_settings_singleton check (id = 1),
  constraint ai_settings_limit check (daily_token_limit is null or daily_token_limit >= 0)
);

insert into public.ai_settings (id) values (1);

create table public.quick_replies (
  id uuid primary key default gen_random_uuid(),
  title text not null,
  body text not null,
  created_at timestamptz not null default now(),
  constraint quick_replies_title check (char_length(btrim(title)) between 2 and 80),
  constraint quick_replies_body check (char_length(btrim(body)) between 1 and 1000)
);

create index conversations_inbox_idx on public.conversations (updated_at desc);

create or replace function public.assert_admin()
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if auth.uid() is null or not public.is_platform_admin(auth.uid()) then
    raise exception 'Accès refusé';
  end if;
end;
$$;

create or replace function public.request_whatsapp_link(p_business_id uuid, p_phone text)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
begin
  perform public.assert_member(p_business_id);
  raise exception 'Le numéro de l''établissement reste une coordonnée. Seul le numéro central NEXORA est relié à WhatsApp.';
end;
$$;

create or replace function public.whatsapp_account_overview(p_business_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_phone text;
begin
  perform public.assert_member(p_business_id);
  select phone into v_phone from public.business_contacts where business_id = p_business_id;
  return jsonb_build_object(
    'account', null,
    'contact_phone', coalesce(v_phone, ''),
    'session', null,
    'qr', null,
    'inbound', 0,
    'outbound', 0,
    'central', true
  );
end;
$$;

create or replace function public.assert_service_channel(p_business_id uuid, p_session_id text)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if coalesce(auth.role(), '') is distinct from 'service_role' then
    raise exception 'Accès refusé';
  end if;
  if not exists (
    select 1 from public.whatsapp_accounts
    where scope = 'central' and session_id = p_session_id and suspended = false
  ) then
    raise exception 'Le numéro central NEXORA n''est pas autorisé';
  end if;
  if not exists (
    select 1 from public.businesses
    where id = p_business_id and active and status = 'approved'
  ) then
    raise exception 'Établissement non autorisé';
  end if;
end;
$$;

create or replace function public.admin_list_whatsapp_accounts()
returns table (
  account_id uuid,
  business_id uuid,
  business_name text,
  phone text,
  session_id text,
  status text,
  license_tier text,
  suspended boolean,
  ai_enabled boolean,
  connected_at timestamptz,
  last_error text
)
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  perform public.assert_admin();
  return query
  select
    a.id,
    null::uuid,
    'NEXORA'::text,
    a.phone,
    a.session_id,
    a.status::text,
    a.license_tier,
    a.suspended,
    a.ai_enabled,
    a.connected_at,
    s.last_error
  from public.whatsapp_accounts a
  left join public.whatsapp_sessions s on s.account_id = a.id
  where a.scope = 'central'
  order by a.created_at desc;
end;
$$;

create or replace function public.central_whatsapp_status()
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_account public.whatsapp_accounts%rowtype;
  v_session public.whatsapp_sessions%rowtype;
  v_in integer := 0;
  v_out integer := 0;
  v_qr text;
  v_connected boolean := false;
  v_session_status text;
  v_error text;
begin
  perform public.assert_admin();
  select * into v_account from public.whatsapp_accounts where scope = 'central';
  if not found then
    return jsonb_build_object(
      'configured', false,
      'connected', false,
      'label', 'En attente de configuration',
      'phone', null,
      'status', 'absent',
      'session_status', null,
      'connected_at', null,
      'last_error', null,
      'inbound', 0,
      'outbound', 0,
      'ai_enabled', false,
      'qr', null
    );
  end if;
  select * into v_session from public.whatsapp_sessions where account_id = v_account.id;
  if found then
    v_session_status := v_session.status::text;
    v_error := v_session.last_error;
    v_connected := v_account.status = 'connected' and v_session.status = 'connected' and v_account.connected_at is not null;
    if v_session.qr_expires_at is not null and v_session.qr_expires_at > now() then
      v_qr := v_session.qr_text;
    end if;
  end if;
  select
    count(*) filter (where direction = 'in' and conversation_id in (select id from public.conversations where source = 'whatsapp')),
    count(*) filter (where direction = 'out' and transport_state is not null)
  into v_in, v_out
  from public.whatsapp_messages;
  return jsonb_build_object(
    'configured', true,
    'connected', v_connected,
    'label', case when v_connected then 'Connecté' else 'Non connecté' end,
    'phone', v_account.phone,
    'status', v_account.status,
    'session_status', v_session_status,
    'connected_at', v_account.connected_at,
    'last_error', v_error,
    'inbound', v_in,
    'outbound', v_out,
    'ai_enabled', v_account.ai_enabled,
    'qr', v_qr
  );
end;
$$;

create or replace function public.save_central_phone(p_phone text)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_phone text;
  v_account public.whatsapp_accounts%rowtype;
  v_session text;
begin
  perform public.assert_admin();
  v_phone := regexp_replace(coalesce(p_phone, ''), '[^0-9]', '', 'g');
  if v_phone !~ '^[0-9]{8,15}$' then
    raise exception 'Numéro invalide';
  end if;
  select * into v_account from public.whatsapp_accounts where scope = 'central';
  if found then
    if v_account.status = 'connected' then
      raise exception 'La session est connectée. Le numéro ne change pas depuis cet écran.';
    end if;
    update public.whatsapp_accounts
    set phone = v_phone, status = 'disconnected', connected_at = null
    where id = v_account.id;
    update public.whatsapp_sessions
    set status = 'disconnected', qr_text = null, qr_expires_at = null
    where account_id = v_account.id;
    return v_account.id;
  end if;
  v_session := 'nx' || replace(gen_random_uuid()::text, '-', '');
  insert into public.whatsapp_accounts (business_id, owner_user_id, phone, session_id, status, scope, license_tier)
  values (null, auth.uid(), v_phone, v_session, 'disconnected', 'central', 'central')
  returning * into v_account;
  insert into public.whatsapp_sessions (account_id, business_id, session_id, status)
  values (v_account.id, null, v_session, 'disconnected');
  insert into public.operator_activity_logs (actor_id, action, detail)
  values (auth.uid(), 'central_phone_saved', 'Numéro central enregistré, session non connectée');
  return v_account.id;
end;
$$;

alter table public.whatsapp_sessions alter column business_id drop not null;

create or replace function public.request_central_restart()
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_account public.whatsapp_accounts%rowtype;
begin
  perform public.assert_admin();
  select * into v_account from public.whatsapp_accounts where scope = 'central';
  if not found then
    return jsonb_build_object('restarted', false, 'connected', false, 'message', 'Aucun numéro central configuré.');
  end if;
  insert into public.whatsapp_events (business_id, session_id, event_name, payload)
  select v_account.business_id, v_account.session_id, 'restart_requested', jsonb_build_object('by', auth.uid());
  insert into public.operator_activity_logs (actor_id, action, detail)
  values (auth.uid(), 'restart_requested', 'Demande enregistrée. La session OpenWA n''a pas été redémarrée.');
  return jsonb_build_object(
    'restarted', false,
    'connected', false,
    'message', 'Demande enregistrée. La session OpenWA n''est pas connectée.'
  );
end;
$$;

create or replace function public.admin_platform_overview()
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_businesses integer;
  v_active integer;
  v_customers integer;
  v_conversations integer;
  v_today integer;
  v_ai integer;
  v_human integer;
  v_reservations integer;
  v_orders integer;
  v_empty integer;
  v_tokens integer;
  v_days jsonb;
begin
  perform public.assert_admin();
  select count(*) into v_businesses from public.businesses;
  select count(*) into v_active from public.businesses where active and status = 'approved';
  select count(*) into v_customers from public.customers;
  select count(*) into v_conversations from public.conversations;
  select count(*) into v_today from public.conversations where created_at >= date_trunc('day', now());
  select count(*) into v_ai from public.conversations where mode = 'ai';
  select count(*) into v_human from public.conversations where mode = 'human';
  select
    (select count(*) from public.table_reservations)
    + (select count(*) from public.hotel_stays)
    + (select count(*) from public.listing_stays)
    + (select count(*) from public.appointments)
  into v_reservations;
  select count(*) into v_orders from public.food_orders;
  select count(*) into v_empty
  from public.conversations c
  join public.conversation_contexts x on x.conversation_id = c.id
  where x.state ->> 'no_match' = 'true';
  select coalesce(sum(input_tokens + output_tokens), 0) into v_tokens from public.ai_usage_logs;
  select coalesce(jsonb_agg(jsonb_build_object('day', day::date, 'count', total) order by day), '[]'::jsonb)
  into v_days
  from (
    select d.day, count(c.id) as total
    from generate_series(date_trunc('day', now()) - interval '13 days', date_trunc('day', now()), interval '1 day') as d(day)
    left join public.conversations c on date_trunc('day', c.created_at) = d.day
    group by d.day
  ) days;
  return jsonb_build_object(
    'businesses', v_businesses,
    'active_businesses', v_active,
    'customers', v_customers,
    'conversations', v_conversations,
    'conversations_today', v_today,
    'ai_conversations', v_ai,
    'human_conversations', v_human,
    'reservations', v_reservations,
    'orders', v_orders,
    'unmatched', v_empty,
    'tokens', v_tokens,
    'conversion', case when v_conversations = 0 then null else round(v_reservations::numeric / v_conversations, 4) end,
    'days', v_days
  );
end;
$$;

create or replace function public.admin_inbox(p_filter text, p_query text, p_limit integer, p_offset integer)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_query text;
  v_limit integer;
  v_offset integer;
begin
  perform public.assert_admin();
  v_query := replace(replace(btrim(coalesce(p_query, '')), '%', ''), '_', '');
  v_limit := least(greatest(coalesce(p_limit, 20), 1), 50);
  v_offset := greatest(coalesce(p_offset, 0), 0);
  return coalesce((
    select jsonb_agg(row_to_json(hit))
    from (
      select
        c.id,
        c.customer_name,
        c.customer_phone,
        c.last_body,
        c.updated_at,
        c.status,
        c.mode,
        c.needs_human,
        c.category,
        c.unread_count,
        c.source,
        c.business_id,
        b.name as business_name,
        cu.blocked
      from public.conversations c
      left join public.businesses b on b.id = c.business_id
      left join public.customers cu on cu.id = c.customer_id
      where (
        coalesce(p_filter, 'all') = 'all'
        or (p_filter = 'unread' and c.unread_count > 0)
        or (p_filter = 'open' and c.status = 'open')
        or (p_filter = 'pending' and c.status = 'pending')
        or (p_filter = 'closed' and c.status = 'closed')
        or (p_filter = 'transferred' and c.status = 'transferred')
        or (p_filter = 'ai' and c.mode = 'ai')
        or (p_filter = 'human' and c.mode = 'human')
        or (p_filter = 'needs_human' and c.needs_human)
      )
      and (
        v_query = ''
        or c.customer_name ilike '%' || v_query || '%'
        or c.customer_phone ilike '%' || v_query || '%'
        or c.last_body ilike '%' || v_query || '%'
        or coalesce(b.name, '') ilike '%' || v_query || '%'
      )
      order by c.updated_at desc
      limit v_limit offset v_offset
    ) hit
  ), '[]'::jsonb);
end;
$$;

create or replace function public.admin_conversation(p_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_row public.conversations%rowtype;
begin
  perform public.assert_admin();
  select * into v_row from public.conversations where id = p_id;
  if not found then
    raise exception 'Conversation introuvable';
  end if;
  update public.conversations set unread_count = 0 where id = p_id;
  return jsonb_build_object(
    'conversation', jsonb_build_object(
      'id', v_row.id,
      'customer_name', v_row.customer_name,
      'customer_phone', v_row.customer_phone,
      'status', v_row.status,
      'mode', v_row.mode,
      'needs_human', v_row.needs_human,
      'category', v_row.category,
      'source', v_row.source,
      'business_id', v_row.business_id,
      'customer_id', v_row.customer_id,
      'assigned_user_id', v_row.assigned_user_id
    ),
    'business_name', (select name from public.businesses where id = v_row.business_id),
    'messages', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', m.id,
        'direction', m.direction,
        'body', m.body,
        'kind', m.kind,
        'created_at', m.created_at,
        'transport_state', m.transport_state,
        'media_kind', m.media_kind,
        'transcript', m.transcript
      ) order by m.created_at)
      from public.whatsapp_messages m
      where m.conversation_id = p_id
    ), '[]'::jsonb),
    'notes', coalesce((
      select jsonb_agg(jsonb_build_object('id', n.id, 'body', n.body, 'created_at', n.created_at) order by n.created_at)
      from public.conversation_notes n
      where n.conversation_id = p_id
    ), '[]'::jsonb),
    'activity', coalesce((
      select jsonb_agg(jsonb_build_object('id', a.id, 'action', a.action, 'detail', a.detail, 'created_at', a.created_at) order by a.created_at desc)
      from public.operator_activity_logs a
      where a.conversation_id = p_id
    ), '[]'::jsonb),
    'reservations', coalesce((
      select jsonb_agg(jsonb_build_object('id', r.id, 'name', r.customer_name, 'on', r.reserved_on, 'status', r.status))
      from public.table_reservations r
      where v_row.business_id is not null
        and r.business_id = v_row.business_id
        and r.customer_name = v_row.customer_name
        and v_row.customer_name <> ''
    ), '[]'::jsonb)
  );
end;
$$;

create or replace function public.sandbox_customer_message(p_phone text, p_body text, p_conversation_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_phone text;
  v_body text;
  v_customer public.customers%rowtype;
  v_conversation uuid;
  v_count integer;
  v_reply text;
  v_names text;
begin
  perform public.assert_admin();
  v_phone := regexp_replace(coalesce(p_phone, ''), '[^0-9]', '', 'g');
  v_body := btrim(coalesce(p_body, ''));
  if v_phone !~ '^[0-9]{8,15}$' then
    raise exception 'Numéro invalide';
  end if;
  if v_body = '' then
    raise exception 'Message vide';
  end if;
  insert into public.customers (wa_id, phone, display_name)
  values ('sandbox:' || v_phone, v_phone, 'Client test ' || right(v_phone, 4))
  on conflict (wa_id) do update set phone = excluded.phone
  returning * into v_customer;
  if v_customer.blocked then
    raise exception 'Ce client est bloqué';
  end if;
  if p_conversation_id is not null then
    select id into v_conversation from public.conversations where id = p_conversation_id and source = 'sandbox';
  end if;
  if v_conversation is null then
    select id into v_conversation from public.conversations where source = 'sandbox' and customer_wa_id = v_customer.wa_id;
  end if;
  if v_conversation is null then
    insert into public.conversations (
      business_id, account_id, customer_wa_id, customer_phone, customer_id, customer_name, source, status, mode, last_body
    ) values (
      null, null, v_customer.wa_id, v_phone, v_customer.id, v_customer.display_name, 'sandbox', 'open', 'ai', v_body
    ) returning id into v_conversation;
  end if;
  insert into public.whatsapp_messages (business_id, conversation_id, direction, body, kind)
  values (null, v_conversation, 'in', v_body, 'text');
  select count(*) into v_count from public.search_approved_businesses(v_body, null);
  if v_count = 0 then
    v_reply := 'TEST / SANDBOX. Aucun établissement actif et approuvé ne correspond à cette recherche dans NEXORA. Ce message n''a pas été envoyé sur WhatsApp.';
    insert into public.conversation_contexts (conversation_id, state)
    values (v_conversation, jsonb_build_object('no_match', true))
    on conflict (conversation_id) do update
    set state = excluded.state, updated_at = now();
    insert into public.ai_tool_calls (business_id, conversation_id, tool_name, ok)
    values (null, v_conversation, 'search_approved_businesses', true);
  else
    select string_agg(name, ', ' order by name) into v_names
    from (select name from public.search_approved_businesses(v_body, null) limit 5) found;
    v_reply := 'TEST / SANDBOX. Établissements enregistrés : ' || v_names || '. Ce message n''a pas été envoyé sur WhatsApp.';
    insert into public.conversation_contexts (conversation_id, state)
    values (v_conversation, jsonb_build_object('no_match', false))
    on conflict (conversation_id) do update
    set state = excluded.state, updated_at = now();
    insert into public.ai_tool_calls (business_id, conversation_id, tool_name, ok)
    values (null, v_conversation, 'search_approved_businesses', true);
  end if;
  insert into public.whatsapp_messages (business_id, conversation_id, direction, body, kind)
  values (null, v_conversation, 'out', v_reply, 'text');
  update public.conversations
  set last_body = v_reply,
      updated_at = now(),
      unread_count = unread_count + 1,
      customer_name = v_customer.display_name,
      customer_phone = v_phone,
      customer_id = v_customer.id
  where id = v_conversation;
  return jsonb_build_object(
    'conversation_id', v_conversation,
    'reply', v_reply,
    'source', 'sandbox',
    'delivered', false
  );
end;
$$;

create or replace function public.admin_set_handling(p_id uuid, p_mode text, p_needs_human boolean, p_status text)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  perform public.assert_admin();
  if p_mode not in ('ai', 'human') or p_status not in ('open', 'pending', 'closed', 'transferred') then
    raise exception 'Statut invalide';
  end if;
  update public.conversations
  set mode = p_mode, needs_human = p_needs_human, status = p_status
  where id = p_id;
  if not found then
    raise exception 'Conversation introuvable';
  end if;
  insert into public.operator_activity_logs (actor_id, conversation_id, action, detail)
  values (auth.uid(), p_id, 'handling', p_mode || ' / ' || p_status);
end;
$$;

create or replace function public.admin_add_note(p_id uuid, p_body text)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  perform public.assert_admin();
  if not exists (select 1 from public.conversations where id = p_id) then
    raise exception 'Conversation introuvable';
  end if;
  insert into public.conversation_notes (conversation_id, author_id, body)
  values (p_id, auth.uid(), btrim(p_body));
  insert into public.operator_activity_logs (actor_id, conversation_id, action, detail)
  values (auth.uid(), p_id, 'note', 'Note interne');
end;
$$;

create or replace function public.admin_assign_conversation(p_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  perform public.assert_admin();
  update public.conversations
  set assigned_user_id = auth.uid(), mode = 'human', status = 'transferred', needs_human = true
  where id = p_id;
  if not found then
    raise exception 'Conversation introuvable';
  end if;
  insert into public.conversation_assignments (conversation_id, operator_id, assigned_by)
  values (p_id, auth.uid(), auth.uid());
  insert into public.operator_activity_logs (actor_id, conversation_id, action, detail)
  values (auth.uid(), p_id, 'assign', 'Conversation prise par l''opérateur');
end;
$$;

create or replace function public.admin_block_customer(p_customer_id uuid, p_blocked boolean, p_reason text)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  perform public.assert_admin();
  update public.customers
  set blocked = p_blocked, blocked_reason = left(coalesce(p_reason, ''), 300)
  where id = p_customer_id;
  if not found then
    raise exception 'Client introuvable';
  end if;
  insert into public.operator_activity_logs (actor_id, action, detail)
  values (auth.uid(), case when p_blocked then 'block' else 'unblock' end, p_customer_id::text);
end;
$$;

create or replace function public.admin_list_customers()
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  perform public.assert_admin();
  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'id', c.id,
      'display_name', c.display_name,
      'phone', c.phone,
      'blocked', c.blocked,
      'blocked_reason', c.blocked_reason,
      'conversations', (select count(*) from public.conversations x where x.customer_id = c.id)
    ) order by c.created_at desc)
    from public.customers c
  ), '[]'::jsonb);
end;
$$;

create or replace function public.admin_ai_settings()
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_row public.ai_settings%rowtype;
begin
  perform public.assert_admin();
  select * into v_row from public.ai_settings where id = 1;
  return jsonb_build_object(
    'enabled', v_row.enabled,
    'instructions', v_row.instructions,
    'tone', v_row.tone,
    'languages', v_row.languages,
    'rules', v_row.rules,
    'model', v_row.model,
    'daily_token_limit', v_row.daily_token_limit,
    'configured', v_row.model <> '' and v_row.instructions <> '',
    'tools', coalesce((
      select jsonb_agg(jsonb_build_object('id', t.id, 'tool_name', t.tool_name, 'ok', t.ok, 'created_at', t.created_at) order by t.created_at desc)
      from (select * from public.ai_tool_calls order by created_at desc limit 20) t
    ), '[]'::jsonb),
    'usage', coalesce((select sum(input_tokens + output_tokens) from public.ai_usage_logs), 0)
  );
end;
$$;

create or replace function public.admin_save_ai_settings(
  p_enabled boolean,
  p_instructions text,
  p_tone text,
  p_languages text,
  p_rules text,
  p_model text,
  p_daily_token_limit integer
)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  perform public.assert_admin();
  if p_daily_token_limit is not null and p_daily_token_limit < 0 then
    raise exception 'Limite invalide';
  end if;
  update public.ai_settings
  set enabled = p_enabled,
      instructions = left(coalesce(p_instructions, ''), 8000),
      tone = left(coalesce(p_tone, ''), 200),
      languages = left(coalesce(p_languages, ''), 80),
      rules = left(coalesce(p_rules, ''), 4000),
      model = left(btrim(coalesce(p_model, '')), 80),
      daily_token_limit = p_daily_token_limit,
      updated_at = now()
  where id = 1;
  insert into public.operator_activity_logs (actor_id, action, detail)
  values (auth.uid(), 'ai_settings', case when p_enabled then 'Assistant activé dans les réglages' else 'Assistant désactivé dans les réglages' end);
end;
$$;

create or replace function public.admin_quick_replies()
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  perform public.assert_admin();
  return coalesce((
    select jsonb_agg(jsonb_build_object('id', id, 'title', title, 'body', body) order by title)
    from public.quick_replies
  ), '[]'::jsonb);
end;
$$;

create or replace function public.admin_save_quick_reply(p_title text, p_body text)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  perform public.assert_admin();
  insert into public.quick_replies (title, body) values (btrim(p_title), btrim(p_body));
end;
$$;

alter table public.customers enable row level security;
alter table public.conversation_notes enable row level security;
alter table public.conversation_assignments enable row level security;
alter table public.operator_activity_logs enable row level security;
alter table public.ai_settings enable row level security;
alter table public.quick_replies enable row level security;

revoke all on public.customers from public, anon, authenticated;
revoke all on public.conversation_notes from public, anon, authenticated;
revoke all on public.conversation_assignments from public, anon, authenticated;
revoke all on public.operator_activity_logs from public, anon, authenticated;
revoke all on public.ai_settings from public, anon, authenticated;
revoke all on public.quick_replies from public, anon, authenticated;

grant all on public.customers to service_role;
grant all on public.conversation_notes to service_role;
grant all on public.conversation_assignments to service_role;
grant all on public.operator_activity_logs to service_role;
grant all on public.ai_settings to service_role;
grant all on public.quick_replies to service_role;

do $$
declare
  fn regprocedure;
  names text[] := array[
    'assert_admin',
    'central_whatsapp_status',
    'save_central_phone',
    'request_central_restart',
    'admin_platform_overview',
    'admin_inbox',
    'admin_conversation',
    'sandbox_customer_message',
    'admin_set_handling',
    'admin_add_note',
    'admin_assign_conversation',
    'admin_block_customer',
    'admin_list_customers',
    'admin_ai_settings',
    'admin_save_ai_settings',
    'admin_quick_replies',
    'admin_save_quick_reply'
  ];
begin
  for fn in
    select p.oid::regprocedure
    from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.proname = any (names)
  loop
    execute format('revoke all on function %s from public, anon, authenticated', fn);
    execute format('grant execute on function %s to authenticated, service_role', fn);
  end loop;
end $$;
