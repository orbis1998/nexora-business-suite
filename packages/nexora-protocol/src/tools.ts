/** Server functions the assistant may call. Prices and availability stay inside these functions. */

export const PUBLIC_READS = [
  "search_approved_businesses",
  "get_public_menu",
  "get_public_room_types",
  "get_public_listings",
  "get_public_services",
] as const;

export const CHANNEL_WRITES = [
  "create_table_reservation_channel",
  "create_food_order_channel",
  "create_hotel_stay_channel",
  "create_listing_stay_channel",
  "create_appointment_channel",
] as const;

export type ChannelActionPlan =
  | { name: "create_table_reservation_channel"; business_id: string; params: { p_table_id: string; p_customer_name: string; p_reserved_on: string; p_reserved_at: string; p_guests: number; p_notes?: string } }
  | { name: "create_food_order_channel"; business_id: string; params: { p_customer_name: string; p_mode: "delivery" | "pickup" | "dine_in"; p_items: { menu_item_id: string; quantity: number }[]; p_notes?: string } }
  | { name: "create_hotel_stay_channel"; business_id: string; params: { p_room_type_id: string; p_customer_name: string; p_arrival: string; p_departure: string } }
  | { name: "create_listing_stay_channel"; business_id: string; params: { p_listing_id: string; p_customer_name: string; p_arrival: string; p_departure: string } }
  | { name: "create_appointment_channel"; business_id: string; params: { p_service_id: string; p_staff_id: string; p_customer_name: string; p_on: string; p_at: string } };

/** Names the assistant may ask for. Each write points at an existing SQL function. Null means no separate SQL function exists. */
export const BUSINESS_TOOLS = [
  { name: "search_businesses", rpc: "search_approved_businesses", category: null, writes: false },
  { name: "search_restaurants", rpc: "search_approved_businesses", category: "restaurant", writes: false },
  { name: "search_hotels", rpc: "search_approved_businesses", category: "hotel", writes: false },
  { name: "search_apartments", rpc: "search_approved_businesses", category: "apartment", writes: false },
  { name: "search_salons", rpc: "search_approved_businesses", category: "beauty", writes: false },
  { name: "get_business_details", rpc: "search_approved_businesses", category: null, writes: false },
  { name: "get_business_catalog", rpc: null, category: null, writes: false },
  { name: "get_menu", rpc: "get_public_menu", category: "restaurant", writes: false },
  { name: "check_table_availability", rpc: null, category: "restaurant", writes: false },
  { name: "create_restaurant_reservation", rpc: "create_table_reservation_channel", category: "restaurant", writes: true },
  { name: "create_food_order", rpc: "create_food_order_channel", category: "restaurant", writes: true },
  { name: "get_order_status", rpc: null, category: "restaurant", writes: false },
  { name: "search_rooms", rpc: "get_public_room_types", category: "hotel", writes: false },
  { name: "check_room_availability", rpc: null, category: "hotel", writes: false },
  { name: "get_room_prices", rpc: "get_public_room_types", category: "hotel", writes: false },
  { name: "create_hotel_booking", rpc: "create_hotel_stay_channel", category: "hotel", writes: true },
  { name: "get_booking_details", rpc: null, category: "hotel", writes: false },
  { name: "cancel_booking", rpc: null, category: null, writes: true },
  { name: "check_apartment_availability", rpc: null, category: "apartment", writes: false },
  { name: "create_apartment_booking", rpc: "create_listing_stay_channel", category: "apartment", writes: true },
  { name: "get_salon_services", rpc: "get_public_services", category: "beauty", writes: false },
  { name: "get_staff_availability", rpc: null, category: "beauty", writes: false },
  { name: "check_appointment_availability", rpc: null, category: "beauty", writes: false },
  { name: "create_appointment", rpc: "create_appointment_channel", category: "beauty", writes: true },
] as const;

const ALLOWED = new Set<string>([
  ...PUBLIC_READS,
  ...CHANNEL_WRITES,
  ...BUSINESS_TOOLS.flatMap((tool) => (tool.rpc ? [tool.rpc] : [])),
]);

export function assertAllowedTool(name: string): void {
  if (!ALLOWED.has(name)) throw new Error("Fonction non autorisée");
}

export function resolveBusinessTool(name: string): { rpc: string; category: string | null; writes: boolean } {
  const tool = BUSINESS_TOOLS.find((item) => item.name === name);
  if (!tool?.rpc) throw new Error("Fonction non disponible dans NEXORA");
  assertAllowedTool(tool.rpc);
  return { rpc: tool.rpc, category: tool.category, writes: tool.writes };
}

export const NO_CATALOG_MATCH = "Aucun établissement actif et approuvé ne correspond à cette recherche dans NEXORA.";

export function catalogText(rows: readonly { name: string }[]): string {
  if (rows.length === 0) return NO_CATALOG_MATCH;
  return rows.map((row) => row.name).join("\n");
}

export function pendingBookingText(resultId: string | null): string {
  if (!resultId) return "La demande n'est pas enregistrée. Le serveur ne l'a pas validée.";
  return `Demande enregistrée sous la référence ${resultId}. Elle reste en attente de confirmation de l'établissement.`;
}
