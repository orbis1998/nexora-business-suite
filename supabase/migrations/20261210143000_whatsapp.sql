-- WhatsApp, conversations, and the server-only booking channel.
-- License keys are not stored. Existing booking functions stay member-only.

create type public.whatsapp_link_status as enum (
  'requested',
  'starting',
  'qr',
  'connected',
  'disconnected',
  'error',
  'deleted'
);

create table public.whatsapp_accounts (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null unique references public.businesses (id) on delete cascade,
  owner_user_id uuid not null references public.profiles (id),
  phone text not null unique,
  session_id text not null unique,
  status public.whatsapp_link_status not null default 'requested',
  license_tier text not null default 'unlicensed',
  license_secret_ref text,
  connected_at timestamptz,
  ai_enabled boolean not null default false,
  human_mode boolean not null default false,
  auto_reply text not null default '',
  suspended boolean not null default false,
  config jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint whatsapp_accounts_phone check (phone ~ '^[0-9]{8,15}$'),
  constraint whatsapp_accounts_session check (session_id ~ '^nx[a-z0-9]{16,40}$'),
  constraint whatsapp_accounts_license_tier check (char_length(license_tier) between 1 and 32),
  constraint whatsapp_accounts_license_ref check (
    license_secret_ref is null or license_secret_ref ~ '^[A-Z][A-Z0-9_]{2,63}$'
  )
);

