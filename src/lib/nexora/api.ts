import { getSupabase } from "@/lib/supabase/client";
import type { Category } from "@/lib/nexora/types";

export type BusinessSummary = {
  id: string;
  name: string;
  category: Category;
  tagline: string;
  hoursText: string;
  timezone: string;
  status: string;
  active: boolean;
  role: string;
  phone: string;
  address: string;
  commune: string;
  city: string;
  country: string;
};

export type PublicEstablishment = {
  id: string;
  name: string;
  category: string;
  tagline: string;
  commune: string;
  city: string;
  country: string;
};

type Relation<T> = T | T[] | null;

function one<T>(value: Relation<T>): T | null {
  if (Array.isArray(value)) return value[0] ?? null;
  return value;
}

function client() {
  const supabase = getSupabase();
  if (!supabase) throw new Error("Supabase n'est pas configuré");
  return supabase;
}

function unwrap<T>(result: { data: T; error: { message: string } | null }) {
  if (result.error) throw new Error(result.error.message);
  return result.data;
}

function textField(record: Record<string, unknown>, key: string) {
  const value = record[key];
  return value == null ? "" : String(value);
}

async function currentUser() {
  const { data, error } = await client().auth.getUser();
  if (error) throw new Error(error.message);
  return data.user;
}

export async function fetchMyBusinesses(): Promise<BusinessSummary[]> {
  const supabase = client();
  const user = await currentUser();
  if (!user) return [];
  const rows = unwrap(
    await supabase
      .from("business_members")
      .select(
        "role, businesses(id, name, category, tagline, hours_text, timezone, status, active, business_locations(address, commune, city, country), business_contacts(phone))",
      )
      .eq("user_id", user.id),
  );
  return (rows ?? []).flatMap((row) => {
    const business = one(row.businesses as Relation<Record<string, unknown>>);
    if (!business) return [];
    const location = one(business["business_locations"] as Relation<Record<string, string>>);
    const contact = one(business["business_contacts"] as Relation<Record<string, string>>);
    return [
      {
        id: textField(business, "id"),
        name: textField(business, "name"),
        category: textField(business, "category") as Category,
        tagline: textField(business, "tagline"),
        hoursText: textField(business, "hours_text"),
        timezone: textField(business, "timezone") || "Africa/Kinshasa",
        status: textField(business, "status"),
        active: Boolean(business["active"]),
        role: String(row.role),
        phone: contact?.["phone"] ?? "",
        address: location?.["address"] ?? "",
        commune: location?.["commune"] ?? "",
        city: location?.["city"] ?? "",
        country: location?.["country"] ?? "",
      },
    ];
  });
}

export type ProfileInput = {
  name: string;
  tagline: string;
  hours: string;
  phone: string;
  address: string;
  commune: string;
  city: string;
  country: string;
  timezone: string;
  category?: Category;
};

export async function createBusiness(input: ProfileInput & { category: Category }) {
  const data = unwrap(
    await client().rpc("create_business", {
      p_name: input.name,
      p_category: input.category,
      p_tagline: input.tagline,
      p_hours: input.hours,
      p_phone: input.phone,
      p_address: input.address,
      p_commune: input.commune,
      p_city: input.city,
      p_country: input.country,
      p_timezone: input.timezone,
    }),
  );
  return String(data);
}

export async function updateBusinessProfile(businessId: string, input: ProfileInput) {
  unwrap(
    await client().rpc("update_business_profile", {
      p_business_id: businessId,
      p_name: input.name,
      p_tagline: input.tagline,
      p_hours: input.hours,
      p_phone: input.phone,
      p_address: input.address,
      p_commune: input.commune,
      p_city: input.city,
      p_country: input.country,
      p_timezone: input.timezone,
    }),
  );
}

