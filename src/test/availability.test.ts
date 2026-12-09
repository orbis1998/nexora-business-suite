import { describe, expect, it } from "vitest";
import { checkSlot, checkStay, checkTable } from "@/lib/nexora/availability";

const stay = (id: string, a: string, d: string, statut = "Confirmée") => ({ id, chambre: "Deluxe", arrivee: a, depart: d, statut });

describe("availability rules", () => {
  it("refuses a stay when every unit is booked on overlapping dates", () => {
    const r = checkStay(stay("n", "2026-12-10", "2026-12-12"), [stay("1", "2026-12-09", "2026-12-11")], "chambre", 1);
    expect(r.ok).toBe(false);
  });
  it("allows arrival on another guest's departure day", () => {
    expect(checkStay(stay("n", "2026-12-11", "2026-12-12"), [stay("1", "2026-12-09", "2026-12-11")], "chambre", 1).ok).toBe(true);
  });
  it("ignores cancelled bookings", () => {
    expect(checkStay(stay("n", "2026-12-10", "2026-12-12"), [stay("1", "2026-12-09", "2026-12-11", "Annulée")], "chambre", 1).ok).toBe(true);
  });
  it("refuses a double-booked salon slot for the same staff member", () => {
    const b = { id: "1", date: "2026-12-10", heure: "10:00", employe: "Grace" };
    expect(checkSlot({ ...b, id: "n" }, [b], "employe").ok).toBe(false);
  });
  it("refuses more guests than the table seats", () => {
    expect(checkTable({ id: "n", date: "2026-12-10", heure: "19:00", table: "T1", couverts: 6 }, [], 4).ok).toBe(false);
  });
});
