import { getSupabase } from "@/lib/supabase/client";
import type { Category } from "@/lib/nexora/types";

export type BusinessSummary = {
  id: string;
  name: string;
  category: Category;
  tagline: string;
  hoursText: string;
  assistantInstructions: string;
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

export type BusinessMedia = {
  id: string;
  business_id: string;
  object_path: string;
  media_type: "image" | "video";
  alt_text: string;
  position: number;
  is_cover: boolean;
  signed_url: string;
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
        "role, businesses(id, name, category, tagline, hours_text, assistant_instructions, timezone, status, active, business_locations(address, commune, city, country), business_contacts(phone))",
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
        assistantInstructions: textField(business, "assistant_instructions"),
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
  assistantInstructions?: string;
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
      p_assistant_instructions: input.assistantInstructions ?? "",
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
      ...(input.assistantInstructions !== undefined
        ? { p_assistant_instructions: input.assistantInstructions }
        : { p_assistant_instructions: null }),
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
  ) as {
    id: string;
    name: string;
    category: string;
    tagline: string;
    business_locations: Relation<{ address: string; commune: string; city: string; country: string }>;
  } | null;
  if (!row) return null;
  const location = one(row.business_locations);
  const [menu, rooms, listings, services, mediaRows, phone] = await Promise.all([
    fetchRpc<{ id: string; name: string; category: string; price_cents: number }[] | null>("get_public_menu", { p_business_id: id }),
    fetchRpc<{ id: string; name: string; nightly_cents: number; amenities: string }[] | null>("get_public_room_types", { p_business_id: id }),
    fetchRpc<{ id: string; name: string; nightly_cents: number; weekly_cents: number; capacity: number }[] | null>("get_public_listings", { p_business_id: id }),
    fetchRpc<{ id: string; name: string; duration_minutes: number; price_cents: number }[] | null>("get_public_services", { p_business_id: id }),
    rows(supabase.from("business_media").select("id, business_id, object_path, media_type, alt_text, position, is_cover").eq("business_id", id).order("position").order("created_at")),
    fetchRpc<string | null>("get_public_business_phone", { p_business_id: id }),
  ]);
  const media = await signBusinessMedia(mediaRows as Omit<BusinessMedia, "signed_url">[]);
  return {
    id: row.id,
    name: row.name,
    category: row.category,
    tagline: row.tagline,
    address: location?.address ?? "",
    commune: location?.commune ?? "",
    city: location?.city ?? "",
    country: location?.country ?? "",
    phone: phone ?? "",
    menu: menu ?? [],
    rooms: rooms ?? [],
    listings: listings ?? [],
    services: services ?? [],
    media,
  };
}

async function signBusinessMedia(rows: Omit<BusinessMedia, "signed_url">[]): Promise<BusinessMedia[]> {
  if (rows.length === 0) return [];
  const signed = await client().storage.from("business-media").createSignedUrls(rows.map((row) => row.object_path), 3600);
  if (signed.error || !signed.data) return [];
  const byPath = new Map(signed.data.flatMap((item) => item.signedUrl ? [[item.path, item.signedUrl] as const] : []));
  return rows.flatMap((row) => {
    const url = byPath.get(row.object_path);
    return url ? [{ ...row, signed_url: url }] : [];
  });
}

export async function fetchBusinessMedia(businessId: string) {
  const media = await rows(
    client().from("business_media")
      .select("id, business_id, object_path, media_type, alt_text, position, is_cover")
      .eq("business_id", businessId)
      .order("position")
      .order("created_at"),
  );
  return signBusinessMedia(media as Omit<BusinessMedia, "signed_url">[]);
}

const MEDIA_TYPE_ALIASES: Record<string, string> = {
  "image/jpg": "image/jpeg",
  "image/pjpeg": "image/jpeg",
  "image/jfif": "image/jpeg",
  "image/pipeg": "image/jpeg",
  "image/x-png": "image/png",
};

