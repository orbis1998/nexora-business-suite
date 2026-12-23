-- Web App submit: PostgREST looked for submit_booking_form_token(p_token, p_payload)
-- while only the 3-arg (p_token, p_customer_name, p_payload) existed.
-- Also normalize Web App field aliases (action/kind, item_id, phone, notes, offer ids)
-- and ensure a restaurant table exists for table bookings.

create or replace function public.nexora_ensure_restaurant_table(
  p_business_id uuid,
  p_guests integer
)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_table uuid;
  v_need integer := greatest(coalesce(p_guests, 2), 2);
begin
  select id into v_table
  from public.restaurant_tables
  where business_id = p_business_id
    and state <> 'out_of_service'
    and capacity >= v_need
  order by capacity
  limit 1;
  if v_table is not null then
    return v_table;
  end if;

  insert into public.restaurant_tables (business_id, name, capacity, state)
  values (p_business_id, 'Table libre', greatest(v_need, 8), 'available')
  on conflict (business_id, name) do update
    set capacity = greatest(public.restaurant_tables.capacity, excluded.capacity),
        state = 'available'
  returning id into v_table;

  if v_table is null then
    select id into v_table
    from public.restaurant_tables
    where business_id = p_business_id and name = 'Table libre'
    limit 1;
  end if;
  return v_table;
end;
$$;

revoke all on function public.nexora_ensure_restaurant_table(uuid, integer) from public, anon, authenticated;
grant execute on function public.nexora_ensure_restaurant_table(uuid, integer) to service_role;

