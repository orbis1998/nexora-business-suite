import { describe, expect, it } from "vitest";
import {
  extractDate,
  extractGuests,
  extractNotes,
  extractOrderMode,
  extractOrderedItems,
  extractTime,
  shortGuestsAnswer,
  shortNameAnswer,
  shortTimeAnswer,
} from "../../services/nexora-ai-engine/src/business-actions";

describe("business action extractors", () => {
  it("reads common reservation fields from natural French", () => {
    const text = "Je voudrais réserver demain à 19h30 pour 4 personnes, je m'appelle Amina.";
    expect(extractDate(text, "2026-12-15")).toBe("2026-12-16");
    expect(extractTime(text)).toBe("19:30");
    expect(extractGuests(text)).toBe(4);
    expect(extractGuests("Une table pour 4")).toBe(4);
    expect(extractGuests("table de 6")).toBe(6);
    expect(extractDate("18 décembre", "2026-12-15")).toBe("2026-12-18");
    expect(extractTime("17 heures")).toBe("17:00");
  });

  it("accepts bare answers after the assistant asked for guests or time", () => {
    const snippet = [
      { role: "client", body: "Je veux réserver au Restaurant Test" },
      { role: "assistant", body: "Pour combien de personnes souhaitez-vous réserver chez Restaurant Test ?" },
    ];
    expect(shortGuestsAnswer(snippet, "4")).toBe(4);
    expect(shortGuestsAnswer(snippet, "quatre")).toBe(4);

    const timeSnippet = [
      ...snippet,
      { role: "client", body: "4" },
      { role: "assistant", body: "À quelle heure souhaitez-vous réserver chez Restaurant Test ?" },
    ];
    expect(shortTimeAnswer(timeSnippet, "20h")).toBe("20:00");
    expect(shortTimeAnswer(timeSnippet, "20:15")).toBe("20:15");
  });

  it("accepts a short customer name when asked", () => {
    const snippet = [
      { role: "assistant", body: "Pour Restaurant Test, à quel nom dois-je noter la réservation ?" },
    ];
    expect(shortNameAnswer(snippet, "Jean Mukendi", "Restaurant Test")).toBe("Jean Mukendi");
  });

  it("rejects conversational acknowledgements as customer names", () => {
    const snippet = [
      { role: "assistant", body: "Pour Restaurant Test, à quel nom dois-je noter la réservation ?" },
    ];
    expect(shortNameAnswer(snippet, "D'accord ça me va", "Restaurant Test")).toBeNull();
    expect(shortNameAnswer(snippet, "d'accord", "Restaurant Test")).toBeNull();
    expect(shortNameAnswer(snippet, "ça me va", "Restaurant Test")).toBeNull();
    expect(shortNameAnswer(snippet, "oui", "Restaurant Test")).toBeNull();
    expect(shortNameAnswer(snippet, "c'est bon", "Restaurant Test")).toBeNull();
  });

  it("matches published dishes by name for food orders", () => {
    const offers = [
      { id: "a", name: "Poulet mayonnaise" },
      { id: "b", name: "Poisson braisé" },
    ];
    expect(extractOrderedItems("Je veux 2 poulet mayonnaise et un poisson braisé à emporter", offers)).toEqual([
      { menu_item_id: "a", quantity: 2 },
      { menu_item_id: "b", quantity: 1 },
    ]);
    expect(extractOrderMode("commande à emporter")).toBe("pickup");
  });

  it("matches comma-separated menu labels and sole dish orders", () => {
    const offers = [{ id: "combo", name: "fritte, chigwage, banane plantin " }];
    expect(extractOrderedItems("Je veux des frites à emporter", offers)).toEqual([
      { menu_item_id: "combo", quantity: 1 },
    ]);
    expect(extractOrderedItems("je commande le plat", offers)).toEqual([
      { menu_item_id: "combo", quantity: 1 },
    ]);
  });

  it("extracts occasion notes for the establishment", () => {
    expect(extractNotes("Table pour 4 demain 19h pour un anniversaire")).toContain("anniversaire");
    expect(extractNotes("Réservation mariage le 20")).toContain("mariage");
  });
});