const MEDIA_EXTENSION_TYPES: Record<string, string> = {
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  jfif: "image/jpeg",
  png: "image/png",
  webp: "image/webp",
  avif: "image/avif",
  mp4: "video/mp4",
  m4v: "video/mp4",
  webm: "video/webm",
};

export function resolveBusinessMediaType(file: Pick<File, "type" | "name">) {
  const raw = (file.type || "").toLowerCase().trim();
  const aliased = MEDIA_TYPE_ALIASES[raw] ?? raw;
  if (/^image\/(jpeg|png|webp|avif)$|^video\/(mp4|webm)$/.test(aliased)) return aliased;
  const extension = file.name.split(".").pop()?.toLowerCase().replace(/[^a-z0-9]/g, "") ?? "";
  return MEDIA_EXTENSION_TYPES[extension] ?? "";
}

export async function uploadBusinessMedia(businessId: string, file: File, altText: string) {
  const contentType = resolveBusinessMediaType(file);
  if (!contentType) {
    throw new Error("Format non accepté. Utilisez JPG, PNG, WebP, AVIF, MP4 ou WebM.");
  }
  if (file.size > 20 * 1024 * 1024) throw new Error("Chaque fichier doit faire 20 Mo maximum.");
  if (file.size <= 0) throw new Error("Le fichier est vide. Choisissez une autre image ou vidéo.");
  const supabase = client();
  const { data: refreshed, error: sessionError } = await supabase.auth.getSession();
  if (sessionError || !refreshed.session) {
    throw new Error("Session expirée. Reconnectez-vous, puis réessayez l’envoi.");
  }
  const extension = file.name.split(".").pop()?.toLowerCase().replace(/[^a-z0-9]/g, "")
    || (contentType.startsWith("video/") ? "mp4" : "jpg");
  const path = `${businessId}/${crypto.randomUUID()}.${extension === "jpeg" ? "jpg" : extension}`;
  const storage = supabase.storage.from("business-media");
  const uploaded = await storage.upload(path, file, { contentType, cacheControl: "3600", upsert: false });
  if (uploaded.error) throw new Error(businessMediaUploadError(uploaded.error.message));
  const inserted = await supabase.from("business_media").insert({
    business_id: businessId,
    object_path: path,
    media_type: contentType.startsWith("video/") ? "video" : "image",
    alt_text: altText.trim() || file.name.slice(0, 240),
  });
  if (inserted.error) {
    await storage.remove([path]);
    throw new Error(businessMediaUploadError(inserted.error.message));
  }
}

function businessMediaUploadError(message: string) {
  const value = message.toLowerCase();
  if (/failed to fetch|networkerror|load failed|network request failed/.test(value)) {
    return "Connexion au stockage impossible. Vérifiez votre réseau, puis réessayez.";
  }
  if (/jwt expired|invalid jwt|session|refresh.?token/.test(value)) {
    return "Session expirée. Reconnectez-vous, puis réessayez l’envoi.";
  }
  if (/row-level security|permission denied|not authorized|unauthorized|authentication required/.test(value)) {
    return "Envoi refusé pour cet établissement. Vérifiez que vous êtes connecté avec le compte propriétaire de la fiche.";
  }
  if (/payload too large|entity too large|file size|maximum.*size|413/.test(value)) {
    return "Le fichier dépasse la limite de 20 Mo. Réduisez sa taille puis réessayez.";
  }
  if (/mime|content.?type|unsupported.*type|invalid.*type/.test(value)) {
    return "Format non accepté. Utilisez une image JPG, PNG, WebP ou AVIF, ou une vidéo MP4 ou WebM (pas HEIC ni MOV).";
  }
  if (/bucket.*not found|no such bucket|storage.*not configured/.test(value)) {
    return "Le stockage des médias n’est pas disponible. Réessayez dans un instant.";
  }
  return message;
}

export async function updateBusinessMedia(mediaId: string, values: { alt_text?: string; position?: number }) {
  unwrap(await client().from("business_media").update(values).eq("id", mediaId));
}

