import { describe, expect, it } from "vitest";
import {
  calculateBookingPrice,
  decodeOfferSelectionId,
  encodeOfferSelectionId,
  extractPrefilledData,
  initialJourney,
  renderInteractive,
  transitionJourney,
  type OfferOption,
} from "@nexora/protocol";
import { extractAmenityKeys, getAmenityIcon } from "@/components/nexora/amenity-icons";

describe("NEXORA Booking Engine V3 — Validation complète (4 métiers + Carrousel OpenWA)", () => {
  it("1. Hôtel — Chambre Deluxe (2 nuits × 2 adultes) + Petit déjeuner = 300 $ exact", () => {
    const hotelOptions: OfferOption[] = [
      { id: "breakfast", name: "Petit déjeuner", kind: "extra", price_cents: 1500, pricing_mode: "per_guest_night", required: false, min_qty: 0, max_qty: 1 },
      { id: "transfer", name: "Transfert aéroport", kind: "extra", price_cents: 3000, pricing_mode: "fixed", required: false, min_qty: 0, max_qty: 1 },
      { id: "extra_bed", name: "Lit supplémentaire", kind: "extra", price_cents: 2000, pricing_mode: "per_night", required: false, min_qty: 0, max_qty: 2 },
    ];

    const roomOffer = {
      name: "Chambre Deluxe",
      price_cents: 12000, // 120 $ / nuit
      price_unit: "night",
      offer_options: hotelOptions,
    };

    const breakdown = calculateBookingPrice({
      offer: roomOffer,
      nights: 2,
      guests: 2,
      selectedOptions: [{ id: "breakfast", quantity: 1 }],
    });

    expect(breakdown.base_cents).toBe(24000); // 240 $
    expect(breakdown.options_cents).toBe(6000); // 15 $ × 2 pers × 2 nuits = 60 $
    expect(breakdown.total_cents).toBe(30000); // 300 $
    expect(breakdown.lines).toHaveLength(2);
    expect(breakdown.lines[0]?.label).toContain("Chambre Deluxe (2 nuits)");
    expect(breakdown.lines[1]?.label).toContain("Petit déjeuner (2 pers. × 2 nuits)");

    // Adding airport transfer (+30$) + extra bed (+20$/nuit = 40$) => 370$
    const fullBreakdown = calculateBookingPrice({
      offer: roomOffer,
      nights: 2,
      guests: 2,
      selectedOptions: [
        { id: "breakfast", quantity: 1 },
        { id: "transfer", quantity: 1 },
        { id: "extra_bed", quantity: 1 },
      ],
    });
    expect(fullBreakdown.total_cents).toBe(37000);

    // Amenities extraction with icons
    const keys = extractAmenityKeys("Climatisation, Wi-Fi, Piscine, Petit déjeuner", { has_ac: true, has_wifi: true });
    expect(keys).toContain("ac");
    expect(keys).toContain("wifi");
    expect(keys).toContain("pool");
    expect(keys).toContain("breakfast");
    expect(getAmenityIcon("pool").label).toBe("Piscine");
  });

  it("2. Appartement — Calcul nuits + ménage quotidien + navette aéroport + équipements", () => {
    const aptOptions: OfferOption[] = [
      { id: "cleaning", name: "Ménage quotidien", kind: "extra", price_cents: 2000, pricing_mode: "per_night", required: false, min_qty: 0, max_qty: 1 },
      { id: "shuttle", name: "Transfert aéroport", kind: "extra", price_cents: 3500, pricing_mode: "fixed", required: false, min_qty: 0, max_qty: 1 },
      { id: "wifi_inc", name: "Cuisine & Wi-Fi", kind: "included", price_cents: 0, pricing_mode: "fixed", required: false, min_qty: 0, max_qty: 1 },
    ];

    const breakdown = calculateBookingPrice({
      offer: {
        name: "Appartement 2 Chambres Gombe",
        price_cents: 9500,
        price_unit: "night",
        offer_options: aptOptions,
      },
      nights: 4,
      guests: 3,
      selectedOptions: [
        { id: "cleaning", quantity: 1 },
        { id: "shuttle", quantity: 1 },
      ],
    });

    // 95*4 = 380, cleaning 20*4 = 80, shuttle = 35 => 495 $
    expect(breakdown.base_cents).toBe(38000);
    expect(breakdown.options_cents).toBe(11500);
    expect(breakdown.total_cents).toBe(49500);

    const aptAmenities = extractAmenityKeys("Cuisine équipée, Climatisation, Piscine", {
      has_kitchen: true,
      has_ac: true,
      has_pool: true,
    });
    expect(aptAmenities).toEqual(expect.arrayContaining(["kitchen", "ac", "pool"]));
  });

  it("3. Restaurant — Variantes, accompagnements, suppléments & panier multi-quantités", () => {
    const dishOptions: OfferOption[] = [
      { id: "size_xl", name: "Portion XL", kind: "variant", price_cents: 400, pricing_mode: "per_item", required: false, min_qty: 0, max_qty: 1 },
      { id: "alloco", name: "Banane plantain (Alloco)", kind: "side", price_cents: 300, pricing_mode: "per_item", required: false, min_qty: 0, max_qty: 3 },
      { id: "sauce", name: "Sauce piment maison", kind: "extra", price_cents: 100, pricing_mode: "per_item", required: false, min_qty: 0, max_qty: 5 },
    ];

    const dishBreakdown = calculateBookingPrice({
      offer: {
        name: "Poulet Mayo Grillé",
        price_cents: 1500,
        price_unit: "item",
        offer_options: dishOptions,
      },
      quantity: 2,
      selectedOptions: [
        { id: "size_xl", quantity: 1 },
        { id: "alloco", quantity: 1 },
        { id: "sauce", quantity: 2 },
      ],
    });

    // Base: 15 * 2 = 30 $. Options per_item * quantity(2): (4 + 3 + 2*1) * 2 = 18 $ => 48 $
    expect(dishBreakdown.base_cents).toBe(3000);
    expect(dishBreakdown.options_cents).toBe(1800);
    expect(dishBreakdown.total_cents).toBe(4800);
  });

  it("4. Salon — Prestation + option soin profond", () => {
    const salonOptions: OfferOption[] = [
      { id: "care", name: "Soin nourrissant profond", kind: "extra", price_cents: 1500, pricing_mode: "fixed", required: false, min_qty: 0, max_qty: 1 },
    ];

    const salonBreakdown = calculateBookingPrice({
      offer: {
        name: "Tresses Bohèmes",
        price_cents: 4500,
        price_unit: "service",
        offer_options: salonOptions,
      },
      selectedOptions: [{ id: "care", quantity: 1 }],
    });

    expect(salonBreakdown.base_cents).toBe(4500);
    expect(salonBreakdown.options_cents).toBe(1500);
    expect(salonBreakdown.total_cents).toBe(6000);
  });

  it("5. OpenWA 5.15.2 — Carrousel natif URL CTA + Fallback bouton CTA Web App (jamais de faux carrousel texte)", () => {
    const carousel = renderInteractive({
      kind: "carousel",
      conversationId: "conv-hotel-1",
      body: "Voici les chambres disponibles à Hôtel Le Rivage :",
      cards: [
        {
          body: "Chambre Deluxe — 120 $ / nuit",
          imageUrl: "https://storage.nexora.app/hotel/deluxe.jpg",
          urlChoices: [{ type: "url", label: "Voir la chambre", url: "https://nexora.app/r/tok123?offer=rm1" }],
        },
        {
          body: "Suite Royale — 220 $ / nuit",
          imageUrl: "https://storage.nexora.app/hotel/suite.jpg",
          urlChoices: [{ type: "url", label: "Voir la suite", url: "https://nexora.app/r/tok123?offer=rm2" }],
        },
      ],
    });

    expect(carousel.mode).toBe("interactive");
    if (carousel.mode === "interactive" && carousel.content.type === "carousel") {
      expect(carousel.content.cards).toHaveLength(2);
      expect(carousel.content.cards[0]?.actions[0]).toEqual({
        type: "url",
        label: "Voir la chambre",
        url: "https://nexora.app/r/tok123?offer=rm1",
      });
    }

    const webAppCta = renderInteractive({
      kind: "buttons",
      conversationId: "conv-hotel-1",
      body: "Découvrez les chambres disponibles dans notre hôtel partenaire :",
      urlChoices: [{ type: "url", label: "Voir les chambres disponibles", url: "https://nexora.app/r/tok123" }],
    });

    expect(webAppCta.mode).toBe("interactive");
    if (webAppCta.mode === "interactive" && webAppCta.content.type === "buttons") {
      expect(webAppCta.content.actions).toHaveLength(1);
      expect(webAppCta.content.actions[0]).toEqual({
        type: "url",
        label: "Voir les chambres disponibles",
        url: "https://nexora.app/r/tok123",
      });
    }

    const encoded = encodeOfferSelectionId("550e8400-e29b-41d4-a716-446655440000");
    expect(decodeOfferSelectionId(encoded)).toBe("550e8400-e29b-41d4-a716-446655440000");
  });

  it("6. Parcours sans répétition — les informations pré-remplies sont conservées sans être redemandées", () => {
    const now = new Date("2026-12-22T10:00:00Z");
    const prefill = extractPrefilledData(
      "Bonjour, je veux réserver une chambre pour 2 personnes du 27/12/2026 au 29/12/2026, je m'appelle Aroman Emetshu",
      now,
    );
    expect(prefill.guests).toBe(2);
    expect(prefill.arrival).toBe("2026-12-27");
    expect(prefill.departure).toBe("2026-12-29");

    const started = transitionJourney(
      initialJourney("whatsapp_text"),
      {
        type: "MESSAGE",
        text: "Je veux réserver une chambre pour 2 personnes du 27/12/2026 au 29/12/2026",
        channel: "whatsapp_text",
        messageId: "msg-1",
      },
      now,
    );

    const selected = transitionJourney(
      started,
      {
        type: "OFFER_PICKED",
        offer: {
          id: "rm-deluxe",
          offer_kind: "room_type",
          offer_group: "room",
          name: "Chambre Deluxe",
          category: "Chambres",
          description: "Vue ville",
          image_path: "hotel/deluxe.jpg",
          price_cents: 12000,
          price_unit: "night",
          available: true,
        },
      },
      now,
    );

    expect(selected.state).toBe("OFFER_SELECTED");
    expect(selected.selected_offer_id).toBe("rm-deluxe");
    // Pre-filled dates and guests are preserved intact so the customer never repeats them
    expect(selected.prefilled_data.guests).toBe(2);
    expect(selected.prefilled_data.arrival).toBe("2026-12-27");
    expect(selected.prefilled_data.departure).toBe("2026-12-29");
  });
});