create table public.whatsapp_sessions (
  id uuid primary key default gen_random_uuid(),
  account_id uuid not null unique references public.whatsapp_accounts (id) on delete cascade,
  business_id uuid not null references public.businesses (id) on delete cascade,
  session_id text not null,
  status public.whatsapp_link_status not null default 'requested',
  process_ref text,
  qr_text text,
  qr_expires_at timestamptz,
  connected_at timestamptz,
  last_error text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.conversations (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses (id) on delete cascade,
  account_id uuid not null references public.whatsapp_accounts (id) on delete cascade,
  customer_wa_id text not null,
  customer_phone text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (account_id, customer_wa_id)
);

create table public.conversation_contexts (
  conversation_id uuid primary key references public.conversations (id) on delete cascade,
  state jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);

create table public.whatsapp_messages (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses (id) on delete cascade,
  conversation_id uuid references public.conversations (id) on delete set null,
  direction text not null,
  wa_message_id text,
  body text not null default '',
  kind text not null default 'text',
  created_at timestamptz not null default now(),
  constraint whatsapp_messages_direction check (direction in ('in', 'out'))
);

create unique index whatsapp_messages_wa_id
  on public.whatsapp_messages (wa_message_id)
  where wa_message_id is not null;

create table public.whatsapp_events (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses (id) on delete cascade,
  session_id text not null,
  message_id text,
  event_name text not null,
  payload jsonb not null default '{}'::jsonb,
  received_at timestamptz not null default now()
);

create unique index whatsapp_events_message
  on public.whatsapp_events (session_id, event_name, message_id)
  where message_id is not null;

create table public.interactive_messages (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses (id) on delete cascade,
  conversation_id uuid references public.conversations (id) on delete set null,
  wa_message_id text,
  kind text not null,
  reply_ids text[] not null default '{}',
  context jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  constraint interactive_messages_kind check (kind in ('buttons', 'list', 'form', 'carousel', 'booking'))
);

create unique index interactive_messages_wa_id
  on public.interactive_messages (wa_message_id)
  where wa_message_id is not null;

create table public.interactive_responses (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses (id) on delete cascade,
  conversation_id uuid references public.conversations (id) on delete set null,
  message_id text not null unique,
  response_type text not null,
  choice_id text,
  payload jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  constraint interactive_responses_type check (response_type in ('reply', 'list', 'form', 'native'))
);

create table public.ai_usage_logs (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses (id) on delete cascade,
  conversation_id uuid references public.conversations (id) on delete set null,
  model text not null,
  input_tokens integer not null default 0,
  output_tokens integer not null default 0,
  created_at timestamptz not null default now(),
  constraint ai_usage_tokens check (input_tokens >= 0 and output_tokens >= 0)
);

create table public.ai_tool_calls (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses (id) on delete cascade,
  conversation_id uuid references public.conversations (id) on delete set null,
  tool_name text not null,
  ok boolean not null,
  created_at timestamptz not null default now()
);

create table public.notification_jobs (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses (id) on delete cascade,
  kind text not null,
  idempotency_key text not null unique,
  status text not null default 'queued',
  attempts integer not null default 0,
  last_error text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint notification_jobs_status check (status in ('queued', 'processing', 'done', 'dead')),
  constraint notification_jobs_attempts check (attempts >= 0)
);

create table public.channel_operations (
  idempotency_key text primary key,
  business_id uuid not null references public.businesses (id) on delete cascade,
  kind text not null,
  result_id uuid not null,
  created_at timestamptz not null default now()
);

create index conversations_business_idx on public.conversations (business_id, updated_at desc);
create index whatsapp_messages_business_idx on public.whatsapp_messages (business_id, created_at desc);
create index notification_jobs_status_idx on public.notification_jobs (status, created_at);

create trigger whatsapp_accounts_touch before update on public.whatsapp_accounts
for each row execute function public.touch_updated_at();
create trigger whatsapp_sessions_touch before update on public.whatsapp_sessions
for each row execute function public.touch_updated_at();
create trigger conversations_touch before update on public.conversations
for each row execute function public.touch_updated_at();
create trigger notification_jobs_touch before update on public.notification_jobs
for each row execute function public.touch_updated_at();

create function public.reject_whatsapp_secrets()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if new.config ?| array['licenseKey', 'license_key', 'apiKey', 'api_key', 'token', 'password', 'service_role'] then
    raise exception 'La configuration WhatsApp ne peut pas contenir de secret';
  end if;
  return new;
end;
$$;

create trigger whatsapp_accounts_secrets before insert or update on public.whatsapp_accounts
for each row execute function public.reject_whatsapp_secrets();

create function public.request_whatsapp_link(p_business_id uuid, p_phone text)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_phone text;
  v_account public.whatsapp_accounts%rowtype;
  v_session_id text;
  v_session uuid;
begin
  perform public.assert_member(p_business_id);
  v_phone := regexp_replace(coalesce(p_phone, ''), '[^0-9]', '', 'g');
  if v_phone !~ '^[0-9]{8,15}$' then
    raise exception 'Numéro invalide';
  end if;
  if exists (
    select 1 from public.whatsapp_accounts
    where phone = v_phone and business_id <> p_business_id
  ) then
    raise exception 'Ce numéro est déjà relié à un autre établissement';
  end if;
  select * into v_account from public.whatsapp_accounts where business_id = p_business_id;
  if found then
    if v_account.suspended then
      raise exception 'Cette connexion est suspendue';
    end if;
    if v_account.phone <> v_phone then
      raise exception 'Cet établissement a déjà un numéro WhatsApp';
    end if;
    select id into v_session from public.whatsapp_sessions where account_id = v_account.id;
    return v_session;
  end if;
  v_session_id := 'nx' || replace(gen_random_uuid()::text, '-', '');
  insert into public.whatsapp_accounts (business_id, owner_user_id, phone, session_id)
  values (p_business_id, auth.uid(), v_phone, v_session_id)
  returning * into v_account;
  insert into public.whatsapp_sessions (account_id, business_id, session_id)
  values (v_account.id, p_business_id, v_session_id)
  returning id into v_session;
  return v_session;
end;
$$;

create function public.set_whatsapp_preferences(
  p_business_id uuid,
  p_ai_enabled boolean,
  p_human_mode boolean,
  p_auto_reply text
)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  perform public.assert_member(p_business_id);
  update public.whatsapp_accounts
  set ai_enabled = p_ai_enabled,
      human_mode = p_human_mode,
      auto_reply = left(coalesce(p_auto_reply, ''), 500)
  where business_id = p_business_id
    and suspended = false;
  if not found then
    raise exception 'Aucune connexion WhatsApp modifiable';
  end if;
end;
$$;

create function public.whatsapp_account_overview(p_business_id uuid)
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
begin
  perform public.assert_member(p_business_id);
  select * into v_account from public.whatsapp_accounts where business_id = p_business_id;
  if not found then
    return jsonb_build_object('account', null, 'session', null, 'qr', null, 'inbound', 0, 'outbound', 0);
  end if;
  select * into v_session from public.whatsapp_sessions where account_id = v_account.id;
  if v_session.qr_expires_at is not null and v_session.qr_expires_at > now() then
    v_qr := v_session.qr_text;
  end if;
  select
    count(*) filter (where direction = 'in'),
    count(*) filter (where direction = 'out')
  into v_in, v_out
  from public.whatsapp_messages
  where business_id = p_business_id;
  return jsonb_build_object(
    'account', jsonb_build_object(
      'id', v_account.id,
      'phone', v_account.phone,
      'session_id', v_account.session_id,
      'status', v_account.status,
      'license_tier', v_account.license_tier,
      'ai_enabled', v_account.ai_enabled,
      'human_mode', v_account.human_mode,
      'auto_reply', v_account.auto_reply,
      'suspended', v_account.suspended,
      'connected_at', v_account.connected_at
    ),
    'session', case when v_session.id is null then null else jsonb_build_object(
      'status', v_session.status,
      'last_error', v_session.last_error,
      'connected_at', v_session.connected_at
    ) end,
    'qr', v_qr,
    'inbound', v_in,
    'outbound', v_out
  );
end;
$$;

create function public.admin_list_whatsapp_accounts()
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
  if auth.uid() is null or not public.is_platform_admin(auth.uid()) then
    raise exception 'Accès refusé';
  end if;
  return query
  select
    a.id,
    a.business_id,
    b.name,
    a.phone,
    a.session_id,
    a.status::text,
    a.license_tier,
    a.suspended,
    a.ai_enabled,
    a.connected_at,
    s.last_error
  from public.whatsapp_accounts a
  join public.businesses b on b.id = a.business_id
  left join public.whatsapp_sessions s on s.account_id = a.id
  order by a.created_at desc;
end;
$$;

create function public.admin_set_whatsapp_suspension(p_account_id uuid, p_suspended boolean)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if auth.uid() is null or not public.is_platform_admin(auth.uid()) then
    raise exception 'Accès refusé';
  end if;
  update public.whatsapp_accounts
  set suspended = p_suspended
  where id = p_account_id;
  if not found then
    raise exception 'Connexion introuvable';
  end if;
end;
$$;

create function public.assert_service_channel(p_business_id uuid, p_session_id text)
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
    select 1
    from public.whatsapp_accounts a
    join public.businesses b on b.id = a.business_id
    where a.business_id = p_business_id
      and a.session_id = p_session_id
      and a.suspended = false
      and b.active
      and b.status = 'approved'
  ) then
    raise exception 'Canal WhatsApp non autorisé pour cet établissement';
  end if;