export async function setBusinessMediaCover(businessId: string, mediaId: string) {
  await callRpc("set_business_media_cover", { p_business_id: businessId, p_media_id: mediaId });
}

export async function removeBusinessMedia(media: Pick<BusinessMedia, "id" | "object_path">) {
  const storage = client().storage.from("business-media");
  const removed = await storage.remove([media.object_path]);
  if (removed.error) throw new Error(removed.error.message);
  unwrap(await client().from("business_media").delete().eq("id", media.id));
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
    rows(supabase.from("menu_items").select("id, name, category, description, image_path, gallery_paths, structured_attributes, offer_options, price_cents, available").eq("business_id", businessId).order("name"))
      .catch(() => rows(supabase.from("menu_items").select("id, name, category, description, image_path, price_cents, available").eq("business_id", businessId).order("name"))),
    rows(
      supabase
        .from("table_reservations")
        .select("id, customer_name, reserved_on, reserved_at, guests, status, customer_phone, customer_wa_id, notes, custom_answers, selected_options, computed_total_cents, restaurant_tables(name)")
        .eq("business_id", businessId)
        .order("reserved_on", { ascending: false }),
    ).catch(() =>
      rows(
        supabase
          .from("table_reservations")
          .select("id, customer_name, reserved_on, reserved_at, guests, status, customer_phone, customer_wa_id, notes, custom_answers, restaurant_tables(name)")
          .eq("business_id", businessId)
          .order("reserved_on", { ascending: false }),
      ),
    ),
    rows(
      supabase
        .from("food_orders")
        .select("id, ref, customer_name, mode, total_cents, status, customer_phone, customer_wa_id, notes, custom_answers, selected_options, computed_total_cents, created_at, food_order_items(name_snapshot, quantity, unit_price_cents)")
        .eq("business_id", businessId)
        .order("created_at", { ascending: false }),
    ).catch(() =>
      rows(
        supabase
          .from("food_orders")
          .select("id, ref, customer_name, mode, total_cents, status, customer_phone, customer_wa_id, notes, custom_answers, selected_options, computed_total_cents, created_at")
          .eq("business_id", businessId)
          .order("created_at", { ascending: false }),
      ),
    ),
  ]);
  return { tables, menu, reservations, orders };
}

export async function fetchHotel(businessId: string) {
  const supabase = client();
  const [rooms, spaces, stays, spaceBookings, notes] = await Promise.all([
    rows(supabase.from("room_types").select("id, name, subcategory, description, image_path, gallery_paths, structured_attributes, offer_options, nightly_cents, inventory, capacity, beds, amenities, conditions, published").eq("business_id", businessId).order("name"))
      .catch(() => rows(supabase.from("room_types").select("id, name, description, image_path, nightly_cents, inventory, capacity, beds, amenities, conditions, published").eq("business_id", businessId).order("name"))),
    rows(supabase.from("hotel_spaces").select("id, name, space_type, description, image_path, gallery_paths, structured_attributes, offer_options, price_cents, price_unit, capacity, amenities, conditions, published").eq("business_id", businessId).order("name"))
      .catch(() => rows(supabase.from("hotel_spaces").select("id, name, space_type, description, image_path, price_cents, price_unit, capacity, amenities, conditions, published").eq("business_id", businessId).order("name")).catch(() => [])),
    rows(
      supabase
        .from("hotel_stays")
        .select("id, customer_name, arrival, departure, guests, status, selected_options, computed_total_cents, room_types(name)")
        .eq("business_id", businessId)
        .order("arrival", { ascending: false }),
    ).catch(() =>
      rows(
        supabase
          .from("hotel_stays")
          .select("id, customer_name, arrival, departure, status, room_types(name)")
          .eq("business_id", businessId)
          .order("arrival", { ascending: false }),
      ),
    ),
    rows(
      supabase
        .from("space_bookings")
        .select("id, reference, customer_name, event_date, start_time, guests, status, selected_options, computed_total_cents, hotel_spaces(name)")
        .eq("business_id", businessId)
        .order("event_date", { ascending: false }),
    ).catch(() =>
      rows(
        supabase
          .from("space_bookings")
          .select("id, reference, customer_name, event_date, start_time, guests, status, hotel_spaces(name)")
          .eq("business_id", businessId)
          .order("event_date", { ascending: false }),
      ).catch(() => []),
    ),
    rows(supabase.from("business_notes").select("id, kind, title, body").eq("business_id", businessId).eq("kind", "cancellation").order("created_at")),
  ]);
  return { rooms, spaces, stays, spaceBookings, notes };
}

