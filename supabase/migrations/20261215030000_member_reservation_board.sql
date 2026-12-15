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
        r.status::text as status, r.guests::text as detail,
        to_char(r.reserved_on, 'YYYY-MM-DD') || ' ' || to_char(r.reserved_at, 'HH24:MI') as moment,
        r.created_at
      from public.table_reservations r join public.businesses b on b.id = r.business_id
      where r.business_id = p_business_id
      union all
      select 'hotel', r.id, r.customer_name, b.name, r.status::text,
        to_char(r.arrival, 'YYYY-MM-DD') || ' → ' || to_char(r.departure, 'YYYY-MM-DD'),
        to_char(r.arrival, 'YYYY-MM-DD'), r.created_at
      from public.hotel_stays r join public.businesses b on b.id = r.business_id
      where r.business_id = p_business_id
      union all
      select 'apartment', r.id, r.customer_name, b.name, r.status::text,
        to_char(r.arrival, 'YYYY-MM-DD') || ' → ' || to_char(r.departure, 'YYYY-MM-DD'),
        to_char(r.arrival, 'YYYY-MM-DD'), r.created_at
      from public.listing_stays r join public.businesses b on b.id = r.business_id
      where r.business_id = p_business_id
      union all
      select 'beauty', r.id, r.customer_name, b.name, r.status::text,
        coalesce(s.name, 'Rendez-vous'), to_char(r.starts_at, 'YYYY-MM-DD HH24:MI'), r.created_at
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

revoke all on function public.member_list_reservations(uuid, text, integer, integer) from public, anon;
grant execute on function public.member_list_reservations(uuid, text, integer, integer) to authenticated;