end;
$$;

create function public.channel_existing(p_key text, p_business_id uuid, p_kind text)
returns uuid
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_row public.channel_operations%rowtype;
begin
  if coalesce(auth.role(), '') is distinct from 'service_role' then
    raise exception 'Accès refusé';
  end if;
  if char_length(btrim(coalesce(p_key, ''))) < 8 then
    raise exception 'Clé de demande invalide';
  end if;
  select * into v_row from public.channel_operations where idempotency_key = btrim(p_key);
  if not found then
    return null;
  end if;
  if v_row.business_id <> p_business_id or v_row.kind <> p_kind then
    raise exception 'Clé de demande déjà utilisée';
  end if;
  return v_row.result_id;
end;
$$;

create function public.channel_remember(p_key text, p_business_id uuid, p_kind text, p_result uuid)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
begin
  if coalesce(auth.role(), '') is distinct from 'service_role' then
    raise exception 'Accès refusé';
  end if;
  insert into public.channel_operations (idempotency_key, business_id, kind, result_id)
  values (btrim(p_key), p_business_id, p_kind, p_result);
  return p_result;
exception when unique_violation then
  return public.channel_existing(p_key, p_business_id, p_kind);
end;
$$;

create function public.create_table_reservation_channel(
  p_business_id uuid,
  p_session_id text,
  p_idempotency_key text,
  p_table_id uuid,
  p_customer_name text,
  p_reserved_on date,
  p_reserved_at time,
  p_guests integer
)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_existing uuid;
  v_capacity integer;
  v_state public.table_state;
  v_id uuid;
