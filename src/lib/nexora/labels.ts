import type { Category } from "@/lib/nexora/types";

export const categoryLabels: Record<Category, string> = {
  restaurant: "Restaurant",
  hotel: "Hôtel",
  apartment: "Appartement meublé",
  beauty: "Salon de beauté",
};

export const approvalLabels: Record<string, string> = {
  pending: "En validation",
  approved: "Approuvé",
  suspended: "Suspendu",
};

export const bookingLabels: Record<string, string> = {
  pending: "En attente",
  confirmed: "Confirmée",
  completed: "Terminée",
  cancelled: "Annulée",
  checked_in: "Arrivée effectuée",
  checked_out: "Départ effectué",
};

export const orderLabels: Record<string, string> = {
  received: "Reçue",
  preparing: "En préparation",
  ready: "Prête",
  delivered: "Livrée",
  cancelled: "Annulée",
};

export const modeLabels: Record<string, string> = {
  delivery: "Livraison",
  pickup: "À emporter",
  dine_in: "Sur place",
};

export const tableStateLabels: Record<string, string> = {
  available: "Disponible",
  occupied: "Occupée",
  out_of_service: "Hors service",
};

export function formatMoney(cents: number) {
  return new Intl.NumberFormat("fr-FR", { style: "currency", currency: "USD" }).format(cents / 100);
}

export function dollarsToCents(value: string) {
  const amount = Number(value.replace(",", "."));
  if (!Number.isFinite(amount) || amount < 0) throw new Error("Montant invalide");
  return Math.round(amount * 100);
}

export function labelOf(map: Record<string, string>, key: string) {
  return map[key] ?? key;
}
