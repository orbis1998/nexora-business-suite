-- Business profile media and safe public reads used by the WhatsApp assistant.

alter table public.ai_settings
  add column if not exists actions_enabled boolean not null default true;

create table public.business_media (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses (id) on delete cascade,
  object_path text not null unique,
  media_type text not null,
  alt_text text not null default '',
  position integer not null default 0,
  is_cover boolean not null default false,
  created_at timestamptz not null default now(),
  constraint business_media_type check (media_type in ('image', 'video')),
  constraint business_media_position check (position >= 0),
  constraint business_media_path check (
    split_part(object_path, '/', 1) = business_id::text
    and char_length(object_path) between 40 and 240
  ),
  constraint business_media_alt_text check (char_length(alt_text) <= 240)
);

create index business_media_business_position_idx
  on public.business_media (business_id, position, created_at);

alter table public.business_media enable row level security;
revoke all on public.business_media from public, anon, authenticated;
grant select on public.business_media to anon, authenticated;
grant insert, update, delete on public.business_media to authenticated;

create policy business_media_public_select on public.business_media
for select to anon, authenticated
using (
  public.is_business_member(business_id)
  or exists (
    select 1 from public.businesses b
    where b.id = business_id and b.active and b.status = 'approved'
  )
);

create policy business_media_member_insert on public.business_media
for insert to authenticated
with check (public.is_business_member(business_id));

create policy business_media_member_update on public.business_media
for update to authenticated
using (public.is_business_member(business_id))
with check (public.is_business_member(business_id));

create policy business_media_member_delete on public.business_media
for delete to authenticated
using (public.is_business_member(business_id));

create policy business_contacts_public_phone on public.business_contacts
for select to anon, authenticated
using (
  exists (
    select 1 from public.businesses b
    where b.id = business_id and b.active and b.status = 'approved'
  )
);

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'business-media', 'business-media', false, 20971520,
  array['image/jpeg', 'image/png', 'image/webp', 'image/avif', 'video/mp4', 'video/webm']::text[]
)
on conflict (id) do update set
  public = false,
  file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

create policy business_media_storage_read on storage.objects
for select to anon, authenticated
using (
  bucket_id = 'business-media'
  and (
    exists (
      select 1 from public.businesses member_business
      where member_business.id::text = (string_to_array(objects.name, '/'))[1]
        and public.is_business_member(member_business.id)
    )
    or exists (
      select 1 from public.businesses published
      where published.id::text = (string_to_array(objects.name, '/'))[1]
        and published.active and published.status = 'approved'
    )
  )
);

create policy business_media_storage_insert on storage.objects
for insert to authenticated
with check (
  bucket_id = 'business-media'
  and exists (
    select 1 from public.businesses owner_business
    where owner_business.id::text = (string_to_array(objects.name, '/'))[1]
      and public.is_business_member(owner_business.id)
  )
);

create policy business_media_storage_update on storage.objects
for update to authenticated
using (
  bucket_id = 'business-media'
  and exists (
    select 1 from public.businesses owner_business
    where owner_business.id::text = (string_to_array(objects.name, '/'))[1]
      and public.is_business_member(owner_business.id)
  )
)
with check (
  bucket_id = 'business-media'
  and exists (
    select 1 from public.businesses owner_business
    where owner_business.id::text = (string_to_array(objects.name, '/'))[1]
      and public.is_business_member(owner_business.id)
  )
);

create policy business_media_storage_delete on storage.objects
for delete to authenticated
using (
  bucket_id = 'business-media'
  and exists (
    select 1 from public.businesses owner_business
    where owner_business.id::text = (string_to_array(objects.name, '/'))[1]
      and public.is_business_member(owner_business.id)
  )
);

create or replace function public.get_public_restaurant_tables(p_business_id uuid)
returns table (id uuid, name text, capacity integer, zone text)
language sql
stable
security definer
set search_path = public
as $$
  select t.id, t.name, t.capacity, t.zone
  from public.restaurant_tables t
  join public.businesses b on b.id = t.business_id
  where t.business_id = p_business_id
    and t.state <> 'out_of_service'
    and b.active and b.status = 'approved'
  order by t.capacity, t.name;
$$;

create or replace function public.get_public_staff(p_business_id uuid)
returns table (id uuid, name text, specialty text, hours_text text)
language sql
stable
security definer
set search_path = public
as $$
  select s.id, s.name, s.specialty, s.hours_text
  from public.staff_members s
  join public.businesses b on b.id = s.business_id
  where s.business_id = p_business_id and s.active
    and b.active and b.status = 'approved'
  order by s.name;
$$;

create or replace function public.set_business_media_cover(p_business_id uuid, p_media_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  perform public.assert_member(p_business_id);
  if not exists (
    select 1 from public.business_media
    where id = p_media_id and business_id = p_business_id
  ) then
    raise exception 'Média introuvable pour cet établissement';
  end if;
  update public.business_media
  set is_cover = (id = p_media_id)
  where business_id = p_business_id;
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
    'actions_enabled', v_row.actions_enabled,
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

create or replace function public.admin_set_ai_actions_enabled(p_enabled boolean)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  perform public.assert_admin();
  update public.ai_settings set actions_enabled = p_enabled, updated_at = now() where id = 1;
  insert into public.operator_activity_logs (actor_id, action, detail)
  values (auth.uid(), 'ai_actions', case when p_enabled then 'Demandes WhatsApp enregistrables activées' else 'Demandes WhatsApp enregistrables désactivées' end);
end;
$$;

create or replace function public.central_assistant_context(p_session_id text, p_conversation_id uuid default null, p_chat text default null)
returns jsonb language sql stable security definer set search_path = '' as $$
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
    ), '[]'::jsonb)
  )
  from public.whatsapp_accounts a
  cross join public.ai_settings s
  left join public.conversations c on c.account_id = a.id and c.source = 'whatsapp'
    and (c.id = p_conversation_id or (p_conversation_id is null and c.customer_wa_id = p_chat))
  where auth.role() = 'service_role' and a.scope = 'central' and a.session_id = p_session_id
    and not a.suspended and s.id = 1 and (p_conversation_id is null or c.id is not null);
$$;

revoke all on function public.get_public_restaurant_tables(uuid), public.get_public_staff(uuid) from public;
grant execute on function public.get_public_restaurant_tables(uuid), public.get_public_staff(uuid) to anon, authenticated, service_role;
revoke all on function public.set_business_media_cover(uuid, uuid) from public, anon;
grant execute on function public.set_business_media_cover(uuid, uuid) to authenticated;
revoke all on function public.admin_set_ai_actions_enabled(boolean) from public, anon;
grant execute on function public.admin_set_ai_actions_enabled(boolean) to authenticated;