export async function fetchPublicPlace(id: string) {
  const supabase = client();
  const row = unwrap(
    await supabase
      .from("businesses")
      .select("id, name, category, tagline, business_locations(address, commune, city, country)")
      .eq("id", id)
      .eq("active", true)
      .eq("status", "approved")
      .maybeSingle(),
  ) as { id: string; name: string; category: string; tagline: string; business_locations: Relation<{ address: string; commune: string; city: string; country: string }> } | null;
  if (!row) return null;
  const location = one(row.business_locations);
  const [menu, rooms, listings, services] = await Promise.all([
    fetchRpc<{ id: string; name: string; category: string; price_cents: number }[] | null>("get_public_menu", { p_business_id: id }),
    fetchRpc<{ id: string; name: string; nightly_cents: number; amenities: string }[] | null>("get_public_room_types", { p_business_id: id }),
    fetchRpc<{ id: string; name: string; nightly_cents: number; weekly_cents: number; capacity: number }[] | null>("get_public_listings", { p_business_id: id }),
    fetchRpc<{ id: string; name: string; duration_minutes: number; price_cents: number }[] | null>("get_public_services", { p_business_id: id }),
  ]);
  return {
    id: row.id,
    name: row.name,
    category: row.category,
    tagline: row.tagline,
    address: location?.address ?? "",
    commune: location?.commune ?? "",
    city: location?.city ?? "",
    country: location?.country ?? "",
    menu: menu ?? [],
    rooms: rooms ?? [],
    listings: listings ?? [],
    services: services ?? [],
  };
}

export async function searchApproved(query: string, category: string) {
  const data = unwrap(
    await client().rpc("search_approved_businesses", {
      p_query: query,
      p_category: category,
    }),
  );
  return (data ?? []) as PublicEstablishment[];
}

async function rows<T>(query: PromiseLike<{ data: T[] | null; error: { message: string } | null }>) {
  return unwrap(await query) ?? [];
}

export async function fetchRestaurant(businessId: string) {
  const supabase = client();
  const [tables, menu, reservations, orders] = await Promise.all([
    rows(supabase.from("restaurant_tables").select("id, name, capacity, zone, state").eq("business_id", businessId).order("name")),
    rows(supabase.from("menu_items").select("id, name, category, price_cents, available").eq("business_id", businessId).order("name")),
    rows(
      supabase
        .from("table_reservations")
        .select("id, customer_name, reserved_on, reserved_at, guests, status, restaurant_tables(name)")
        .eq("business_id", businessId)
        .order("reserved_on", { ascending: false }),
    ),
    rows(supabase.from("food_orders").select("id, ref, customer_name, mode, total_cents, status").eq("business_id", businessId).order("created_at", { ascending: false })),
  ]);
  return { tables, menu, reservations, orders };
}

export async function fetchHotel(businessId: string) {
  const supabase = client();
  const [rooms, stays, notes] = await Promise.all([
    rows(supabase.from("room_types").select("id, name, nightly_cents, inventory, amenities, published").eq("business_id", businessId).order("name")),
    rows(
      supabase
        .from("hotel_stays")
        .select("id, customer_name, arrival, departure, status, room_types(name)")
        .eq("business_id", businessId)
        .order("arrival", { ascending: false }),
    ),
    rows(supabase.from("business_notes").select("id, kind, title, body").eq("business_id", businessId).eq("kind", "cancellation").order("created_at")),
  ]);
  return { rooms, stays, notes };
}

export async function fetchApartments(businessId: string) {
  const supabase = client();
  const [listings, stays, notes] = await Promise.all([
    rows(
      supabase
        .from("listings")
        .select("id, name, bedrooms, capacity, nightly_cents, weekly_cents, deposit_cents, published")
        .eq("business_id", businessId)
        .order("name"),
    ),
    rows(
      supabase
        .from("listing_stays")
        .select("id, customer_name, arrival, departure, status, listings(name)")
        .eq("business_id", businessId)
        .order("arrival", { ascending: false }),
    ),
    rows(supabase.from("business_notes").select("id, kind, title, body").eq("business_id", businessId).eq("kind", "house_rule").order("created_at")),
  ]);
  return { listings, stays, notes };
}

export async function fetchBeauty(businessId: string) {
  const supabase = client();
  const [services, staff, appointments] = await Promise.all([
    rows(supabase.from("beauty_services").select("id, name, category, duration_minutes, price_cents, active").eq("business_id", businessId).order("name")),
    rows(supabase.from("staff_members").select("id, name, specialty, hours_text, active").eq("business_id", businessId).order("name")),
    rows(
      supabase
        .from("appointments")
        .select("id, customer_name, starts_at, ends_at, status, beauty_services(name), staff_members(name)")
        .eq("business_id", businessId)
        .order("starts_at", { ascending: false }),
    ),
  ]);
  return { services, staff, appointments };
}

