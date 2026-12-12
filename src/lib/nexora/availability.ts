import type { Row } from "./types";

// Pure date rules used as the specification for the SQL booking functions.
// A reservation is accepted only when the corresponding SQL function accepts it.
export type CheckResult = { ok: true } | { ok: false; reason: string };

const ACTIVE = (r: Row) => !["Annulée", "Refusée", "Terminée", "Départ effectué"].includes(String(r["statut"] ?? ""));

/** Two stays overlap when start < otherEnd && otherStart < end (checkout day is free). */
export function staysOverlap(aStart: string, aEnd: string, bStart: string, bEnd: string) {
  return aStart < bEnd && bStart < aEnd;
}

export function checkStay(candidate: Row, existing: Row[], unitKey: string, inventory: number): CheckResult {
  const start = String(candidate["arrivee"] ?? "");
  const end = String(candidate["depart"] ?? "");
  if (!start || !end) return { ok: false, reason: "Dates d'arrivée et de départ requises." };
  if (end <= start) return { ok: false, reason: "La date de départ doit suivre la date d'arrivée." };
  const taken = existing.filter(
    (r) => ACTIVE(r) && r[unitKey] === candidate[unitKey] && staysOverlap(start, end, String(r["arrivee"]), String(r["depart"])),
  ).length;
  if (taken >= inventory) return { ok: false, reason: "Aucune disponibilité enregistrée pour ces dates." };
  return { ok: true };
}

export function checkSlot(candidate: Row, existing: Row[], resourceKey: string): CheckResult {
  const date = candidate["date"];
  const time = candidate["heure"];
  if (!date || !time) return { ok: false, reason: "Date et heure requises." };
  const clash = existing.some(
    (r) => ACTIVE(r) && r["date"] === date && r["heure"] === time && r[resourceKey] === candidate[resourceKey],
  );
  return clash ? { ok: false, reason: "Ce créneau est déjà réservé." } : { ok: true };
}

export function checkTable(candidate: Row, existing: Row[], tableCapacity: number): CheckResult {
  const guests = Number(candidate["couverts"] ?? 0);
  if (guests < 1) return { ok: false, reason: "Nombre de couverts invalide." };
  if (guests > tableCapacity) return { ok: false, reason: `La table choisie accueille ${tableCapacity} personnes maximum.` };
  return checkSlot(candidate, existing, "table");
}
