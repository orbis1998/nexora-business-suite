create function public.central_assistant_context(p_session_id text, p_conversation_id uuid default null, p_chat text default null)
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'enabled', s.enabled and not a.human_mode and not coalesce(c.mode = 'human' or c.needs_human or c.status = 'closed', false)
      and not exists (select 1 from public.customers u where u.blocked and (u.id = c.customer_id or u.wa_id = coalesce(p_chat, c.customer_wa_id))),
    'instructions', concat_ws(E'\n', s.instructions, s.tone, s.languages, s.rules),
    'daily_limit', s.daily_token_limit,
    'tokens_used', (select coalesce(sum(input_tokens::bigint + output_tokens), 0)
      from public.ai_usage_logs where created_at >= date_trunc('day', now(), 'UTC')),
    'previous_reply', (select left(m.body, 2000) from public.whatsapp_messages m
      where m.conversation_id = c.id and m.direction = 'out' and m.transport_state is not null
      order by m.created_at desc limit 1)
  )
  from public.whatsapp_accounts a
  cross join public.ai_settings s
  left join public.conversations c on c.account_id = a.id and c.source = 'whatsapp'
    and (c.id = p_conversation_id or (p_conversation_id is null and c.customer_wa_id = p_chat))
  where auth.role() = 'service_role' and a.scope = 'central' and a.session_id = p_session_id
    and not a.suspended and s.id = 1 and (p_conversation_id is null or c.id is not null);
$$;

create function public.central_receive_text(p_session_id text, p_chat text, p_message_id text, p_body text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_account uuid;
  v_customer uuid;
  v_conversation uuid;
  v_message uuid;
begin
  if auth.role() is distinct from 'service_role' then raise exception 'Accès refusé'; end if;
  if p_chat is null or p_chat !~ '^[0-9]{5,32}@(c[.]us|lid|s[.]whatsapp[.]net)$'
    or coalesce(length(p_message_id), 0) not between 1 and 255
    or coalesce(length(btrim(p_body)), 0) not between 1 and 4000 then
    raise exception 'Message invalide';
  end if;
  select id into v_account from public.whatsapp_accounts
  where scope = 'central' and session_id = p_session_id and not suspended;
  if not found then return null; end if;
  if p_chat not like '%@lid' and split_part(p_chat, '@', 1) ~ '^[0-9]{8,15}$' then
    insert into public.customers (wa_id, phone) values (p_chat, split_part(p_chat, '@', 1))
    on conflict (wa_id) do nothing;
    select id into v_customer from public.customers where wa_id = p_chat;
  end if;
  insert into public.conversations as c (account_id, customer_id, customer_wa_id, customer_phone, source)
  values (v_account, v_customer, p_chat, case when p_chat like '%@lid' then '' else split_part(p_chat, '@', 1) end, 'whatsapp')
  on conflict (account_id, customer_wa_id) do update set customer_id = coalesce(c.customer_id, excluded.customer_id)
  returning id into v_conversation;
  insert into public.whatsapp_messages (conversation_id, direction, wa_message_id, body, kind)
  values (v_conversation, 'in', p_message_id, p_body, 'text')
  on conflict (wa_message_id) where wa_message_id is not null do nothing
  returning id into v_message;
  if v_message is null then return null; end if;
  update public.conversations set last_body = p_body, unread_count = unread_count + 1
  where id = v_conversation;
  return v_conversation;
end;
$$;

create function public.central_finish_text(p_session_id text, p_conversation_id uuid, p_message_id text, p_body text, p_model text, p_input integer, p_output integer)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if auth.role() is distinct from 'service_role' or not exists (
    select 1 from public.whatsapp_accounts a
    where a.scope = 'central' and a.session_id = p_session_id and (
      (p_conversation_id is null and p_message_id is null) or exists (
        select 1 from public.conversations c
        where c.account_id = a.id and c.id = p_conversation_id and c.source = 'whatsapp'
      )
    )
  ) then raise exception 'Accès refusé'; end if;
  if p_message_id is not null then
    insert into public.whatsapp_messages (conversation_id, direction, wa_message_id, body, kind, transport_state)
    values (p_conversation_id, 'out', p_message_id, left(p_body, 4000), 'text', 'accepted')
    on conflict (wa_message_id) where wa_message_id is not null do nothing;
    if not found then return; end if;
    update public.conversations set last_body = left(p_body, 4000) where id = p_conversation_id;
  end if;
  if nullif(p_model, '') is not null and (p_input > 0 or p_output > 0) then
    insert into public.ai_usage_logs (conversation_id, model, input_tokens, output_tokens)
    values (p_conversation_id, p_model, greatest(p_input, 0), greatest(p_output, 0));
  end if;
end;
$$;

revoke all on function public.central_assistant_context(text, uuid, text),
  public.central_receive_text(text, text, text, text),
  public.central_finish_text(text, uuid, text, text, text, integer, integer) from public, anon, authenticated;
grant execute on function public.central_assistant_context(text, uuid, text),
  public.central_receive_text(text, text, text, text),
  public.central_finish_text(text, uuid, text, text, text, integer, integer) to service_role;
