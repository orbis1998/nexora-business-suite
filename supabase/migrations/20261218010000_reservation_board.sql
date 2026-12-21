-- Structured reservation board: references, preferences, refused/no_show,
-- audit timestamps, richer list RPCs, and improved WhatsApp notify templates.

do $$ begin
  alter type public.booking_status add value 'refused';
exception when duplicate_object then null;
end $$;

do $$ begin
  alter type public.booking_status add value 'no_show';
exception when duplicate_object then null;
end $$;

alter table public.table_reservations
  add column if not exists reference text not null default '',
  add column if not exists seating_preference text not null default '',
  add column if not exists table_preference text not null default '',
  add column if not exists special_requests text not null default '',
  add column if not exists occasion text not null default '',
  add column if not exists internal_notes text not null default '',
  add column if not exists confirmed_at timestamptz,
  add column if not exists confirmed_by uuid,
  add column if not exists refused_at timestamptz,
  add column if not exists viewed_at timestamptz;

update public.table_reservations
set reference = 'NEX-' || upper(left(replace(id::text, '-', ''), 8))
where btrim(reference) = '';

create unique index if not exists table_reservations_reference_uidx
  on public.table_reservations (reference)
  where btrim(reference) <> '';

alter table public.table_reservations drop constraint if exists table_reservations_preference_length;
alter table public.table_reservations
  add constraint table_reservations_preference_length check (
    char_length(seating_preference) <= 120
    and char_length(table_preference) <= 120
    and char_length(special_requests) <= 1000
    and char_length(occasion) <= 200
    and char_length(internal_notes) <= 2000
    and char_length(reference) <= 32
  );

-- Backfill occasion from free-form notes when empty.
update public.table_reservations
set occasion = left(notes, 200)
where btrim(occasion) = '' and btrim(notes) <> '';

alter table public.hotel_stays
  add column if not exists customer_wa_id text not null default '',
  add column if not exists customer_phone text not null default '',
  add column if not exists notes text not null default '',
  add column if not exists source text not null default 'dashboard',
  add column if not exists reference text not null default '';

alter table public.listing_stays
  add column if not exists customer_wa_id text not null default '',
  add column if not exists customer_phone text not null default '',
  add column if not exists notes text not null default '',
  add column if not exists source text not null default 'dashboard',
  add column if not exists reference text not null default '';

alter table public.appointments
  add column if not exists customer_wa_id text not null default '',
  add column if not exists customer_phone text not null default '',
  add column if not exists notes text not null default '',
  add column if not exists source text not null default 'dashboard',
  add column if not exists reference text not null default '';

update public.hotel_stays set reference = 'NEX-' || upper(left(replace(id::text, '-', ''), 8)) where btrim(reference) = '';
update public.listing_stays set reference = 'NEX-' || upper(left(replace(id::text, '-', ''), 8)) where btrim(reference) = '';
update public.appointments set reference = 'NEX-' || upper(left(replace(id::text, '-', ''), 8)) where btrim(reference) = '';

create or replace function public.nexora_booking_reference(p_id uuid)
returns text
language sql
immutable
as $$
  select 'NEX-' || upper(left(replace(p_id::text, '-', ''), 8));
$$;