begin
  perform public.assert_service_channel(p_business_id, p_session_id);
  perform pg_advisory_xact_lock(hashtext(btrim(p_idempotency_key)));
  v_existing := public.channel_existing(p_idempotency_key, p_business_id, 'table_reservation');
  if v_existing is not null then
    return v_existing;
  end if;
  if char_length(btrim(p_customer_name)) < 2 then
    raise exception 'Nom du client requis';
  end if;
  if p_guests is null or p_guests < 1 then
    raise exception 'Nombre de couverts invalide';
  end if;
  perform pg_advisory_xact_lock(hashtext(p_table_id::text || p_reserved_on::text || p_reserved_at::text));
  select capacity, state into v_capacity, v_state
  from public.restaurant_tables
  where id = p_table_id and business_id = p_business_id;
  if not found then
    raise exception 'Table introuvable pour cet établissement';
  end if;
  if v_state = 'out_of_service' then
    raise exception 'Cette table est hors service';
  end if;
  if p_guests > v_capacity then
    raise exception 'La table choisie accueille % personne(s) maximum', v_capacity;
  end if;
  if exists (
    select 1 from public.table_reservations
    where table_id = p_table_id
      and reserved_on = p_reserved_on
      and reserved_at = p_reserved_at
      and status in ('pending', 'confirmed')
  ) then
    raise exception 'Ce créneau est déjà réservé';
  end if;
  insert into public.table_reservations (business_id, table_id, customer_name, reserved_on, reserved_at, guests, status)
  values (p_business_id, p_table_id, btrim(p_customer_name), p_reserved_on, p_reserved_at, p_guests, 'pending')
  returning id into v_id;
  return public.channel_remember(p_idempotency_key, p_business_id, 'table_reservation', v_id);
end;
$$;

create function public.create_food_order_channel(
  p_business_id uuid,
  p_session_id text,
  p_idempotency_key text,
  p_customer_name text,
  p_mode text,
  p_items jsonb
)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_existing uuid;
  v_order uuid;
  v_item jsonb;
  v_element record;
  v_menu public.menu_items%rowtype;
  v_qty integer;
  v_total integer := 0;
  v_mode public.order_mode;
  v_ref text;
begin
  perform public.assert_service_channel(p_business_id, p_session_id);
  perform pg_advisory_xact_lock(hashtext(btrim(p_idempotency_key)));
  v_existing := public.channel_existing(p_idempotency_key, p_business_id, 'food_order');
  if v_existing is not null then
    return v_existing;
  end if;
  if char_length(btrim(p_customer_name)) < 2 then
    raise exception 'Nom du client requis';
  end if;
  begin
    v_mode := p_mode::public.order_mode;
  exception when invalid_text_representation then
    raise exception 'Mode de commande invalide';
  end;
  if jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0 then
    raise exception 'La commande doit contenir au moins un plat enregistré';
  end if;
  v_ref := 'CMD-' || lpad(nextval('public.food_order_ref_seq')::text, 4, '0');
  insert into public.food_orders (business_id, ref, customer_name, mode, total_cents, status)
  values (p_business_id, v_ref, btrim(p_customer_name), v_mode, 0, 'received')
  returning id into v_order;
  for v_element in select value as item from jsonb_array_elements(p_items)
  loop
    v_item := v_element.item;
    v_qty := (v_item ->> 'quantity')::integer;
    if v_qty is null or v_qty < 1 then
      raise exception 'Quantité invalide';
    end if;
    select * into v_menu
    from public.menu_items
    where id = (v_item ->> 'menu_item_id')::uuid
      and business_id = p_business_id
      and available;
    if not found then
      raise exception 'Ce plat n''est pas disponible dans le menu enregistré';
    end if;
    insert into public.food_order_items (order_id, menu_item_id, name_snapshot, unit_price_cents, quantity)
    values (v_order, v_menu.id, v_menu.name, v_menu.price_cents, v_qty);
    v_total := v_total + v_menu.price_cents * v_qty;
  end loop;
  update public.food_orders set total_cents = v_total where id = v_order;
  return public.channel_remember(p_idempotency_key, p_business_id, 'food_order', v_order);
