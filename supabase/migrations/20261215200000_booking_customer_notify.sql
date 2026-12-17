-- Link WhatsApp clients to bookings, show richer details to businesses,
-- notify the customer when the establishment confirms or cancels,
-- and expose booking status to the central assistant.

alter table public.table_reservations
  add column if not exists customer_wa_id text not null default '',
  add column if not exists customer_phone text not null default '',
  add column if not exists notes text not null default '',
  add column if not exists source text not null default 'dashboard';

alter table public.food_orders
  add column if not exists customer_wa_id text not null default '',
  add column if not exists customer_phone text not null default '',
  add column if not exists notes text not null default '',
  add column if not exists source text not null default 'dashboard';

alter table public.table_reservations drop constraint if exists table_reservations_notes_length;
alter table public.table_reservations
  add constraint table_reservations_notes_length check (char_length(notes) <= 1000);

alter table public.food_orders drop constraint if exists food_orders_notes_length;
alter table public.food_orders
  add constraint food_orders_notes_length check (char_length(notes) <= 1000);

create table if not exists public.whatsapp_outbound_jobs (
  id uuid primary key default gen_random_uuid(),
  chat text not null,
  body text not null,
  kind text not null,
  related_id uuid,
  idempotency_key text not null unique,
  status text not null default 'queued',
  attempts integer not null default 0,
  last_error text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint whatsapp_outbound_jobs_status check (status in ('queued', 'processing', 'done', 'dead')),
  constraint whatsapp_outbound_jobs_attempts check (attempts >= 0),
  constraint whatsapp_outbound_jobs_body check (char_length(btrim(body)) between 1 and 4000),
  constraint whatsapp_outbound_jobs_chat check (char_length(btrim(chat)) between 5 and 80)
);

create index if not exists whatsapp_outbound_jobs_status_idx
  on public.whatsapp_outbound_jobs (status, created_at);

alter table public.whatsapp_outbound_jobs enable row level security;
revoke all on public.whatsapp_outbound_jobs from public, anon, authenticated;
grant all on public.whatsapp_outbound_jobs to service_role;

create or replace function public.enqueue_whatsapp_outbound(
  p_chat text,
  p_body text,
  p_kind text,
  p_related_id uuid,
  p_idempotency_key text
)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_id uuid;
begin
  if coalesce(auth.role(), '') is distinct from 'service_role'
     and auth.uid() is null then
    raise exception 'Accès refusé';
  end if;
  if char_length(btrim(coalesce(p_chat, ''))) < 5
     or char_length(btrim(coalesce(p_body, ''))) < 1 then
    return null;
  end if;
  insert into public.whatsapp_outbound_jobs (chat, body, kind, related_id, idempotency_key)
  values (
    btrim(p_chat),
    left(btrim(p_body), 4000),
    left(coalesce(p_kind, 'notice'), 80),
    p_related_id,
    btrim(p_idempotency_key)
  )
  on conflict (idempotency_key) do nothing
  returning id into v_id;
  return v_id;
end;
$$;

create or replace function public.claim_whatsapp_outbound(p_session_id text, p_limit integer default 10)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_limit integer := least(greatest(coalesce(p_limit, 10), 1), 20);
begin
  if coalesce(auth.role(), '') is distinct from 'service_role' then
    raise exception 'Accès refusé';
  end if;
  if not exists (
    select 1 from public.whatsapp_accounts
    where scope = 'central' and session_id = p_session_id and suspended = false
  ) then
    raise exception 'Session centrale invalide';
  end if;
  return coalesce((
    with claimed as (
      update public.whatsapp_outbound_jobs j
      set status = 'processing',
          attempts = j.attempts + 1,
          updated_at = now()
      where j.id in (
        select id from public.whatsapp_outbound_jobs
        where status = 'queued'
        order by created_at
        limit v_limit
        for update skip locked
      )
      returning j.id, j.chat, j.body, j.kind, j.related_id, j.attempts
    )
    select jsonb_agg(jsonb_build_object(
      'id', id,
      'chat', chat,
      'body', body,
      'kind', kind,
      'related_id', related_id,
      'attempts', attempts
    ) order by id)
    from claimed
  ), '[]'::jsonb);
end;
$$;

create or replace function public.finish_whatsapp_outbound(
  p_session_id text,
  p_id uuid,
  p_ok boolean,
  p_error text default null
)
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
    raise exception 'Session centrale invalide';
  end if;
  update public.whatsapp_outbound_jobs
  set status = case
        when p_ok then 'done'
        when attempts >= 5 then 'dead'
        else 'queued'
      end,
      last_error = case when p_ok then null else left(coalesce(p_error, 'send-failed'), 500) end,
      updated_at = now()
  where id = p_id and status = 'processing';
end;
$$;