export async function insertRow(table: string, values: Record<string, unknown>) {
  unwrap(await client().from(table).insert(values));
}

export async function updateRow(table: string, id: string, values: Record<string, unknown>) {
  unwrap(await client().from(table).update(values).eq("id", id));
}

export async function removeRow(table: string, id: string) {
  unwrap(await client().from(table).delete().eq("id", id));
}

export async function callRpc(name: string, args: Record<string, unknown>) {
  unwrap(await client().rpc(name, args));
}

export async function fetchRpc<T>(name: string, args: Record<string, unknown>): Promise<T> {
  return unwrap(await client().rpc(name, args)) as T;
}

export type WhatsappOverview = {
  account: {
    id: string;
    phone: string;
    session_id: string;
    status: string;
    license_tier: string;
    ai_enabled: boolean;
    human_mode: boolean;
    auto_reply: string;
    suspended: boolean;
    connected_at: string | null;
  } | null;
  session: { status: string; last_error: string | null; connected_at: string | null } | null;
  qr: string | null;
  inbound: number;
  outbound: number;
};

export async function fetchWhatsappOverview(businessId: string) {
  return fetchRpc<WhatsappOverview>("whatsapp_account_overview", { p_business_id: businessId });
}

export type WhatsappAdminAccount = {
  account_id: string;
  business_id: string | null;
  business_name: string;
  phone: string;
  session_id: string;
  status: string;
  license_tier: string;
  suspended: boolean;
  ai_enabled: boolean;
  connected_at: string | null;
  last_error: string | null;
};

export async function fetchAdminWhatsapp() {
  const rows = await fetchRpc<WhatsappAdminAccount[] | null>("admin_list_whatsapp_accounts", {});
  return rows ?? [];
}

export type PlatformOverview = {
  businesses: number;
  active_businesses: number;
  customers: number;
  conversations: number;
  conversations_today: number;
  ai_conversations: number;
  human_conversations: number;
  reservations: number;
  orders: number;
  unmatched: number;
  tokens: number;
  conversion: number | null;
  days: { day: string; count: number }[];
};

export async function fetchPlatformOverview() {
  return fetchRpc<PlatformOverview>("admin_platform_overview", {});
}

export type CentralWhatsappStatus = {
  configured: boolean;
  connected: boolean;
  label: string;
  phone: string | null;
  status: string;
  session_status: string | null;
  connected_at: string | null;
  last_error: string | null;
  inbound: number;
  outbound: number;
  ai_enabled: boolean;
  qr: string | null;
  session_id: string | null;
};

export async function fetchCentralWhatsapp() {
  return fetchRpc<CentralWhatsappStatus>("central_whatsapp_status", {});
}

export type InboxItem = {
  id: string;
  customer_name: string;
  customer_phone: string;
  last_body: string;
  updated_at: string;
  status: string;
  mode: string;
  needs_human: boolean;
  category: string;
  unread_count: number;
  source: string;
  business_id: string | null;
  business_name: string | null;
  blocked: boolean | null;
};

export async function fetchInbox(filter: string, query: string, offset = 0) {
  const rows = await fetchRpc<InboxItem[] | null>("admin_inbox", {
    p_filter: filter,
    p_query: query,
    p_limit: 30,
    p_offset: offset,
  });
  return rows ?? [];
}

export async function fetchAccess() {
  const data = unwrap(await client().rpc("current_access")) as
    | Array<{ is_admin: boolean; claim_open: boolean }>
    | { is_admin: boolean; claim_open: boolean }
    | null;
  const row = Array.isArray(data) ? data[0] : data;
  return { isAdmin: Boolean(row?.is_admin), claimOpen: Boolean(row?.claim_open) };
}

export async function fetchAdminBusinesses() {
  const businesses = unwrap(await client().rpc("admin_list_businesses")) as AdminBusiness[] | null;
  return businesses ?? [];
}

export type AdminBusiness = {
  id: string;
  name: string;
  category: string;
  status: string;
  active: boolean;
  created_at: string;
  phone: string | null;
  city: string | null;
  owner_email: string | null;
};