drop function if exists public.create_table_reservation_channel(uuid, text, text, uuid, text, date, time, integer);
drop function if exists public.create_table_reservation_channel(uuid, text, text, uuid, text, date, time, integer, text, text, text);
drop function if exists public.create_table_reservation_channel(uuid, text, text, uuid, text, date, time, integer, text, text, text, text, text, text);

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
  p_notes text default '',
  p_seating_preference text default '',
  p_table_preference text default '',
  p_special_requests text default ''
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
  v_ref text;
  v_zone text;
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
  select capacity, state, coalesce(zone, '') into v_capacity, v_state, v_zone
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
    customer_wa_id, customer_phone, notes, source,
    seating_preference, table_preference, special_requests, occasion
  )
  values (
    p_business_id, p_table_id, btrim(p_customer_name), p_reserved_on, p_reserved_at, p_guests, 'pending',
    left(coalesce(btrim(p_customer_wa_id), ''), 80),
    left(coalesce(btrim(p_customer_phone), ''), 32),
    left(coalesce(btrim(p_notes), ''), 1000),
    'whatsapp',
    left(coalesce(btrim(p_seating_preference), ''), 120),
    left(coalesce(nullif(btrim(p_table_preference), ''), nullif(v_zone, ''), ''), 120),
    left(coalesce(btrim(p_special_requests), ''), 1000),
    left(coalesce(btrim(p_notes), ''), 200)
  )
  returning id into v_id;
  v_ref := public.nexora_booking_reference(v_id);
  update public.table_reservations set reference = v_ref where id = v_id;
  return public.channel_remember(p_idempotency_key, p_business_id, 'table_reservation', v_id);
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
    (v_row.status = 'pending' and v_status in ('confirmed', 'cancelled', 'refused'))
    or (v_row.status = 'confirmed' and v_status in ('completed', 'cancelled', 'no_show'))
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
  update public.table_reservations
  set status = v_status,
      confirmed_at = case when v_status = 'confirmed' then now() else confirmed_at end,
      confirmed_by = case when v_status = 'confirmed' then auth.uid() else confirmed_by end,
      refused_at = case when v_status = 'refused' then now() else refused_at end,
      viewed_at = coalesce(viewed_at, now())
  where id = p_id;
  v_ref := coalesce(nullif(btrim(v_row.reference), ''), public.nexora_booking_reference(v_row.id));
  if v_status in ('confirmed', 'cancelled', 'refused') and btrim(v_row.customer_wa_id) <> '' then
    select name into v_business from public.businesses where id = v_row.business_id;
    if v_status = 'confirmed' then
      v_body := format(
        E'Bonjour %s ! Votre réservation au restaurant %s est confirmée.\n\nDate : %s.\nHeure : %s.\nNombre de personnes : %s.\nRéférence : %s.\n\nNous serons ravis de vous accueillir !',
        v_row.customer_name,
        coalesce(v_business, 'l’établissement'),
        to_char(v_row.reserved_on, 'DD/MM/YYYY'),
        to_char(v_row.reserved_at, 'HH24:MI'),
        v_row.guests,
        v_ref
      );
    elsif v_status = 'refused' then
      v_body := format(
        E'%s, votre demande de réservation chez %s pour le %s à %s n’a pas pu être acceptée. Référence %s. Vous pouvez proposer un autre créneau sur cette conversation.',
        v_row.customer_name,
        coalesce(v_business, 'l’établissement'),
        to_char(v_row.reserved_on, 'DD/MM/YYYY'),
        to_char(v_row.reserved_at, 'HH24:MI'),
        v_ref
      );
    else
      v_body := format(
        E'%s, votre réservation chez %s du %s à %s a été annulée. Référence %s. Vous pouvez reprendre contact sur cette conversation pour une autre date.',
        v_row.customer_name,
        coalesce(v_business, 'l’établissement'),
        to_char(v_row.reserved_on, 'DD/MM/YYYY'),
        to_char(v_row.reserved_at, 'HH24:MI'),
        v_ref
      );
    end if;
    if btrim(v_row.occasion) <> '' then
      v_body := v_body || E'\nOccasion : ' || left(v_row.occasion, 120);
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

create or replace function public.member_set_reservation_note(p_id uuid, p_kind text, p_note text)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_business uuid;
begin
  if p_kind = 'table' then
    select business_id into v_business from public.table_reservations where id = p_id;
    if not found then raise exception 'Réservation introuvable'; end if;
    perform public.assert_member(v_business);
    update public.table_reservations
    set internal_notes = left(coalesce(btrim(p_note), ''), 2000),
        viewed_at = coalesce(viewed_at, now())
    where id = p_id;
  else
    raise exception 'Type non supporté';
  end if;
end;
$$;

create or replace function public.member_mark_reservation_viewed(p_id uuid, p_kind text)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_business uuid;
begin
  if p_kind = 'table' then
    select business_id into v_business from public.table_reservations where id = p_id;
    if not found then raise exception 'Réservation introuvable'; end if;
    perform public.assert_member(v_business);
    update public.table_reservations set viewed_at = coalesce(viewed_at, now()) where id = p_id;
  end if;
end;
$$;

drop function if exists public.create_hotel_stay_channel(uuid, text, text, uuid, text, date, date);
drop function if exists public.create_hotel_stay_channel(uuid, text, text, uuid, text, date, date, text, text, text);

