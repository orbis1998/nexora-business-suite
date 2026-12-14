/** Reservation / order state machines — transitions only via authorized workflows. */

export const RESERVATION_STATUSES = [
  "draft",
  "pending",
  "awaiting_payment",
  "awaiting_establishment_confirmation",
  "confirmed",
  "rejected",
  "cancelled",
  "completed",
] as const;

export type ReservationStatus = (typeof RESERVATION_STATUSES)[number];

export const ORDER_STATUSES = [
  "draft",
  "pending",
  "awaiting_payment",
  "awaiting_establishment_confirmation",
  "confirmed",
  "preparing",
  "ready",
  "out_for_delivery",
  "completed",
  "cancelled",
] as const;

export type OrderStatus = (typeof ORDER_STATUSES)[number];

const RESERVATION_EDGES: Record<ReservationStatus, readonly ReservationStatus[]> = {
  draft: ["pending", "cancelled"],
  pending: ["awaiting_payment", "awaiting_establishment_confirmation", "cancelled", "rejected"],
  awaiting_payment: ["awaiting_establishment_confirmation", "cancelled", "rejected"],
  awaiting_establishment_confirmation: ["confirmed", "rejected", "cancelled"],
  confirmed: ["completed", "cancelled"],
  rejected: [],
  cancelled: [],
  completed: [],
};

const ORDER_EDGES: Record<OrderStatus, readonly OrderStatus[]> = {
  draft: ["pending", "cancelled"],
  pending: ["awaiting_payment", "awaiting_establishment_confirmation", "cancelled"],
  awaiting_payment: ["awaiting_establishment_confirmation", "cancelled"],
  awaiting_establishment_confirmation: ["confirmed", "cancelled"],
  confirmed: ["preparing", "cancelled"],
  preparing: ["ready", "cancelled"],
  ready: ["out_for_delivery", "completed", "cancelled"],
  out_for_delivery: ["completed", "cancelled"],
  completed: [],
  cancelled: [],
};

export function canTransitionReservation(from: ReservationStatus, to: ReservationStatus): boolean {
  return RESERVATION_EDGES[from].includes(to);
}

export function canTransitionOrder(from: OrderStatus, to: OrderStatus): boolean {
  return ORDER_EDGES[from].includes(to);
}

/** Only the establishment (or system after payment) may confirm. */
export function isEstablishmentConfirmation(to: ReservationStatus | OrderStatus): boolean {
  return to === "confirmed";
}
