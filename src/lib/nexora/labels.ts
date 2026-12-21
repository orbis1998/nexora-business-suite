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
  pending: "En attente de confirmation",
  confirmed: "Confirmée",
  completed: "Terminée",
  cancelled: "Annulée",
  refused: "Refusée",
  no_show: "Client absent",
  checked_in: "Arrivée effectuée",
  checked_out: "Départ effectué",
};

export function bookingStatusLabel(status: string, viewedAt?: string | null) {
  if (status === "pending" && !viewedAt) return "Nouvelle demande";
  return bookingLabels[status] ?? status;
}

export function displayWhatsAppContact(phone?: string | null, waId?: string | null) {
  const digits = (phone ?? "").replace(/\D/g, "");
  const lidLocal = waId && /@lid$/i.test(waId) ? (waId.split("@")[0] ?? "").replace(/\D/g, "") : "";
  const isFakeLidPhone = Boolean(lidLocal && digits === lidLocal);
  if (digits.length >= 8 && !isFakeLidPhone) return { label: `+${digits}`, href: `https://wa.me/${digits}` };
  if (waId && /@(?:c\.us|s\.whatsapp\.net)$/i.test(waId)) {
    const local = waId.split("@")[0] ?? "";
    if (/^\d{8,15}$/.test(local)) return { label: `+${local}`, href: `https://wa.me/${local}` };
  }
  if (waId && waId.trim()) return { label: "WhatsApp privé (ID lié)", href: null };
  return { label: "Non renseigné", href: null };
}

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
