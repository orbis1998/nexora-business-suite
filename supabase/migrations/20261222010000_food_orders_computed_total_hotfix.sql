-- Hotfix: food_orders.computed_total_cents was omitted from V3 migration.
-- Also re-asserts other V3 columns so partial applies recover safely.

alter table public.food_orders
  add column if not exists selected_options jsonb not null default '[]'::jsonb,
  add column if not exists computed_total_cents integer not null default 0;

alter table public.hotel_stays
  add column if not exists guests integer not null default 2,
  add column if not exists selected_options jsonb not null default '[]'::jsonb,
  add column if not exists computed_total_cents integer not null default 0;

alter table public.space_bookings
  add column if not exists selected_options jsonb not null default '[]'::jsonb,
  add column if not exists computed_total_cents integer not null default 0;

alter table public.listing_stays
  add column if not exists guests integer not null default 2,
  add column if not exists selected_options jsonb not null default '[]'::jsonb,
  add column if not exists computed_total_cents integer not null default 0;

alter table public.appointments
  add column if not exists selected_options jsonb not null default '[]'::jsonb,
  add column if not exists computed_total_cents integer not null default 0;

alter table public.table_reservations
  add column if not exists selected_options jsonb not null default '[]'::jsonb,
  add column if not exists computed_total_cents integer not null default 0;

alter table public.room_types
  add column if not exists gallery_paths jsonb not null default '[]'::jsonb,
  add column if not exists structured_attributes jsonb not null default '{}'::jsonb,
  add column if not exists offer_options jsonb not null default '[]'::jsonb,
  add column if not exists subcategory text not null default 'room';

alter table public.hotel_spaces
  add column if not exists gallery_paths jsonb not null default '[]'::jsonb,
  add column if not exists structured_attributes jsonb not null default '{}'::jsonb,
  add column if not exists offer_options jsonb not null default '[]'::jsonb;

alter table public.listings
  add column if not exists gallery_paths jsonb not null default '[]'::jsonb,
  add column if not exists structured_attributes jsonb not null default '{}'::jsonb,
  add column if not exists offer_options jsonb not null default '[]'::jsonb,
  add column if not exists property_type text not null default 'apartment';

alter table public.menu_items
  add column if not exists gallery_paths jsonb not null default '[]'::jsonb,
  add column if not exists structured_attributes jsonb not null default '{}'::jsonb,
  add column if not exists offer_options jsonb not null default '[]'::jsonb;

alter table public.beauty_services
  add column if not exists gallery_paths jsonb not null default '[]'::jsonb,
  add column if not exists structured_attributes jsonb not null default '{}'::jsonb,
  add column if not exists offer_options jsonb not null default '[]'::jsonb;

-- Keep food_orders.total_cents and computed_total_cents aligned after order submission
create or replace function public.nexora_sync_food_order_computed_total()
returns trigger
language plpgsql
as $$
begin
  if new.total_cents is distinct from old.total_cents
     or tg_op = 'INSERT'
     or new.computed_total_cents is distinct from new.total_cents then
    new.computed_total_cents := coalesce(new.total_cents, 0);
  end if;
  return new;
end;
$$;

drop trigger if exists trg_food_orders_computed_total on public.food_orders;
create trigger trg_food_orders_computed_total
before insert or update of total_cents on public.food_orders
for each row execute function public.nexora_sync_food_order_computed_total();

update public.food_orders
set computed_total_cents = coalesce(total_cents, 0)
where computed_total_cents is distinct from coalesce(total_cents, 0);
