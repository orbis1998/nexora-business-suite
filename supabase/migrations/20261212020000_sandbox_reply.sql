-- Remplace la réponse générée dans le bac à sable par le texte du modèle.
-- La conversation reste source = sandbox et n'est pas marquée transmise.

create or replace function public.sandbox_record_reply(p_conversation_id uuid, p_reply text)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_reply text;
  v_message uuid;
begin
  perform public.assert_admin();
  v_reply := btrim(coalesce(p_reply, ''));
  if v_reply = '' then
    raise exception 'Message vide';
  end if;
  if char_length(v_reply) > 4000 then
    raise exception 'Message trop long';
  end if;
  if not exists (
    select 1 from public.conversations
    where id = p_conversation_id and source = 'sandbox'
  ) then
    raise exception 'Conversation introuvable';
  end if;
  select m.id into v_message
  from public.whatsapp_messages m
  where m.conversation_id = p_conversation_id
    and m.direction = 'out'
  order by m.created_at desc
  limit 1;
  if v_message is null then
    insert into public.whatsapp_messages (business_id, conversation_id, direction, body, kind)
    values (null, p_conversation_id, 'out', v_reply, 'text');
  else
    update public.whatsapp_messages
    set body = v_reply
    where id = v_message;
  end if;
  update public.conversations
  set last_body = v_reply,
      updated_at = now()
  where id = p_conversation_id;
end;
$$;

revoke all on function public.sandbox_record_reply(uuid, text) from public, anon, authenticated;
grant execute on function public.sandbox_record_reply(uuid, text) to authenticated, service_role;