-- Compatible 2-arg entry used by the Web App (and schema-cache friendly).
create or replace function public.submit_booking_form_token(
  p_token text,
  p_payload jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_name text;
  v_payload jsonb := coalesce(p_payload, '{}'::jsonb);
  v_items jsonb := '[]'::jsonb;
  v_action text := lower(btrim(coalesce(v_payload ->> 'action', '')));
  v_kind text := lower(btrim(coalesce(v_payload ->> 'kind', '')));
  v_row public.booking_form_tokens%rowtype;
  v_guests integer;
begin
  v_name := coalesce(
    nullif(btrim(v_payload ->> 'customer_name'), ''),
    nullif(btrim(v_payload ->> 'name'), ''),
    ''
  );

  if v_kind = '' then
    v_kind := case
      when v_action in ('order', 'food', 'commande') then 'order'
      when v_action in ('space', 'hotel_space', 'salle') then 'hotel_space'
      else 'reservation'
    end;
  end if;

  v_payload := v_payload || jsonb_build_object(
    'kind', v_kind,
    'offer_id', coalesce(
      nullif(btrim(v_payload ->> 'offer_id'), ''),
      nullif(btrim(v_payload ->> 'room_type_id'), ''),
      nullif(btrim(v_payload ->> 'listing_id'), ''),
      nullif(btrim(v_payload ->> 'service_id'), ''),
      nullif(btrim(v_payload ->> 'space_id'), '')
    ),
    'contact', coalesce(
      nullif(btrim(v_payload ->> 'contact'), ''),
      nullif(btrim(v_payload ->> 'phone'), '')
    ),
    'special_requests', coalesce(
      nullif(btrim(v_payload ->> 'special_requests'), ''),
      nullif(btrim(v_payload ->> 'notes'), '')
    )
  );

  if jsonb_typeof(v_payload -> 'items') = 'array' then
    select coalesce(jsonb_agg(
      jsonb_build_object(
        'menu_item_id', coalesce(nullif(e ->> 'menu_item_id', ''), nullif(e ->> 'item_id', '')),
        'quantity', coalesce(nullif(e ->> 'quantity', '')::integer, 1),
        'selected_options', coalesce(e -> 'selected_options', '[]'::jsonb)
      )
    ), '[]'::jsonb)
    into v_items
    from jsonb_array_elements(v_payload -> 'items') as e;
    v_payload := jsonb_set(v_payload, '{items}', coalesce(v_items, '[]'::jsonb));
  end if;

  select * into v_row from public.booking_form_tokens where token = btrim(p_token);
  if found and v_row.category = 'restaurant' and v_kind is distinct from 'order' then
    v_guests := greatest(coalesce(nullif(v_payload ->> 'guests', '')::integer, 2), 1);
    perform public.nexora_ensure_restaurant_table(v_row.business_id, v_guests);
  end if;

  return public.submit_booking_form_token(p_token, v_name, v_payload);
end;
$$;

grant execute on function public.submit_booking_form_token(text, jsonb) to anon, authenticated, service_role;
grant execute on function public.submit_booking_form_token(text, text, jsonb) to anon, authenticated, service_role;

-- Harden 3-arg path: accept item_id / phone / notes / offer aliases + auto table pick.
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
  v_id uuid;
  v_ref text;
  v_ref_type text;
  v_business text;
  v_on date;
  v_at time;
  v_end date;
  v_guests integer;
  v_offer uuid;
  v_staff uuid;
  v_table uuid;
  v_notes text;
  v_tz text;
  v_duration integer;
  v_start timestamptz;
  v_finish timestamptz;
  v_inventory integer;
  v_taken integer;
  v_phone text;
  v_mode text;
  v_item jsonb;
  v_menu_row record;
  v_qty integer;
  v_total integer := 0;
  v_payload jsonb := coalesce(p_payload, '{}'::jsonb);
  v_custom jsonb;
  v_selected_opts jsonb;
  v_offer_opts jsonb := '[]'::jsonb;
  v_opt_calc jsonb;
  v_opt_cents integer := 0;
  v_norm_opts jsonb := '[]'::jsonb;
  v_kind text;
  v_action text;
  v_nights integer := 1;
  v_unit_cents integer := 0;
  v_schema jsonb;
  v_pay_policy text := 'pay_at_establishment';
  v_pay_amount integer := 0;
  v_payment_intent_id uuid;
  v_name text := btrim(coalesce(p_customer_name, ''));
begin
  if v_name = '' then
    v_name := coalesce(nullif(btrim(v_payload ->> 'customer_name'), ''), nullif(btrim(v_payload ->> 'name'), ''), '');
  end if;

  v_action := lower(btrim(coalesce(v_payload ->> 'action', '')));
  v_kind := lower(btrim(coalesce(v_payload ->> 'kind', '')));
  if v_kind = '' then
    v_kind := case
      when v_action in ('order', 'food', 'commande') then 'order'
      when v_action in ('space', 'hotel_space', 'salle') then 'hotel_space'
      else 'reservation'
    end;
  end if;

  v_payload := v_payload || jsonb_build_object(
    'kind', v_kind,
    'offer_id', coalesce(
      nullif(btrim(v_payload ->> 'offer_id'), ''),
      nullif(btrim(v_payload ->> 'room_type_id'), ''),
      nullif(btrim(v_payload ->> 'listing_id'), ''),
      nullif(btrim(v_payload ->> 'service_id'), ''),
      nullif(btrim(v_payload ->> 'space_id'), '')
    ),
    'contact', coalesce(nullif(btrim(v_payload ->> 'contact'), ''), nullif(btrim(v_payload ->> 'phone'), '')),
    'special_requests', coalesce(nullif(btrim(v_payload ->> 'special_requests'), ''), nullif(btrim(v_payload ->> 'notes'), ''))
  );

  v_custom := coalesce(v_payload -> 'custom_answers', '{}'::jsonb);
  v_selected_opts := coalesce(v_payload -> 'selected_options', '[]'::jsonb);

  select * into v_row from public.booking_form_tokens where token = btrim(p_token) for update;
  if not found then raise exception 'Lien invalide'; end if;
  if v_row.used_at is not null then raise exception 'Lien déjà utilisé'; end if;
  if v_row.expires_at < now() then raise exception 'Lien expiré'; end if;
  if char_length(v_name) < 2 then raise exception 'Nom du client requis'; end if;
  select name, timezone into v_business, v_tz from public.businesses where id = v_row.business_id;
  v_notes := left(coalesce(btrim(v_payload ->> 'special_requests'), ''), 1000);
  v_phone := left(coalesce(nullif(btrim(v_payload ->> 'contact'), ''), v_row.customer_phone, ''), 32);

  if v_row.category = 'restaurant' and v_kind = 'order' then
    v_ref_type := 'order';
    v_mode := coalesce(nullif(btrim(v_payload ->> 'mode'), ''), 'pickup');
    if v_mode not in ('dine_in', 'pickup', 'delivery') then raise exception 'Mode de commande invalide'; end if;
    if jsonb_typeof(v_payload -> 'items') is distinct from 'array' or jsonb_array_length(v_payload -> 'items') = 0 then
      raise exception 'Sélectionnez au moins un plat du menu';
    end if;
    v_ref := 'CMD-' || nextval('public.food_order_ref_seq')::text;
    insert into public.food_orders (
      business_id, ref, customer_name, mode, total_cents, status, custom_answers, selected_options
    ) values (
      v_row.business_id, v_ref, v_name, v_mode::public.order_mode, 0, 'received', v_custom, '[]'::jsonb
    ) returning id into v_id;

    for v_item in select * from jsonb_array_elements(v_payload -> 'items') loop
      begin
        v_offer := coalesce(nullif(v_item ->> 'menu_item_id', ''), nullif(v_item ->> 'item_id', ''))::uuid;
      exception when others then
        raise exception 'Plat invalide dans la commande';
      end;
      v_qty := coalesce((v_item ->> 'quantity')::integer, 0);
      if v_qty < 1 or v_qty > 50 then raise exception 'Quantité invalide'; end if;
      select id, name, price_cents, offer_options into v_menu_row
      from public.menu_items
      where id = v_offer and business_id = v_row.business_id and available;
      if not found then raise exception 'Un plat sélectionné n''est plus disponible'; end if;
      v_opt_calc := public.nexora_compute_options_cents(
        v_menu_row.offer_options,
        coalesce(v_item -> 'selected_options', v_selected_opts, '[]'::jsonb),
        1,
        1
      );
      v_opt_cents := coalesce((v_opt_calc ->> 'total_cents')::integer, 0);
      insert into public.food_order_items (
        order_id, menu_item_id, name_snapshot, unit_price_cents, quantity
      ) values (
        v_id, v_menu_row.id, v_menu_row.name, v_menu_row.price_cents + v_opt_cents, v_qty
      );
      v_total := v_total + ((v_menu_row.price_cents + v_opt_cents) * v_qty);
      v_norm_opts := v_norm_opts || coalesce(v_opt_calc -> 'items', '[]'::jsonb);
    end loop;
    update public.food_orders
      set total_cents = v_total,
          computed_total_cents = v_total,
          selected_options = v_norm_opts
    where id = v_id;

  elsif v_row.category = 'restaurant' then
    v_ref_type := 'table';
    begin
      v_on := (v_payload ->> 'date')::date;
      v_at := (v_payload ->> 'time')::time;
    exception when others then raise exception 'Date ou heure invalide'; end;
    v_guests := coalesce((v_payload ->> 'guests')::integer, 0);
    if v_guests < 1 or v_guests > 40 then raise exception 'Nombre de personnes invalide'; end if;
    v_table := public.nexora_ensure_restaurant_table(v_row.business_id, v_guests);
    if v_table is null then raise exception 'Aucune table adaptée'; end if;
    if exists (
      select 1 from public.table_reservations
      where table_id = v_table and reserved_on = v_on and reserved_at = v_at and status in ('pending', 'confirmed')
    ) then raise exception 'Ce créneau est déjà réservé'; end if;
    insert into public.table_reservations (
      business_id, table_id, customer_name, reserved_on, reserved_at, guests, status,
      customer_wa_id, customer_phone, notes, source, occasion, special_requests,
      seating_preference, table_preference, custom_answers, selected_options, computed_total_cents
    ) values (
      v_row.business_id, v_table, v_name, v_on, v_at, v_guests, 'pending',
      v_row.customer_wa_id, v_phone,
      left(coalesce(btrim(v_payload ->> 'occasion'), '') || case when v_notes <> '' then ' · ' || v_notes else '' end, 1000),
      'whatsapp', left(coalesce(btrim(v_payload ->> 'occasion'), ''), 200), v_notes,
      left(coalesce(btrim(v_payload ->> 'seating_preference'), ''), 120),
      left(coalesce(btrim(v_payload ->> 'table_preference'), ''), 120),
      v_custom, '[]'::jsonb, 0
    ) returning id into v_id;
    v_ref := public.nexora_booking_reference(v_id);
    update public.table_reservations set reference = v_ref where id = v_id;

  elsif v_row.category = 'hotel' and v_kind = 'hotel_space' then
    v_ref_type := 'hotel_space';
    begin
      v_on := (v_payload ->> 'date')::date;
      v_at := nullif(btrim(coalesce(v_payload ->> 'time', '')), '')::time;
      v_offer := (v_payload ->> 'offer_id')::uuid;
    exception when others then raise exception 'Date ou espace invalide'; end;
    v_guests := greatest(coalesce((v_payload ->> 'guests')::integer, 10), 1);
    select price_cents, offer_options into v_unit_cents, v_offer_opts from public.hotel_spaces
    where id = v_offer and business_id = v_row.business_id and published;
    if not found then raise exception 'Aucun espace publié ne correspond'; end if;
    v_opt_calc := public.nexora_compute_options_cents(v_offer_opts, v_selected_opts, 1, v_guests);
    v_opt_cents := coalesce((v_opt_calc ->> 'total_cents')::integer, 0);
    v_norm_opts := coalesce(v_opt_calc -> 'items', '[]'::jsonb);
    v_total := coalesce(v_unit_cents, 0) + v_opt_cents;
    insert into public.space_bookings (
      business_id, space_id, customer_name, customer_phone, customer_wa_id,
      event_date, start_time, guests, notes, custom_answers, selected_options, computed_total_cents, status, source
    ) values (
      v_row.business_id, v_offer, v_name, v_phone, v_row.customer_wa_id,
      v_on, v_at, v_guests, v_notes, v_custom, v_norm_opts, v_total, 'pending', 'whatsapp'
    ) returning id into v_id;
    v_ref := public.nexora_booking_reference(v_id);
    update public.space_bookings set reference = v_ref where id = v_id;

  elsif v_row.category = 'hotel' then
    v_ref_type := 'hotel';
    begin
      v_on := (v_payload ->> 'arrival')::date;
      v_end := (v_payload ->> 'departure')::date;
      v_offer := (v_payload ->> 'offer_id')::uuid;
    exception when others then raise exception 'Dates ou chambre invalides'; end;
    if v_on is null or v_end is null or v_end <= v_on then
      raise exception 'La date de départ doit suivre la date d''arrivée';
    end if;
    v_guests := greatest(coalesce((v_payload ->> 'guests')::integer, 2), 1);
    select inventory, nightly_cents, offer_options into v_inventory, v_unit_cents, v_offer_opts
    from public.room_types
    where id = v_offer and business_id = v_row.business_id and published;
    if not found then raise exception 'Aucune chambre publiée ne correspond'; end if;
    select count(*) into v_taken from public.hotel_stays
    where room_type_id = v_offer and status in ('pending', 'confirmed', 'checked_in')
      and arrival < v_end and v_on < departure;
    if v_taken >= v_inventory then raise exception 'Aucune disponibilité enregistrée pour ces dates'; end if;
    v_nights := greatest((v_end - v_on), 1);
    v_opt_calc := public.nexora_compute_options_cents(v_offer_opts, v_selected_opts, v_nights, v_guests);
    v_opt_cents := coalesce((v_opt_calc ->> 'total_cents')::integer, 0);
    v_norm_opts := coalesce(v_opt_calc -> 'items', '[]'::jsonb);
    v_total := (coalesce(v_unit_cents, 0) * v_nights) + v_opt_cents;
    insert into public.hotel_stays (
      business_id, room_type_id, customer_name, arrival, departure, guests, status,
      customer_wa_id, customer_phone, notes, source, custom_answers, selected_options, computed_total_cents
    ) values (
      v_row.business_id, v_offer, v_name, v_on, v_end, v_guests, 'pending',
      v_row.customer_wa_id, v_phone, v_notes, 'whatsapp', v_custom, v_norm_opts, v_total
    ) returning id into v_id;
    v_ref := public.nexora_booking_reference(v_id);
    update public.hotel_stays set reference = v_ref where id = v_id;

  elsif v_row.category = 'apartment' then
    v_ref_type := 'apartment';
    begin
      v_on := (v_payload ->> 'arrival')::date;
      v_end := (v_payload ->> 'departure')::date;
      v_offer := (v_payload ->> 'offer_id')::uuid;
    exception when others then raise exception 'Dates ou logement invalides'; end;
    if v_on is null or v_end is null or v_end <= v_on then
      raise exception 'La date de départ doit suivre la date d''arrivée';
    end if;
    v_guests := greatest(coalesce((v_payload ->> 'guests')::integer, 2), 1);
    select nightly_cents, offer_options into v_unit_cents, v_offer_opts from public.listings
    where id = v_offer and business_id = v_row.business_id and published;
    if not found then raise exception 'Aucun logement publié ne correspond'; end if;
    if exists (
      select 1 from public.listing_stays
      where listing_id = v_offer and status in ('pending', 'confirmed')
        and arrival < v_end and v_on < departure
    ) then raise exception 'Aucune disponibilité enregistrée pour ces dates'; end if;
    v_nights := greatest((v_end - v_on), 1);
    v_opt_calc := public.nexora_compute_options_cents(v_offer_opts, v_selected_opts, v_nights, v_guests);
    v_opt_cents := coalesce((v_opt_calc ->> 'total_cents')::integer, 0);
    v_norm_opts := coalesce(v_opt_calc -> 'items', '[]'::jsonb);
    v_total := (coalesce(v_unit_cents, 0) * v_nights) + v_opt_cents;
    insert into public.listing_stays (
      business_id, listing_id, customer_name, arrival, departure, guests, status,
      customer_wa_id, customer_phone, notes, source, custom_answers, selected_options, computed_total_cents
    ) values (
      v_row.business_id, v_offer, v_name, v_on, v_end, v_guests, 'pending',
      v_row.customer_wa_id, v_phone, v_notes, 'whatsapp', v_custom, v_norm_opts, v_total
    ) returning id into v_id;
    v_ref := public.nexora_booking_reference(v_id);
    update public.listing_stays set reference = v_ref where id = v_id;

  elsif v_row.category = 'beauty' then
    v_ref_type := 'beauty';
    begin
      v_on := (v_payload ->> 'date')::date;
      v_at := (v_payload ->> 'time')::time;
      v_offer := (v_payload ->> 'offer_id')::uuid;
      v_staff := nullif(v_payload ->> 'staff_id', '')::uuid;
    exception when others then raise exception 'Date, heure ou prestation invalide'; end;
    select duration_minutes, price_cents, offer_options into v_duration, v_unit_cents, v_offer_opts
    from public.beauty_services
    where id = v_offer and business_id = v_row.business_id and active;
    if not found then raise exception 'Aucune prestation publiée ne correspond'; end if;
    v_opt_calc := public.nexora_compute_options_cents(v_offer_opts, v_selected_opts, 1, 1);
    v_opt_cents := coalesce((v_opt_calc ->> 'total_cents')::integer, 0);
    v_norm_opts := coalesce(v_opt_calc -> 'items', '[]'::jsonb);
    v_total := coalesce(v_unit_cents, 0) + v_opt_cents;
    v_start := ((v_on + v_at)::timestamp at time zone coalesce(nullif(v_tz, ''), 'Africa/Kinshasa'));
    v_finish := v_start + make_interval(mins => greatest(coalesce(v_duration, 30), 15));
    if v_staff is not null and exists (
      select 1 from public.appointments
      where staff_id = v_staff and status in ('pending', 'confirmed')
        and starts_at < v_finish and ends_at > v_start
    ) then raise exception 'Ce créneau est déjà réservé'; end if;
    insert into public.appointments (
      business_id, service_id, staff_id, customer_name, starts_at, ends_at, status,
      customer_wa_id, customer_phone, notes, source, custom_answers, selected_options, computed_total_cents
    ) values (
      v_row.business_id, v_offer, v_staff, v_name, v_start, v_finish, 'pending',
      v_row.customer_wa_id, v_phone, v_notes, 'whatsapp', v_custom, v_norm_opts, v_total
    ) returning id into v_id;
    v_ref := public.nexora_booking_reference(v_id);
    update public.appointments set reference = v_ref where id = v_id;
  else
    raise exception 'Catégorie non prise en charge';
  end if;

  update public.booking_form_tokens set used_at = now() where id = v_row.id;

  v_schema := public.get_resolved_form_schema(v_row.business_id, v_row.offer_group, v_offer);
  if v_schema is not null then
    v_pay_policy := coalesce(v_schema ->> 'payment_policy', 'pay_at_establishment');
    if v_pay_policy = 'full' then
      v_pay_amount := v_total;
    elsif v_pay_policy = 'fixed_deposit' then
      v_pay_amount := coalesce((v_schema ->> 'deposit_amount_cents')::integer, 0);
    elsif v_pay_policy = 'percent_deposit' then
      v_pay_amount := round(v_total * coalesce((v_schema ->> 'deposit_percent')::numeric, 0) / 100.0)::integer;
    end if;
  end if;

  if v_pay_policy in ('full', 'fixed_deposit', 'percent_deposit') and v_pay_amount > 0 then
    insert into public.booking_payment_intents (
      business_id, reference_type, reference_id, booking_reference, amount_cents, currency,
      policy, customer_phone, status, idempotency_key
    ) values (
      v_row.business_id, v_ref_type, v_id, v_ref, v_pay_amount, 'USD',
      v_pay_policy, v_phone, 'pending', v_ref_type || ':' || v_id::text
    ) returning id into v_payment_intent_id;
  end if;

  if v_row.journey_id is not null then
    update public.conversation_journeys
    set state = case when v_payment_intent_id is not null then 'PAYMENT_PENDING' else 'AWAITING_CONFIRMATION' end,
        updated_at = now()
    where id = v_row.journey_id;
  end if;

  if v_row.customer_wa_id <> '' then
    perform public.enqueue_whatsapp_outbound(
      v_row.customer_wa_id,
      'Votre demande (' || v_ref || ') chez ' || v_business || ' a bien été enregistrée.' ||
      case when v_payment_intent_id is not null then ' Un règlement Mobile Money reste en attente de confirmation.' else ' L''établissement va vous confirmer sur WhatsApp.' end,
      v_row.business_id,
      v_row.conversation_id
    );
  end if;

  return jsonb_build_object(
    'reservation_id', v_id,
    'reference', v_ref,
    'reference_type', v_ref_type,
    'total_cents', v_total,
    'selected_options', v_norm_opts,
    'payment_required', (v_payment_intent_id is not null),
    'payment_intent_id', v_payment_intent_id,
    'payment_amount_cents', v_pay_amount,
    'payment_policy', v_pay_policy
  );
end;
$$;

grant execute on function public.submit_booking_form_token(text, text, jsonb) to anon, authenticated, service_role;

notify pgrst, 'reload schema';
