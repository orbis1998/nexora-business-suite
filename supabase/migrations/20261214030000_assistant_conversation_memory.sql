create or replace function public.central_assistant_context(p_session_id text, p_conversation_id uuid default null, p_chat text default null)
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'enabled', s.enabled and not a.human_mode and not coalesce(c.mode = 'human' or c.needs_human or c.status = 'closed', false)
      and not exists (select 1 from public.customers u where u.blocked and (u.id = c.customer_id or u.wa_id = coalesce(p_chat, c.customer_wa_id))),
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
  ), '[]'::jsonb)
  )
  from public.whatsapp_accounts a
  cross join public.ai_settings s
  left join public.conversations c on c.account_id = a.id and c.source = 'whatsapp'
    and (c.id = p_conversation_id or (p_conversation_id is null and c.customer_wa_id = p_chat))
  where auth.role() = 'service_role' and a.scope = 'central' and a.session_id = p_session_id
    and not a.suspended and s.id = 1 and (p_conversation_id is null or c.id is not null);
$$;

create or replace function public.central_finish_text(p_session_id text, p_conversation_id uuid, p_message_id text, p_body text, p_model text, p_input integer, p_output integer)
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
  if p_conversation_id is not null and coalesce(length(btrim(p_body)), 0) > 0 then
    if nullif(p_message_id, '') is not null then
      insert into public.whatsapp_messages (conversation_id, direction, wa_message_id, body, kind, transport_state)
      values (p_conversation_id, 'out', p_message_id, left(p_body, 4000), 'text', 'accepted')
      on conflict (wa_message_id) where wa_message_id is not null do nothing;
      if not found then return; end if;
    else
      insert into public.whatsapp_messages (conversation_id, direction, body, kind, transport_state)
      values (p_conversation_id, 'out', left(p_body, 4000), 'text', 'unknown');
    end if;
    update public.conversations set last_body = left(p_body, 4000) where id = p_conversation_id;
  end if;
  if nullif(p_model, '') is not null and (p_input > 0 or p_output > 0) then
    insert into public.ai_usage_logs (conversation_id, model, input_tokens, output_tokens)
    values (p_conversation_id, p_model, greatest(p_input, 0), greatest(p_output, 0));
  end if;
end;
$$;