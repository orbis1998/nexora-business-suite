-- Expose the central session id to the admin so Railway uses the same identifier.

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
      'session_id', null,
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
    'session_id', v_account.session_id,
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