end;
$$;

create function public.create_hotel_stay_channel(
  p_business_id uuid,
  p_session_id text,
  p_idempotency_key text,
  p_room_type_id uuid,
  p_customer_name text,
  p_arrival date,
  p_departure date
)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_existing uuid;
  v_inventory integer;
  v_published boolean;
  v_taken integer;
  v_id uuid;
begin
  perform public.assert_service_channel(p_business_id, p_session_id);
  perform pg_advisory_xact_lock(hashtext(btrim(p_idempotency_key)));
  v_existing := public.channel_existing(p_idempotency_key, p_business_id, 'hotel_stay');
  if v_existing is not null then
    return v_existing;
  end if;
  if char_length(btrim(p_customer_name)) < 2 then
    raise exception 'Nom du client requis';
  end if;
  if p_arrival is null or p_departure is null or p_departure <= p_arrival then
    raise exception 'La date de départ doit suivre la date d''arrivée';
  end if;
  perform pg_advisory_xact_lock(hashtext(p_room_type_id::text));
  select inventory, published into v_inventory, v_published
  from public.room_types
  where id = p_room_type_id and business_id = p_business_id;
  if not found or not v_published then
    raise exception 'Aucun type de chambre publié ne correspond';
  end if;
  select count(*) into v_taken
  from public.hotel_stays
  where room_type_id = p_room_type_id
    and status in ('pending', 'confirmed', 'checked_in')
    and arrival < p_departure
    and p_arrival < departure;
  if v_taken >= v_inventory then
    raise exception 'Aucune disponibilité enregistrée pour ces dates';
  end if;
  insert into public.hotel_stays (business_id, room_type_id, customer_name, arrival, departure, status)
  values (p_business_id, p_room_type_id, btrim(p_customer_name), p_arrival, p_departure, 'pending')
  returning id into v_id;
  return public.channel_remember(p_idempotency_key, p_business_id, 'hotel_stay', v_id);
end;
$$;

create function public.create_listing_stay_channel(
  p_business_id uuid,
  p_session_id text,
  p_idempotency_key text,
  p_listing_id uuid,
  p_customer_name text,
  p_arrival date,
  p_departure date
)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_existing uuid;
  v_published boolean;
  v_id uuid;
begin
  perform public.assert_service_channel(p_business_id, p_session_id);
  perform pg_advisory_xact_lock(hashtext(btrim(p_idempotency_key)));
  v_existing := public.channel_existing(p_idempotency_key, p_business_id, 'listing_stay');
  if v_existing is not null then
    return v_existing;
  end if;
  if char_length(btrim(p_customer_name)) < 2 then
    raise exception 'Nom du client requis';
  end if;
  if p_arrival is null or p_departure is null or p_departure <= p_arrival then
    raise exception 'La date de départ doit suivre la date d''arrivée';
  end if;
  perform pg_advisory_xact_lock(hashtext(p_listing_id::text));
  select published into v_published
  from public.listings
  where id = p_listing_id and business_id = p_business_id;
  if not found or not v_published then
    raise exception 'Aucun logement publié ne correspond';
  end if;
  if exists (
    select 1 from public.listing_stays
    where listing_id = p_listing_id
      and status in ('pending', 'confirmed')
      and arrival < p_departure
      and p_arrival < departure
  ) then
    raise exception 'Aucune disponibilité enregistrée pour ces dates';
  end if;
  insert into public.listing_stays (business_id, listing_id, customer_name, arrival, departure, status)
  values (p_business_id, p_listing_id, btrim(p_customer_name), p_arrival, p_departure, 'pending')
  returning id into v_id;
  return public.channel_remember(p_idempotency_key, p_business_id, 'listing_stay', v_id);