export async function fetchApartments(businessId: string) {
  const supabase = client();
  const [listings, stays, notes] = await Promise.all([
    rows(
      supabase
        .from("listings")
        .select("id, name, property_type, description, image_path, gallery_paths, structured_attributes, offer_options, bedrooms, bathrooms, capacity, nightly_cents, weekly_cents, deposit_cents, amenities, conditions, published")
        .eq("business_id", businessId)
        .order("name"),
    ),
    rows(
      supabase
        .from("listing_stays")
        .select("id, customer_name, arrival, departure, guests, status, selected_options, computed_total_cents, listings(name)")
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
    rows(supabase.from("beauty_services").select("id, name, category, description, image_path, gallery_paths, structured_attributes, offer_options, duration_minutes, price_cents, max_price_cents, active").eq("business_id", businessId).order("name")),
    rows(supabase.from("staff_members").select("id, name, specialty, hours_text, active").eq("business_id", businessId).order("name")),
    rows(
      supabase
        .from("appointments")
        .select("id, customer_name, starts_at, ends_at, status, selected_options, computed_total_cents, beauty_services(name), staff_members(name)")
        .eq("business_id", businessId)
        .order("starts_at", { ascending: false }),
    ),
  ]);
  return { services, staff, appointments };
}

export async function signStoragePaths(paths: string[]): Promise<Record<string, string>> {
  const unique = [...new Set(paths.map((p) => p.trim()).filter(Boolean))];
  if (unique.length === 0) return {};
  const result = await client().storage.from("business-media").createSignedUrls(unique, 3600);
  if (result.error || !result.data) return {};
  const map: Record<string, string> = {};
  for (const item of result.data) {
    if (item.path && item.signedUrl) map[item.path] = item.signedUrl;
  }
  return map;
}

export async function uploadOfferImageFile(businessId: string, file: File): Promise<{ path: string; signedUrl: string }> {
  const contentType = resolveBusinessMediaType(file);
  if (!contentType || !contentType.startsWith("image/")) {
    throw new Error("Choisissez une image JPG, PNG, WebP ou AVIF.");
  }
  if (file.size > 15 * 1024 * 1024) throw new Error("L’image ne doit pas dépasser 15 Mo.");
  const supabase = client();
  const { data: sessionData, error: sessionErr } = await supabase.auth.getSession();
  if (sessionErr || !sessionData.session) throw new Error("Session expirée. Reconnectez-vous.");
  const ext = file.name.split(".").pop()?.toLowerCase().replace(/[^a-z0-9]/g, "") || "jpg";
  const path = `${businessId}/offers/${crypto.randomUUID()}.${ext === "jpeg" ? "jpg" : ext}`;
  const uploaded = await supabase.storage.from("business-media").upload(path, file, {
    contentType,
    cacheControl: "3600",
    upsert: false,
  });
  if (uploaded.error) throw new Error(businessMediaUploadError(uploaded.error.message));
  const signed = await supabase.storage.from("business-media").createSignedUrl(path, 3600);
  return { path, signedUrl: signed.data?.signedUrl ?? "" };
}

export type CleanTestSessionResult = {
  token: string;
  business_id: string;
  category: string;
  purged_journeys: number;
  expires_at: string;
};

export async function createCleanTestSession(businessId: string, resetCustomerWaId?: string) {
  return fetchRpc<CleanTestSessionResult>("member_create_clean_test_session", {
    p_business_id: businessId,
    p_reset_customer_wa_id: resetCustomerWaId?.trim() || null,
  });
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