create function public.create_hotel_stay_channel(
  p_business_id uuid,
  p_session_id text,
  p_idempotency_key text,
  p_room_type_id uuid,
  p_customer_name text,
  p_arrival date,
  p_departure date,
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
  v_inventory integer;
  v_published boolean;
  v_taken integer;
  v_id uuid;
begin
  perform public.assert_service_channel(p_business_id, p_session_id);
  perform pg_advisory_xact_lock(hashtext(btrim(p_idempotency_key)));
  v_existing := public.channel_existing(p_idempotency_key, p_business_id, 'hotel_stay');
  if v_existing is not null then return v_existing; end if;
  if char_length(btrim(p_customer_name)) < 2 then raise exception 'Nom du client requis'; end if;
  if p_arrival is null or p_departure is null or p_departure <= p_arrival then
    raise exception 'La date de départ doit suivre la date d''arrivée';
  end if;
  perform pg_advisory_xact_lock(hashtext(p_room_type_id::text));
  select inventory, published into v_inventory, v_published
  from public.room_types where id = p_room_type_id and business_id = p_business_id;
  if not found or not v_published then raise exception 'Aucun type de chambre publié ne correspond'; end if;
  select count(*) into v_taken from public.hotel_stays
  where room_type_id = p_room_type_id and status in ('pending', 'confirmed', 'checked_in')
    and arrival < p_departure and p_arrival < departure;
  if v_taken >= v_inventory then raise exception 'Aucune disponibilité enregistrée pour ces dates'; end if;
  insert into public.hotel_stays (
    business_id, room_type_id, customer_name, arrival, departure, status,
    customer_wa_id, customer_phone, notes, source
  ) values (
    p_business_id, p_room_type_id, btrim(p_customer_name), p_arrival, p_departure, 'pending',
    left(coalesce(btrim(p_customer_wa_id), ''), 80),
    left(coalesce(btrim(p_customer_phone), ''), 32),
    left(coalesce(btrim(p_notes), ''), 1000),
    'whatsapp'
  ) returning id into v_id;
  update public.hotel_stays set reference = public.nexora_booking_reference(v_id) where id = v_id;
  return public.channel_remember(p_idempotency_key, p_business_id, 'hotel_stay', v_id);
end;
$$;

drop function if exists public.create_listing_stay_channel(uuid, text, text, uuid, text, date, date);
drop function if exists public.create_listing_stay_channel(uuid, text, text, uuid, text, date, date, text, text, text);

create function public.create_listing_stay_channel(
  p_business_id uuid,
  p_session_id text,
  p_idempotency_key text,
  p_listing_id uuid,
  p_customer_name text,
  p_arrival date,
  p_departure date,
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
  v_published boolean;
  v_id uuid;
begin
  perform public.assert_service_channel(p_business_id, p_session_id);
  perform pg_advisory_xact_lock(hashtext(btrim(p_idempotency_key)));
  v_existing := public.channel_existing(p_idempotency_key, p_business_id, 'listing_stay');
  if v_existing is not null then return v_existing; end if;
  if char_length(btrim(p_customer_name)) < 2 then raise exception 'Nom du client requis'; end if;
  if p_arrival is null or p_departure is null or p_departure <= p_arrival then
    raise exception 'La date de départ doit suivre la date d''arrivée';
  end if;
  perform pg_advisory_xact_lock(hashtext(p_listing_id::text));
  select published into v_published from public.listings where id = p_listing_id and business_id = p_business_id;
  if not found or not v_published then raise exception 'Aucun logement publié ne correspond'; end if;
  if exists (
    select 1 from public.listing_stays
    where listing_id = p_listing_id and status in ('pending', 'confirmed')
      and arrival < p_departure and p_arrival < departure
  ) then raise exception 'Aucune disponibilité enregistrée pour ces dates'; end if;
  insert into public.listing_stays (
    business_id, listing_id, customer_name, arrival, departure, status,
    customer_wa_id, customer_phone, notes, source
  ) values (
    p_business_id, p_listing_id, btrim(p_customer_name), p_arrival, p_departure, 'pending',
    left(coalesce(btrim(p_customer_wa_id), ''), 80),
    left(coalesce(btrim(p_customer_phone), ''), 32),
    left(coalesce(btrim(p_notes), ''), 1000),
    'whatsapp'
  ) returning id into v_id;
  update public.listing_stays set reference = public.nexora_booking_reference(v_id) where id = v_id;
  return public.channel_remember(p_idempotency_key, p_business_id, 'listing_stay', v_id);
end;
$$;

drop function if exists public.create_appointment_channel(uuid, text, text, uuid, uuid, text, date, time);
drop function if exists public.create_appointment_channel(uuid, text, text, uuid, uuid, text, date, time, text, text, text);

create function public.create_appointment_channel(
  p_business_id uuid,
  p_session_id text,
  p_idempotency_key text,
  p_service_id uuid,
  p_staff_id uuid,
  p_customer_name text,
  p_on date,
  p_at time,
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
  v_duration integer;
  v_tz text;
  v_start timestamptz;
  v_end timestamptz;
  v_id uuid;
begin
  perform public.assert_service_channel(p_business_id, p_session_id);
  perform pg_advisory_xact_lock(hashtext(btrim(p_idempotency_key)));
  v_existing := public.channel_existing(p_idempotency_key, p_business_id, 'appointment');
  if v_existing is not null then return v_existing; end if;
  if char_length(btrim(p_customer_name)) < 2 then raise exception 'Nom du client requis'; end if;
  if p_on is null or p_at is null then raise exception 'Date et heure requises'; end if;
  select duration_minutes into v_duration
  from public.beauty_services
  where id = p_service_id and business_id = p_business_id and active;
  if not found then raise exception 'Prestation inactive ou introuvable'; end if;
  if not exists (
    select 1 from public.staff_members
    where id = p_staff_id and business_id = p_business_id and active
  ) then
    raise exception 'Membre de l''équipe indisponible';
  end if;
  select timezone into v_tz from public.businesses where id = p_business_id;
  v_start := (p_on::text || ' ' || p_at::text)::timestamp at time zone coalesce(nullif(v_tz, ''), 'Africa/Kinshasa');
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
  insert into public.appointments (
    business_id, service_id, staff_id, customer_name, starts_at, ends_at, status,
    customer_wa_id, customer_phone, notes, source
  ) values (
    p_business_id, p_service_id, p_staff_id, btrim(p_customer_name), v_start, v_end, 'pending',
    left(coalesce(btrim(p_customer_wa_id), ''), 80),
    left(coalesce(btrim(p_customer_phone), ''), 32),
    left(coalesce(btrim(p_notes), ''), 1000),
    'whatsapp'
  ) returning id into v_id;
  update public.appointments set reference = public.nexora_booking_reference(v_id) where id = v_id;
  return public.channel_remember(p_idempotency_key, p_business_id, 'appointment', v_id);
end;
$$;

drop function if exists public.member_list_reservations(uuid, text, integer, integer);

create function public.member_list_reservations(
  p_business_id uuid,
  p_status text,
  p_limit integer,
  p_offset integer,
  p_query text default '',
  p_kind text default '',
  p_from date default null,
  p_to date default null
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
  v_query text := replace(replace(btrim(coalesce(p_query, '')), '%', ''), '_', '');
begin
  perform public.assert_member(p_business_id);
  return coalesce((
    select jsonb_agg(row_to_json(hit) order by hit.created_at desc)
    from (
      select all_rows.*
      from (
        select
          'table'::text as kind,
          r.id,
          coalesce(nullif(btrim(r.reference), ''), public.nexora_booking_reference(r.id)) as reference,
          r.customer_name,
          b.name as business_name,
          b.id as business_id,
          r.status::text as status,
          r.guests::text || ' pers.' as detail,
          to_char(r.reserved_on, 'YYYY-MM-DD') as reserved_on,
          to_char(r.reserved_at, 'HH24:MI') as reserved_at,
          to_char(r.reserved_on, 'YYYY-MM-DD') || ' ' || to_char(r.reserved_at, 'HH24:MI') as moment,
          r.created_at,
          r.customer_phone,
          r.customer_wa_id,
          r.notes,
          r.occasion,
          r.special_requests,
          r.seating_preference,
          r.table_preference,
          r.internal_notes,
          r.viewed_at,
          r.confirmed_at,
          r.source,
          r.guests,
          t.name as table_name,
          t.zone as table_zone
        from public.table_reservations r
        join public.businesses b on b.id = r.business_id
        left join public.restaurant_tables t on t.id = r.table_id
        where r.business_id = p_business_id
        union all
        select 'hotel', r.id,
          coalesce(nullif(btrim(r.reference), ''), public.nexora_booking_reference(r.id)),
          r.customer_name, b.name, b.id, r.status::text,
          to_char(r.arrival, 'YYYY-MM-DD') || ' → ' || to_char(r.departure, 'YYYY-MM-DD'),
          to_char(r.arrival, 'YYYY-MM-DD'), '', to_char(r.arrival, 'YYYY-MM-DD'),
          r.created_at, r.customer_phone, r.customer_wa_id, r.notes, '', '', '', '', '', null, null, r.source, null, '', ''
        from public.hotel_stays r join public.businesses b on b.id = r.business_id
        where r.business_id = p_business_id
        union all
        select 'apartment', r.id,
          coalesce(nullif(btrim(r.reference), ''), public.nexora_booking_reference(r.id)),
          r.customer_name, b.name, b.id, r.status::text,
          to_char(r.arrival, 'YYYY-MM-DD') || ' → ' || to_char(r.departure, 'YYYY-MM-DD'),
          to_char(r.arrival, 'YYYY-MM-DD'), '', to_char(r.arrival, 'YYYY-MM-DD'),
          r.created_at, r.customer_phone, r.customer_wa_id, r.notes, '', '', '', '', '', null, null, r.source, null, '', ''
        from public.listing_stays r join public.businesses b on b.id = r.business_id
        where r.business_id = p_business_id
        union all
        select 'beauty', r.id,
          coalesce(nullif(btrim(r.reference), ''), public.nexora_booking_reference(r.id)),
          r.customer_name, b.name, b.id, r.status::text,
          coalesce(s.name, 'Rendez-vous'),
          to_char(r.starts_at, 'YYYY-MM-DD'), to_char(r.starts_at, 'HH24:MI'),
          to_char(r.starts_at, 'YYYY-MM-DD HH24:MI'),
          r.created_at, r.customer_phone, r.customer_wa_id, r.notes, '', '', '', '', '', null, null, r.source, null, '', ''
        from public.appointments r
        join public.businesses b on b.id = r.business_id
        left join public.beauty_services s on s.id = r.service_id
        where r.business_id = p_business_id
      ) all_rows
      where (coalesce(p_status, '') = '' or all_rows.status = p_status)
        and (coalesce(p_kind, '') = '' or all_rows.kind = p_kind)
        and (p_from is null or all_rows.reserved_on::date >= p_from or all_rows.moment::date >= p_from)
        and (p_to is null or all_rows.reserved_on::date <= p_to or all_rows.moment::date <= p_to)
        and (
          v_query = ''
          or all_rows.customer_name ilike '%' || v_query || '%'
          or all_rows.customer_phone ilike '%' || v_query || '%'
          or all_rows.reference ilike '%' || v_query || '%'
          or all_rows.customer_wa_id ilike '%' || v_query || '%'
        )
      order by all_rows.created_at desc
      limit v_limit offset v_offset
    ) hit
  ), '[]'::jsonb);
end;
$$;

drop function if exists public.admin_list_reservations(text, text, text, integer, integer);

create function public.admin_list_reservations(
  p_query text,
  p_status text,
  p_kind text,
  p_limit integer,
  p_offset integer,
  p_business_id uuid default null,
  p_city text default '',
  p_category text default '',
  p_from date default null,
  p_to date default null
)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_query text := replace(replace(btrim(coalesce(p_query, '')), '%', ''), '_', '');
  v_city text := replace(replace(btrim(coalesce(p_city, '')), '%', ''), '_', '');
  v_limit integer := least(greatest(coalesce(p_limit, 40), 1), 100);
  v_offset integer := greatest(coalesce(p_offset, 0), 0);
begin
  perform public.assert_admin();
  return coalesce((
    select jsonb_agg(row_to_json(hit) order by hit.created_at desc)
    from (
      select * from (
        select
          'table'::text as kind, r.id,
          coalesce(nullif(btrim(r.reference), ''), public.nexora_booking_reference(r.id)) as reference,
          r.customer_name, b.name as business_name, b.id as business_id,
          b.city, b.category::text as category, r.status::text as status,
          r.guests::text || ' pers.' as detail,
          to_char(r.reserved_on, 'YYYY-MM-DD') as reserved_on,
          to_char(r.reserved_at, 'HH24:MI') as reserved_at,
          to_char(r.reserved_on, 'YYYY-MM-DD') || ' ' || to_char(r.reserved_at, 'HH24:MI') as moment,
          r.created_at, r.customer_phone, r.customer_wa_id, r.notes, r.occasion,
          r.special_requests, r.seating_preference, r.table_preference, r.source, r.guests
        from public.table_reservations r
        join public.businesses b on b.id = r.business_id
        union all
        select 'hotel', r.id, coalesce(nullif(btrim(r.reference), ''), public.nexora_booking_reference(r.id)),
          r.customer_name, b.name, b.id, b.city, b.category::text, r.status::text,
          to_char(r.arrival, 'YYYY-MM-DD') || ' → ' || to_char(r.departure, 'YYYY-MM-DD'),
          to_char(r.arrival, 'YYYY-MM-DD'), '', to_char(r.arrival, 'YYYY-MM-DD'),
          r.created_at, r.customer_phone, r.customer_wa_id, r.notes, '', '', '', '', r.source, null
        from public.hotel_stays r join public.businesses b on b.id = r.business_id
        union all
        select 'apartment', r.id, coalesce(nullif(btrim(r.reference), ''), public.nexora_booking_reference(r.id)),
          r.customer_name, b.name, b.id, b.city, b.category::text, r.status::text,
          to_char(r.arrival, 'YYYY-MM-DD') || ' → ' || to_char(r.departure, 'YYYY-MM-DD'),
          to_char(r.arrival, 'YYYY-MM-DD'), '', to_char(r.arrival, 'YYYY-MM-DD'),
          r.created_at, r.customer_phone, r.customer_wa_id, r.notes, '', '', '', '', r.source, null
        from public.listing_stays r join public.businesses b on b.id = r.business_id
        union all
        select 'beauty', r.id, coalesce(nullif(btrim(r.reference), ''), public.nexora_booking_reference(r.id)),
          r.customer_name, b.name, b.id, b.city, b.category::text, r.status::text,
          to_char(r.starts_at, 'YYYY-MM-DD HH24:MI'),
          to_char(r.starts_at, 'YYYY-MM-DD'), to_char(r.starts_at, 'HH24:MI'),
          to_char(r.starts_at, 'YYYY-MM-DD HH24:MI'),
          r.created_at, r.customer_phone, r.customer_wa_id, r.notes, '', '', '', '', r.source, null
        from public.appointments r join public.businesses b on b.id = r.business_id
      ) all_rows
      where (coalesce(p_kind, '') = '' or kind = p_kind)
        and (coalesce(p_status, '') = '' or status = p_status)
        and (p_business_id is null or business_id = p_business_id)
        and (coalesce(p_category, '') = '' or category = p_category)
        and (v_city = '' or city ilike '%' || v_city || '%')
        and (p_from is null or reserved_on::date >= p_from)
        and (p_to is null or reserved_on::date <= p_to)
        and (
          v_query = ''
          or customer_name ilike '%' || v_query || '%'
          or business_name ilike '%' || v_query || '%'
          or customer_phone ilike '%' || v_query || '%'
          or reference ilike '%' || v_query || '%'
        )
      order by created_at desc
      limit v_limit offset v_offset
    ) hit
  ), '[]'::jsonb);
end;
$$;

grant execute on function public.create_table_reservation_channel(uuid, text, text, uuid, text, date, time, integer, text, text, text, text, text, text) to service_role;
grant execute on function public.create_hotel_stay_channel(uuid, text, text, uuid, text, date, date, text, text, text) to service_role;
grant execute on function public.create_listing_stay_channel(uuid, text, text, uuid, text, date, date, text, text, text) to service_role;
grant execute on function public.create_appointment_channel(uuid, text, text, uuid, uuid, text, date, time, text, text, text) to service_role;
grant execute on function public.member_set_reservation_note(uuid, text, text) to authenticated, service_role;
grant execute on function public.member_mark_reservation_viewed(uuid, text) to authenticated, service_role;
grant execute on function public.member_list_reservations(uuid, text, integer, integer, text, text, date, date) to authenticated, service_role;
grant execute on function public.admin_list_reservations(text, text, text, integer, integer, uuid, text, text, date, date) to authenticated, service_role;