end;
$$;

create function public.create_appointment_channel(
  p_business_id uuid,
  p_session_id text,
  p_idempotency_key text,
  p_service_id uuid,
  p_staff_id uuid,
  p_customer_name text,
  p_on date,
  p_at time
)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_existing uuid;
  v_duration integer;
  v_tz text;
  v_start timestamptz;
  v_end timestamptz;
  v_id uuid;
begin
  perform public.assert_service_channel(p_business_id, p_session_id);
  perform pg_advisory_xact_lock(hashtext(btrim(p_idempotency_key)));
  v_existing := public.channel_existing(p_idempotency_key, p_business_id, 'appointment');
  if v_existing is not null then
    return v_existing;
  end if;
  if char_length(btrim(p_customer_name)) < 2 then
    raise exception 'Nom du client requis';
  end if;
  if p_on is null or p_at is null then
    raise exception 'Date et heure requises';
  end if;
  select duration_minutes into v_duration
  from public.beauty_services
  where id = p_service_id and business_id = p_business_id and active;
  if not found then
    raise exception 'Prestation inactive ou introuvable';
  end if;
  if not exists (
    select 1 from public.staff_members
    where id = p_staff_id and business_id = p_business_id and active
  ) then
    raise exception 'Membre de l''équipe indisponible';
  end if;
  select timezone into v_tz from public.businesses where id = p_business_id;
  v_start := (p_on::text || ' ' || p_at::text)::timestamp at time zone v_tz;
  v_end := v_start + make_interval(mins => v_duration);
  perform pg_advisory_xact_lock(hashtext(p_staff_id::text || p_on::text));
  if exists (
    select 1 from public.appointments
    where staff_id = p_staff_id
      and status in ('pending', 'confirmed')
      and starts_at < v_end
      and v_start < ends_at
  ) then
    raise exception 'Ce créneau est déjà réservé';
  end if;
  insert into public.appointments (business_id, service_id, staff_id, customer_name, starts_at, ends_at, status)
  values (p_business_id, p_service_id, p_staff_id, btrim(p_customer_name), v_start, v_end, 'pending')
  returning id into v_id;
  return public.channel_remember(p_idempotency_key, p_business_id, 'appointment', v_id);
end;
$$;

alter table public.whatsapp_accounts enable row level security;
alter table public.whatsapp_sessions enable row level security;
alter table public.conversations enable row level security;
alter table public.conversation_contexts enable row level security;
alter table public.whatsapp_messages enable row level security;
alter table public.whatsapp_events enable row level security;
alter table public.interactive_messages enable row level security;
alter table public.interactive_responses enable row level security;
alter table public.ai_usage_logs enable row level security;
alter table public.ai_tool_calls enable row level security;
alter table public.notification_jobs enable row level security;
alter table public.channel_operations enable row level security;

create policy whatsapp_accounts_read on public.whatsapp_accounts
for select to authenticated
using (public.is_business_member(business_id) or public.is_platform_admin(auth.uid()));

create policy whatsapp_sessions_read on public.whatsapp_sessions
for select to authenticated
using (public.is_business_member(business_id) or public.is_platform_admin(auth.uid()));

create policy conversations_read on public.conversations
for select to authenticated
using (public.is_business_member(business_id) or public.is_platform_admin(auth.uid()));

create policy conversation_contexts_read on public.conversation_contexts
for select to authenticated
using (
  exists (
    select 1 from public.conversations c
    where c.id = conversation_id
      and (public.is_business_member(c.business_id) or public.is_platform_admin(auth.uid()))
  )
);

create policy whatsapp_messages_read on public.whatsapp_messages
for select to authenticated
using (public.is_business_member(business_id) or public.is_platform_admin(auth.uid()));

