import { fetchRpc, callRpc } from "@/lib/nexora/api";

export type ControlCenter = {
  pending: number;
  active: number;
  suspended: number;
  refused: number;
  new_customers: number;
  reservation_pending: number;
  reservation_confirmed: number;
  reservation_cancelled: number;
  orders_received: number;
  orders_open: number;
  orders_done: number;
  orders_cancelled: number;
  revenue_cents: number | null;
  categories: Record<string, number>;
  days: { day: string; count: number }[];
  recent_businesses: { id: string; name: string; category: string; status: string; created_at: string }[];
  recent_reservations: { kind: string; customer_name: string; business_name: string; status: string; created_at: string }[];
  recent_orders: { ref: string; customer_name: string; business_name: string; status: string; total_cents: number; created_at: string }[];
};

export type RegisterRow = {
  id: string;
  name: string;
  category: string;
  status: string;
  active: boolean;
  review_kind: string;
  review_note: string;
  created_at: string;
  phone: string | null;
  city: string | null;
  owner_email: string | null;
  plan_code: string | null;
  reservations: number;
  orders: number;
};

export type ReservationRow = {
  kind: string;
  id: string;
  reference?: string;
  customer_name: string;
  business_name: string;
  business_id?: string;
  status: string;
  detail: string;
  moment: string;
  reserved_on?: string;
  reserved_at?: string;
  created_at: string;
  customer_phone?: string;
  customer_wa_id?: string;
  notes?: string;
  occasion?: string;
  special_requests?: string;
  seating_preference?: string;
  table_preference?: string;
  internal_notes?: string;
  viewed_at?: string | null;
  confirmed_at?: string | null;
  source?: string;
  guests?: number | null;
  table_name?: string;
  table_zone?: string;
  city?: string;
  category?: string;
  custom_answers?: Record<string, unknown>;
};

export type ReservationListFilters = {
  query?: string;
  status?: string;
  kind?: string;
  from?: string;
  to?: string;
  businessId?: string;
  city?: string;
  category?: string;
  offset?: number;
  limit?: number;
};

export type OrderRow = {
  id: string;
  ref: string;
  customer_name: string;
  business_name: string;
  mode: string;
  status: string;
  total_cents: number;
  created_at: string;
  items: { name: string; quantity: number; unit_price_cents: number }[];
};

export type PlanRow = { code: string; name: string; summary: string; price_cents: number | null };

export type SubscriptionBoard = {
  plans: PlanRow[];
  subscriptions: { business_id: string; business_name: string; plan_code: string; status: string; started_at: string | null; renews_at: string | null }[];
  events: { business_id: string; plan_code: string; action: string; created_at: string }[];
  payments: { business_id: string; amount_cents: number; paid_at: string; reference: string }[];
};

export type MemberPlan = {
  plans: PlanRow[];
  current: { plan_code: string; status: string; started_at: string | null; renews_at: string | null } | null;
  payments: { amount_cents: number; paid_at: string; reference: string }[];
};

export type MemberActivity = {
  reservations_today: number;
  reservations_pending: number;
  reservations: number;
  orders_today: number;
  orders_open: number;
  orders: number;
  conversations: number;
  confirmation_rate: number | null;
};

export type MemberThread = {
  id: string;
  customer_name: string;
  status: string;
  mode: string;
  last_body: string;
  updated_at: string;
  source: string;
};

export async function fetchControlCenter(days: number) {
  return fetchRpc<ControlCenter>("admin_control_center", { p_days: days });
}

export async function fetchBusinessRegister(query: string, category: string, status: string, city: string) {
  const rows = await fetchRpc<RegisterRow[] | null>("admin_business_register", {
    p_query: query,
    p_category: category,
    p_status: status,
    p_city: city,
  });
  return rows ?? [];
}

export async function fetchAdminReservations(query: string, status: string, kind: string, offset: number, extra: ReservationListFilters = {}) {
  const rows = await fetchRpc<ReservationRow[] | null>("admin_list_reservations", {
    p_query: query || extra.query || "",
    p_status: status || extra.status || "",
    p_kind: kind || extra.kind || "",
    p_limit: extra.limit ?? 40,
    p_offset: offset,
    p_business_id: extra.businessId || null,
    p_city: extra.city || "",
    p_category: extra.category || "",
    p_from: extra.from || null,
    p_to: extra.to || null,
  });
  return rows ?? [];
}

export async function fetchAdminOrders(query: string, status: string, offset: number) {
  const rows = await fetchRpc<OrderRow[] | null>("admin_list_orders", {
    p_query: query,
    p_status: status,
    p_limit: 40,
    p_offset: offset,
  });
  return rows ?? [];
}

export async function fetchSubscriptionBoard() {
  return fetchRpc<SubscriptionBoard>("admin_subscription_board", {});
}

export async function fetchMemberPlan(businessId: string) {
  return fetchRpc<MemberPlan>("member_subscription", { p_business_id: businessId });
}

export async function fetchMemberActivity(businessId: string) {
  return fetchRpc<MemberActivity>("member_activity", { p_business_id: businessId });
}

export async function fetchMemberReservations(businessId: string, status: string, offset = 0, extra: ReservationListFilters = {}) {
  const rows = await fetchRpc<ReservationRow[] | null>("member_list_reservations", {
    p_business_id: businessId,
    p_status: status || extra.status || "",
    p_limit: extra.limit ?? 40,
    p_offset: offset,
    p_query: extra.query || "",
    p_kind: extra.kind || "",
    p_from: extra.from || null,
    p_to: extra.to || null,
  });
  return rows ?? [];
}

export async function fetchMemberThreads(businessId: string) {
  const rows = await fetchRpc<MemberThread[] | null>("member_conversations", { p_business_id: businessId });
  return rows ?? [];
}

export async function fetchOperators() {
  const rows = await fetchRpc<{ user_id: string; created_at: string; email: string; full_name: string }[] | null>("admin_list_operators", {});
  return rows ?? [];
}

export async function fetchPlatformSettings() {
  return fetchRpc<{ display_name: string; timezone: string; locale: string }>("admin_platform_settings", {});
}

export async function fetchAudit() {
  const rows = await fetchRpc<{ action: string; detail: string; created_at: string }[] | null>("admin_audit_feed", {});
  return rows ?? [];
}

export { callRpc };