drop function if exists public.create_table_reservation_channel(uuid, text, text, uuid, text, date, time, integer);
drop function if exists public.create_table_reservation_channel(uuid, text, text, uuid, text, date, time, integer, text, text, text);

create function public.create_table_reservation_channel(
  p_business_id uuid,
  p_session_id text,
  p_idempotency_key text,
  p_table_id uuid,
  p_customer_name text,
  p_reserved_on date,
  p_reserved_at time,
  p_guests integer,
  p_customer_wa_id text default '',
  p_customer_phone text default '',
  p_notes text default ''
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
  insert into public.table_reservations (
    business_id, table_id, customer_name, reserved_on, reserved_at, guests, status,
    customer_wa_id, customer_phone, notes, source
  )
  values (
    p_business_id, p_table_id, btrim(p_customer_name), p_reserved_on, p_reserved_at, p_guests, 'pending',
    left(coalesce(btrim(p_customer_wa_id), ''), 80),
    left(coalesce(btrim(p_customer_phone), ''), 32),
    left(coalesce(btrim(p_notes), ''), 1000),
    'whatsapp'
  )
  returning id into v_id;
  return public.channel_remember(p_idempotency_key, p_business_id, 'table_reservation', v_id);
end;
$$;

drop function if exists public.create_food_order_channel(uuid, text, text, text, text, jsonb);
drop function if exists public.create_food_order_channel(uuid, text, text, text, text, jsonb, text, text, text);

create function public.create_food_order_channel(
  p_business_id uuid,
  p_session_id text,
  p_idempotency_key text,
  p_customer_name text,
  p_mode text,
  p_items jsonb,
  p_customer_wa_id text default '',
  p_customer_phone text default '',
  p_notes text default ''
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
  insert into public.food_orders (
    business_id, ref, customer_name, mode, total_cents, status,
    customer_wa_id, customer_phone, notes, source
  )
  values (
    p_business_id, v_ref, btrim(p_customer_name), v_mode, 0, 'received',
    left(coalesce(btrim(p_customer_wa_id), ''), 80),
    left(coalesce(btrim(p_customer_phone), ''), 32),
    left(coalesce(btrim(p_notes), ''), 1000),
    'whatsapp'
  )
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

create or replace function public.set_table_reservation_status(p_id uuid, p_status text)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_row public.table_reservations%rowtype;
  v_status public.booking_status;
  v_capacity integer;
  v_business text;
  v_ref text;
  v_body text;
begin
  select * into v_row from public.table_reservations where id = p_id;
  if not found then
    raise exception 'Réservation introuvable';
  end if;
  perform public.assert_member(v_row.business_id);
  begin
    v_status := p_status::public.booking_status;
  exception when invalid_text_representation then
    raise exception 'Statut invalide';
  end;
  if v_row.status = v_status then
    return;
  end if;
  if not (
    (v_row.status = 'pending' and v_status in ('confirmed', 'cancelled'))
    or (v_row.status = 'confirmed' and v_status in ('completed', 'cancelled'))
  ) then
    raise exception 'Changement de statut refusé';
  end if;
  if v_status = 'confirmed' then
    perform pg_advisory_xact_lock(hashtext(v_row.table_id::text || v_row.reserved_on::text || v_row.reserved_at::text));
    select capacity into v_capacity from public.restaurant_tables where id = v_row.table_id;
    if v_row.guests > v_capacity then
      raise exception 'La table choisie accueille % personne(s) maximum', v_capacity;
    end if;
    if exists (
      select 1 from public.table_reservations
      where table_id = v_row.table_id
        and id <> v_row.id
        and reserved_on = v_row.reserved_on
        and reserved_at = v_row.reserved_at
        and status in ('pending', 'confirmed')
    ) then
      raise exception 'Ce créneau est déjà réservé';
    end if;
  end if;
  update public.table_reservations set status = v_status where id = p_id;
  if v_status in ('confirmed', 'cancelled') and btrim(v_row.customer_wa_id) <> '' then
    select name into v_business from public.businesses where id = v_row.business_id;
    v_ref := upper(replace(v_row.id::text, '-', ''));
    v_ref := 'NEX-' || left(v_ref, 8);
    if v_status = 'confirmed' then
      v_body := format(
        'Bonne nouvelle %s : votre réservation chez %s est confirmée pour le %s à %s (%s personne(s)). Référence %s. Présentez-vous à l’heure convenue.',
        v_row.customer_name,
        coalesce(v_business, 'l’établissement'),
        to_char(v_row.reserved_on, 'DD/MM/YYYY'),
        to_char(v_row.reserved_at, 'HH24:MI'),
        v_row.guests,
        v_ref
      );
    else
      v_body := format(
        '%s, votre réservation chez %s du %s à %s a été annulée. Référence %s. Vous pouvez reprendre contact sur cette conversation pour une autre date.',
        v_row.customer_name,
        coalesce(v_business, 'l’établissement'),
        to_char(v_row.reserved_on, 'DD/MM/YYYY'),
        to_char(v_row.reserved_at, 'HH24:MI'),
        v_ref
      );
    end if;
    if btrim(v_row.notes) <> '' then
      v_body := v_body || E'\nNote : ' || left(v_row.notes, 200);
    end if;
    perform public.enqueue_whatsapp_outbound(
      v_row.customer_wa_id,
      v_body,
      'reservation_' || v_status::text,
      v_row.id,
      'reservation:' || v_row.id::text || ':' || v_status::text
    );
  end if;
end;
$$;

create or replace function public.set_food_order_status(p_id uuid, p_status text)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_row public.food_orders%rowtype;
  v_status public.order_status;
  v_business text;
  v_body text;
  v_notify boolean := false;
begin
  select * into v_row from public.food_orders where id = p_id;
  if not found then
    raise exception 'Commande introuvable';
  end if;
  perform public.assert_member(v_row.business_id);
  begin
    v_status := p_status::public.order_status;
  exception when invalid_text_representation then
    raise exception 'Statut invalide';
  end;
  if not (
    (v_row.status = 'received' and v_status in ('preparing', 'cancelled'))
    or (v_row.status = 'preparing' and v_status in ('ready', 'cancelled'))
    or (v_row.status = 'ready' and v_status in ('delivered', 'cancelled'))
  ) then
    raise exception 'Changement de statut refusé';
  end if;
  update public.food_orders set status = v_status where id = p_id;
  v_notify := btrim(v_row.customer_wa_id) <> '' and (
    (v_row.status = 'received' and v_status = 'preparing')
    or v_status = 'ready'
    or v_status = 'cancelled'
  );
  if v_notify then
    select name into v_business from public.businesses where id = v_row.business_id;
    if v_status = 'preparing' then
      v_body := format('Votre commande %s chez %s est prise en charge. Total %s USD. Nous vous tiendrons informé.',
        v_row.ref, coalesce(v_business, 'l’établissement'), to_char(v_row.total_cents / 100.0, 'FM999990.00'));
    elsif v_status = 'ready' then
      v_body := format('Votre commande %s chez %s est prête.', v_row.ref, coalesce(v_business, 'l’établissement'));
    else
      v_body := format('Votre commande %s chez %s a été annulée.', v_row.ref, coalesce(v_business, 'l’établissement'));
    end if;
    perform public.enqueue_whatsapp_outbound(
      v_row.customer_wa_id,
      v_body,
      'order_' || v_status::text,
      v_row.id,
      'order:' || v_row.id::text || ':' || v_status::text
    );
  end if;
end;
$$;

create or replace function public.member_list_reservations(
  p_business_id uuid,
  p_status text,
  p_limit integer,
  p_offset integer
)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_limit integer := least(greatest(coalesce(p_limit, 40), 1), 100);
  v_offset integer := greatest(coalesce(p_offset, 0), 0);
begin
  perform public.assert_member(p_business_id);
  return coalesce((
    select jsonb_agg(row_to_json(hit) order by hit.created_at desc)
    from (
      select all_rows.*
      from (
      select 'table'::text as kind, r.id, r.customer_name, b.name as business_name,
        r.status::text as status,
        trim(both ' · ' from concat_ws(' · ',
          r.guests::text || ' pers.',
          nullif(r.customer_phone, ''),
          nullif(r.notes, '')
        )) as detail,
        to_char(r.reserved_on, 'YYYY-MM-DD') || ' ' || to_char(r.reserved_at, 'HH24:MI') as moment,
        r.created_at,
        r.customer_phone,
        r.customer_wa_id,
        r.notes
      from public.table_reservations r join public.businesses b on b.id = r.business_id
      where r.business_id = p_business_id
      union all
      select 'hotel', r.id, r.customer_name, b.name, r.status::text,
        to_char(r.arrival, 'YYYY-MM-DD') || ' → ' || to_char(r.departure, 'YYYY-MM-DD'),
        to_char(r.arrival, 'YYYY-MM-DD'), r.created_at, '', '', ''
      from public.hotel_stays r join public.businesses b on b.id = r.business_id
      where r.business_id = p_business_id
      union all
      select 'apartment', r.id, r.customer_name, b.name, r.status::text,
        to_char(r.arrival, 'YYYY-MM-DD') || ' → ' || to_char(r.departure, 'YYYY-MM-DD'),
        to_char(r.arrival, 'YYYY-MM-DD'), r.created_at, '', '', ''
      from public.listing_stays r join public.businesses b on b.id = r.business_id
      where r.business_id = p_business_id
      union all
      select 'beauty', r.id, r.customer_name, b.name, r.status::text,
        coalesce(s.name, 'Rendez-vous'), to_char(r.starts_at, 'YYYY-MM-DD HH24:MI'), r.created_at, '', '', ''
      from public.appointments r
      join public.businesses b on b.id = r.business_id
      left join public.beauty_services s on s.id = r.service_id
      where r.business_id = p_business_id
      ) all_rows
      where coalesce(p_status, '') = '' or all_rows.status = p_status
      order by all_rows.created_at desc
      limit v_limit offset v_offset
    ) hit
  ), '[]'::jsonb);
end;
$$;

create or replace function public.central_assistant_context(p_session_id text, p_conversation_id uuid default null, p_chat text default null)
returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'enabled', s.enabled and not a.human_mode and not coalesce(c.mode = 'human' or c.needs_human or c.status = 'closed', false)
      and not exists (select 1 from public.customers u where u.blocked and (u.id = c.customer_id or u.wa_id = coalesce(p_chat, c.customer_wa_id))),
    'actions_enabled', s.actions_enabled,
    'instructions', concat_ws(E'\n', s.instructions, s.tone, s.languages, s.rules),
    'daily_limit', s.daily_token_limit,
    'tokens_used', (select coalesce(sum(input_tokens::bigint + output_tokens), 0)
      from public.ai_usage_logs where created_at >= date_trunc('day', now(), 'UTC')),
    'previous_reply', (select left(m.body, 2000) from public.whatsapp_messages m
      where m.conversation_id = c.id and m.direction = 'out'
      order by m.created_at desc limit 1),
    'conversation_snippet', coalesce((
      select jsonb_agg(jsonb_build_object(
        'role', case when m.direction = 'in' then 'client' else 'assistant' end,
        'body', left(m.body, 600)
      ) order by m.created_at)
      from (
        select direction, body, created_at
        from public.whatsapp_messages
        where conversation_id = c.id and coalesce(length(btrim(body)), 0) > 0
        order by created_at desc
        limit 10
      ) m
    ), '[]'::jsonb),
    'customer_bookings', coalesce((
      select jsonb_agg(item order by (item->>'created_at') desc)
      from (
        (
          select jsonb_build_object(
            'kind', 'reservation',
            'status', r.status::text,
            'business', b.name,
            'customer_name', r.customer_name,
            'when', to_char(r.reserved_on, 'YYYY-MM-DD') || ' ' || to_char(r.reserved_at, 'HH24:MI'),
            'guests', r.guests,
            'notes', r.notes,
            'reference', 'NEX-' || upper(left(replace(r.id::text, '-', ''), 8)),
            'created_at', r.created_at
          ) as item
          from public.table_reservations r
          join public.businesses b on b.id = r.business_id
          where r.customer_wa_id = coalesce(c.customer_wa_id, p_chat, '')
            and r.customer_wa_id <> ''
          order by r.created_at desc
          limit 5
        )
        union all
        (
          select jsonb_build_object(
            'kind', 'order',
            'status', o.status::text,
            'business', b.name,
            'customer_name', o.customer_name,
            'ref', o.ref,
            'mode', o.mode::text,
            'total_cents', o.total_cents,
            'notes', o.notes,
            'created_at', o.created_at
          ) as item
          from public.food_orders o
          join public.businesses b on b.id = o.business_id
          where o.customer_wa_id = coalesce(c.customer_wa_id, p_chat, '')
            and o.customer_wa_id <> ''
          order by o.created_at desc
          limit 5
        )
      ) combined
    ), '[]'::jsonb)
  )
  from public.whatsapp_accounts a
  cross join public.ai_settings s
  left join public.conversations c on c.account_id = a.id and c.source = 'whatsapp'
    and (c.id = p_conversation_id or (p_conversation_id is null and c.customer_wa_id = p_chat))
  where auth.role() = 'service_role' and a.scope = 'central' and a.session_id = p_session_id
    and not a.suspended and s.id = 1 and (p_conversation_id is null or c.id is not null);
$$;

revoke all on function public.enqueue_whatsapp_outbound(text, text, text, uuid, text) from public, anon;
revoke all on function public.claim_whatsapp_outbound(text, integer) from public, anon, authenticated;
revoke all on function public.finish_whatsapp_outbound(text, uuid, boolean, text) from public, anon, authenticated;
grant execute on function public.enqueue_whatsapp_outbound(text, text, text, uuid, text) to authenticated, service_role;
grant execute on function public.claim_whatsapp_outbound(text, integer) to service_role;
grant execute on function public.finish_whatsapp_outbound(text, uuid, boolean, text) to service_role;
grant execute on function public.create_table_reservation_channel(uuid, text, text, uuid, text, date, time, integer, text, text, text) to service_role;
grant execute on function public.create_food_order_channel(uuid, text, text, text, text, jsonb, text, text, text) to service_role;