create policy interactive_messages_read on public.interactive_messages
for select to authenticated
using (public.is_business_member(business_id) or public.is_platform_admin(auth.uid()));

create policy interactive_responses_read on public.interactive_responses
for select to authenticated
using (public.is_business_member(business_id) or public.is_platform_admin(auth.uid()));

create policy ai_usage_read on public.ai_usage_logs
for select to authenticated
using (public.is_business_member(business_id) or public.is_platform_admin(auth.uid()));

create policy ai_tools_read on public.ai_tool_calls
for select to authenticated
using (public.is_business_member(business_id) or public.is_platform_admin(auth.uid()));

create policy notification_jobs_read on public.notification_jobs
for select to authenticated
using (public.is_business_member(business_id) or public.is_platform_admin(auth.uid()));

revoke all on public.whatsapp_accounts from anon, authenticated;
revoke all on public.whatsapp_sessions from anon, authenticated;
revoke all on public.conversations from anon, authenticated;
revoke all on public.conversation_contexts from anon, authenticated;
revoke all on public.whatsapp_messages from anon, authenticated;
revoke all on public.whatsapp_events from anon, authenticated;
revoke all on public.interactive_messages from anon, authenticated;
revoke all on public.interactive_responses from anon, authenticated;
revoke all on public.ai_usage_logs from anon, authenticated;
revoke all on public.ai_tool_calls from anon, authenticated;
revoke all on public.notification_jobs from anon, authenticated;
revoke all on public.channel_operations from anon, authenticated;

grant select (
  id, business_id, owner_user_id, phone, session_id, status, license_tier,
  connected_at, ai_enabled, human_mode, auto_reply, suspended, created_at, updated_at
) on public.whatsapp_accounts to authenticated;

grant select (
  id, account_id, business_id, session_id, status, connected_at, last_error, created_at, updated_at
) on public.whatsapp_sessions to authenticated;

grant select on public.conversations to authenticated;
grant select on public.conversation_contexts to authenticated;
grant select on public.whatsapp_messages to authenticated;
grant select on public.interactive_messages to authenticated;
grant select on public.interactive_responses to authenticated;
grant select on public.ai_usage_logs to authenticated;
grant select on public.ai_tool_calls to authenticated;
grant select on public.notification_jobs to authenticated;

grant all on public.whatsapp_accounts to service_role;
grant all on public.whatsapp_sessions to service_role;
grant all on public.conversations to service_role;
grant all on public.conversation_contexts to service_role;
grant all on public.whatsapp_messages to service_role;
grant all on public.whatsapp_events to service_role;
grant all on public.interactive_messages to service_role;
grant all on public.interactive_responses to service_role;
grant all on public.ai_usage_logs to service_role;
grant all on public.ai_tool_calls to service_role;
grant all on public.notification_jobs to service_role;
grant all on public.channel_operations to service_role;

do $$
declare
  fn regprocedure;
  member_fns text[] := array[
    'request_whatsapp_link',
    'set_whatsapp_preferences',
    'whatsapp_account_overview'
  ];
  admin_fns text[] := array[
    'admin_list_whatsapp_accounts',
    'admin_set_whatsapp_suspension'
  ];
  service_fns text[] := array[
    'assert_service_channel',
    'channel_existing',
    'channel_remember',
    'create_table_reservation_channel',
    'create_food_order_channel',
    'create_hotel_stay_channel',
    'create_listing_stay_channel',
    'create_appointment_channel',
    'reject_whatsapp_secrets'
  ];
begin
  for fn in
    select p.oid::regprocedure
    from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public'
      and p.proname = any (member_fns || admin_fns || service_fns)
  loop
    execute format('revoke all on function %s from public, anon, authenticated', fn);
  end loop;

  for fn in
    select p.oid::regprocedure
    from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.proname = any (member_fns || admin_fns)
  loop
    execute format('grant execute on function %s to authenticated', fn);
  end loop;

  for fn in
    select p.oid::regprocedure
    from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.proname = any (member_fns || admin_fns || service_fns)
  loop
    execute format('grant execute on function %s to service_role', fn);
  end loop;
end $$;
