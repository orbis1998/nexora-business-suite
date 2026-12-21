import { describe, expect, it } from "vitest";
import {
  buildLayeredInstructions,
  buildOfferActionLabel,
  decodeOfferSelectionId,
  defaultFormSchemaForCategory,
  detectOfferGroupIntent,
  encodeOfferSelectionId,
  extractPrefilledData,
  initialJourney,
  transitionJourney,
  type ApprovedEstablishment,
  type UnifiedCatalogOffer,
} from "../../packages/nexora-protocol/src/index";
import { replyId } from "../../packages/nexora-protocol/src/interactive";
import { groundedLiveReply } from "../../services/nexora-ai-engine/src/live-reply";
import { canMarkSucceeded } from "../../packages/nexora-protocol/src/payments";

const HOTEL: ApprovedEstablishment = {
  id: "11111111-1111-4111-8111-111111111111",
  name: "Grand Hôtel Fleuve",
  category: "hotel",
  city: "Kinshasa",
  commune: "Gombe",
};
const SALON: ApprovedEstablishment = {
  id: "22222222-2222-4222-8222-222222222222",
  name: "Atelier Éclat",
  category: "beauty",
  city: "Kinshasa",
  commune: "Ngaliema",
};
const APARTMENT: ApprovedEstablishment = {
  id: "33333333-3333-4333-8333-333333333333",
  name: "Résidence Palmier",
  category: "apartment",
  city: "Kinshasa",
  commune: "Gombe",
};
const RESTAURANT: ApprovedEstablishment = {
  id: "44444444-4444-4444-8444-444444444444",
  name: "Exotic Lounge",
  category: "restaurant",
  city: "Kinshasa",
  commune: "Limete",
};

const CATALOG = [HOTEL, SALON, APARTMENT, RESTAURANT];

const OFFERS_BY_BIZ: Record<string, UnifiedCatalogOffer[]> = {
  [HOTEL.id]: [
    {
      id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1",
      offer_kind: "room_type",
      offer_group: "room",
      name: "Chambre Deluxe",
      category: "Chambres",
      description: "Lit King, vue fleuve, petit-déjeuner inclus",
      image_path: "hotel/deluxe.jpg",
      price_cents: 18000,
      price_unit: "night",
      capacity: 2,
      beds: "1 lit King",
      available: true,
    },
    {
      id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa2",
      offer_kind: "room_type",
      offer_group: "room",
      name: "Suite Présidentielle",
      category: "Chambres",
      description: "Salon privé, terrasse panoramique",
      image_path: "hotel/suite.jpg",
      price_cents: 42000,
      price_unit: "night",
      capacity: 4,
      beds: "2 lits King",
      available: true,
    },
    {
      id: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb1",
      offer_kind: "hotel_space",
      offer_group: "space",
      name: "Salle de conférence Congo",
      category: "Espaces & salles",
      description: "Projecteur 4K, sono, jusqu'à 120 personnes",
      image_path: "hotel/congo.jpg",
      price_cents: 65000,
      price_unit: "day",
      capacity: 120,
      space_type: "conference",
      available: true,
    },
  ],
  [SALON.id]: [
    {
      id: "cccccccc-cccc-4ccc-8ccc-ccccccccccc1",
      offer_kind: "beauty_service",
      offer_group: "service",
      name: "Coupe homme",
      category: "Coiffure",
      description: "Coupe soignée + coiffage",
      image_path: "salon/coupe.jpg",
      price_cents: 2500,
      price_unit: "service",
      duration_minutes: 30,
      available: true,
    },
    {
      id: "cccccccc-cccc-4ccc-8ccc-ccccccccccc2",
      offer_kind: "beauty_service",
      offer_group: "service",
      name: "Tresses africaines",
      category: "Coiffure",
      description: "Tresses sur mesure",
      image_path: "salon/tresses.jpg",
      price_cents: 4500,
      max_price_cents: 7000,
      price_unit: "service",
      duration_minutes: 120,
      available: true,
    },
  ],
  [APARTMENT.id]: [
    {
      id: "dddddddd-dddd-4ddd-8ddd-ddddddddddd1",
      offer_kind: "listing",
      offer_group: "listing",
      name: "Appartement 2 chambres Gombe",
      category: "Logements",
      description: "Cuisine équipée, Wi-Fi fibre, générateur",
      image_path: "apt/2ch.jpg",
      price_cents: 12000,
      price_unit: "night",
      capacity: 4,
      bedrooms: 2,
      bathrooms: 2,
      available: true,
    },
  ],
  [RESTAURANT.id]: [
    {
      id: "eeeeeeee-eeee-4eee-8eee-eeeeeeeeeee1",
      offer_kind: "menu_item",
      offer_group: "menu",
      name: "Poulet Mayo",
      category: "Plats",
      description: "Poulet braisé, mayonnaise maison, bananes plantains",
      image_path: "resto/poulet.jpg",
      price_cents: 1800,
      price_unit: "item",
      available: true,
    },
    {
      id: "eeeeeeee-eeee-4eee-8eee-eeeeeeeeeee2",
      offer_kind: "menu_item",
      offer_group: "menu",
      name: "Capitaine grillé",
      category: "Plats",
      description: "Poisson du fleuve grillé aux épices",
      image_path: "resto/capitaine.jpg",
      price_cents: 2400,
      price_unit: "item",
      available: true,
    },
  ],
};

function makeMockFetch(intent: string, ids: string[]): typeof fetch {
  return (async () =>
    new Response(
      JSON.stringify({
        id: "resp_test",
        model: "gpt-4.1-mini",
        output: [{ type: "message", content: [{ type: "output_text", text: JSON.stringify({ intent, ids }) }] }],
        usage: { input_tokens: 10, output_tokens: 10 },
      }),
      { status: 200, headers: { "Content-Type": "application/json" } },
    )) as unknown as typeof fetch;
}

const mockLoadCatalogOffers = async (bizId: string, group: string) => {
  const all = OFFERS_BY_BIZ[bizId] ?? [];
  return group ? all.filter((o) => o.offer_group === group) : all;
};
const mockLoadDetails = async () => [];

describe("NEXORA V2 — Architecture, Hiérarchie & 10 Scénarios Obligatoires", () => {
  it("Hiérarchie des instructions à 4 niveaux & décodage OpenWA replyId -> UUID", () => {
    const layered = buildLayeredInstructions({
      adminPolicy: "Ton courtois.",
      business: { name: HOTEL.name, category: "hotel", city: "Kinshasa", guidance: "Check-in dès 14h." },
      journeyConfig: { formTitle: "Séjour", requiredFields: ["adultes"], paymentPolicy: "fixed_deposit", hasOffers: true, offerCount: 2 },
      session: {
        ...initialJourney("whatsapp_text"),
        state: "OFFER_SELECTED",
        selected_offer_name: "Chambre Deluxe",
        prefilled_data: { guests: 2, arrival: "2026-12-26" },
      },
    });
    expect(layered).toContain("NIVEAU 1 — INSTRUCTIONS FONDAMENTALES NEXORA");
    expect(layered).toContain("NIVEAU 2 — CONFIGURATION DE L'ÉTABLISSEMENT");
    expect(layered).toContain("NIVEAU 3 — CONFIGURATION DU PARCOURS CLIENT");
    expect(layered).toContain("NIVEAU 4 — CONTEXTE CONVERSATIONNEL ACTUEL");
    expect(layered).toContain("NE PAS REDEMANDER");

    // Round-trip through OpenWA replyId() which strips underscores/hyphens
    const offerId = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1";
    const encoded = replyId("conv1234", encodeOfferSelectionId(offerId));
    expect(decodeOfferSelectionId(encoded)).toBe(offerId);

    // Server payment confirmation invariant
    expect(canMarkSucceeded("pending")).toBe(true);
    expect(canMarkSucceeded("processing")).toBe(true);
    expect(canMarkSucceeded("draft")).toBe(false);
    expect(canMarkSucceeded("failed")).toBe(false);
  });

  it("Scénario 1 — Réservation d'une chambre dans un hôtel (carrousel chambres -> sélection -> formulaire)", async () => {
    const step1 = await groundedLiveReply({
      apiKey: "sk-test",
      message: "Bonjour, je veux réserver une chambre pour ce week-end au Grand Hôtel Fleuve",
      previous: "",
      instructions: "",
      catalog: CATALOG,
      allowActions: true,
      loadDetails: mockLoadDetails,
      loadCatalogOffers: mockLoadCatalogOffers,
      fetchImpl: makeMockFetch("action", [HOTEL.id]),
    });

    expect(step1.interactiveMode).toBe("offers_carousel");
    expect(step1.offerGroup).toBe("room");
    expect(step1.offers?.length).toBe(2);
    expect(step1.offers?.every((o) => o.offer_group === "room")).toBe(true);
    expect(step1.offers?.[0]?.action_label).toBe("Choisir cette chambre");
    expect(step1.journey?.state).toBe("OFFERS_PRESENTED");
    expect(step1.prefilledData?.arrival).toBeTruthy();

    // Client clicks card button -> real state transition without repeating questions!
    const pickedId = step1.offers![0]!.id;
    const step2 = await groundedLiveReply({
      apiKey: "sk-test",
      message: "Choisir cette chambre",
      selectedOfferId: pickedId,
      journey: step1.journey,
      previous: step1.text,
      instructions: "",
      catalog: CATALOG,
      allowActions: true,
      loadDetails: mockLoadDetails,
      loadCatalogOffers: mockLoadCatalogOffers,
      fetchImpl: makeMockFetch("action", [HOTEL.id]),
    });

    expect(step2.interactiveMode).toBe("form");
    expect(step2.selectedOfferId).toBe(pickedId);
    expect(step2.journey?.state).toBe("FORM_IN_PROGRESS");
    expect(step2.prefilledData?.arrival).toBe(step1.prefilledData?.arrival);
  });

  it("Scénario 2 — Location d'une salle dans un hôtel (distincte des chambres)", async () => {
    expect(detectOfferGroupIntent("Je voudrais louer une salle de conférence pour un séminaire", "hotel")).toBe("space");

    const res = await groundedLiveReply({
      apiKey: "sk-test",
      message: "Je voudrais louer une salle de conférence au Grand Hôtel Fleuve pour 80 personnes",
      previous: "",
      instructions: "",
      catalog: CATALOG,
      allowActions: true,
      loadDetails: mockLoadDetails,
      loadCatalogOffers: mockLoadCatalogOffers,
      fetchImpl: makeMockFetch("action", [HOTEL.id]),
    });

    expect(res.interactiveMode).toBe("offers_carousel");
    expect(res.offerGroup).toBe("space");
    expect(res.offers?.length).toBe(1);
    expect(res.offers?.[0]?.name).toBe("Salle de conférence Congo");
    expect(res.offers?.[0]?.action_label).toBe("Réserver cet espace");
    expect(res.prefilledData?.guests).toBe(80);
  });

  it("Scénario 3 — Réservation d'une prestation dans un salon de beauté", async () => {
    const res = await groundedLiveReply({
      apiKey: "sk-test",
      message: "Je veux prendre rendez-vous chez Atelier Éclat demain à 15h",
      previous: "",
      instructions: "",
      catalog: CATALOG,
      allowActions: true,
      loadDetails: mockLoadDetails,
      loadCatalogOffers: mockLoadCatalogOffers,
      fetchImpl: makeMockFetch("action", [SALON.id]),
    });

    expect(res.interactiveMode).toBe("offers_carousel");
    expect(res.offers?.length).toBe(2);
    expect(res.offers?.[0]?.action_label).toBe("Réserver cette prestation");
    expect(res.prefilledData?.time).toBe("15:00");
  });

  it("Scénario 4 — Réservation d'un appartement meublé", async () => {
    const res = await groundedLiveReply({
      apiKey: "sk-test",
      message: "Je cherche à réserver un appartement meublé à la Résidence Palmier pour 3 personnes",
      previous: "",
      instructions: "",
      catalog: CATALOG,
      allowActions: true,
      loadDetails: mockLoadDetails,
      loadCatalogOffers: mockLoadCatalogOffers,
      fetchImpl: makeMockFetch("action", [APARTMENT.id]),
    });

    expect(res.interactiveMode).toBe("offers_carousel");
    expect(res.offers?.[0]?.action_label).toBe("Sélectionner ce logement");
    expect(res.prefilledData?.guests).toBe(3);
  });

  it("Scénario 5 — Commande multi-plats dans un restaurant", async () => {
    const res = await groundedLiveReply({
      apiKey: "sk-test",
      message: "Je veux commander des plats en livraison chez Exotic Lounge",
      previous: "",
      instructions: "",
      catalog: CATALOG,
      allowActions: true,
      loadDetails: mockLoadDetails,
      loadCatalogOffers: mockLoadCatalogOffers,
      fetchImpl: makeMockFetch("action", [RESTAURANT.id]),
    });

    expect(res.interactiveMode).toBe("offers_carousel");
    expect(res.offers?.length).toBe(2);
    expect(res.offers?.[0]?.action_label).toBe("Commander ce plat");
    expect(res.prefilledData?.mode).toBe("delivery");
  });

  it("Scénario 6 — Demande par note vocale avec pré-remplissage automatique (même moteur)", async () => {
    const res = await groundedLiveReply({
      apiKey: "sk-test",
      channel: "voice_note",
      message: "Bonjour, je voudrais réserver une chambre pour deux personnes samedi et dimanche au Grand Hôtel Fleuve",
      previous: "",
      instructions: "",
      catalog: CATALOG,
      allowActions: true,
      loadDetails: mockLoadDetails,
      loadCatalogOffers: mockLoadCatalogOffers,
      fetchImpl: makeMockFetch("action", [HOTEL.id]),
    });

    expect(res.journey?.channel).toBe("voice_note");
    expect(res.interactiveMode).toBe("offers_carousel");
    expect(res.prefilledData?.guests).toBe(2);
    expect(res.prefilledData?.arrival).toBeTruthy();
    expect(res.prefilledData?.departure).toBeTruthy();
    expect(res.formBusinessId).toBe(HOTEL.id);
  });

  it("Scénario 7 — Client fournit toutes les informations dès son premier message", async () => {
    const res = await groundedLiveReply({
      apiKey: "sk-test",
      message: "Bonjour, je m'appelle Aroman, je veux réserver la Chambre Deluxe au Grand Hôtel Fleuve du 2026-12-26 au 2026-12-28 pour 2 personnes, tel +243810001122",
      previous: "",
      instructions: "",
      catalog: CATALOG,
      allowActions: true,
      loadDetails: mockLoadDetails,
      loadCatalogOffers: mockLoadCatalogOffers,
      fetchImpl: makeMockFetch("action", [HOTEL.id]),
    });

    expect(res.interactiveMode).toBe("form");
    expect(res.selectedOfferId).toBe("aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1");
    expect(res.prefilledData?.customer_name).toBe("Aroman");
    expect(res.prefilledData?.arrival).toBe("2026-12-26");
    expect(res.prefilledData?.departure).toBe("2026-12-28");
    expect(res.prefilledData?.guests).toBe(2);
    expect(res.prefilledData?.contact).toBe("+243810001122");
  });

  it("Scénario 8 — Modification du choix en cours de parcours sans perdre les infos", () => {
    let j = initialJourney("whatsapp_text");
    j = transitionJourney(j, { type: "MESSAGE", text: "Je veux réserver du 2026-12-26 au 2026-12-28 pour 2 personnes", channel: "whatsapp_text" });
    j = transitionJourney(j, { type: "ESTABLISHMENT_FOUND", businessId: HOTEL.id, category: "hotel" });
    j = transitionJourney(j, { type: "OFFER_PICKED", offer: OFFERS_BY_BIZ[HOTEL.id]![0]! });
    expect(j.state).toBe("OFFER_SELECTED");

    j = transitionJourney(j, { type: "MESSAGE", text: "Finalement je veux changer pour une autre chambre", channel: "whatsapp_text" });
    expect(j.selected_offer_id).toBeNull();
    expect(j.state).toBe("ESTABLISHMENT_SELECTED");
    expect(j.prefilled_data.arrival).toBe("2026-12-26");
    expect(j.prefilled_data.guests).toBe(2);
  });

  it("Scénario 9 — Abandon puis reprise de la demande + Idempotence messageId", () => {
    let j = initialJourney("whatsapp_text");
    j = transitionJourney(j, { type: "MESSAGE", text: "Je veux une chambre demain", channel: "whatsapp_text", messageId: "msg_1" });
    const idempotent = transitionJourney(j, { type: "MESSAGE", text: "doublon ignoré", channel: "whatsapp_text", messageId: "msg_1" });
    expect(idempotent).toEqual(j);

    j = transitionJourney(j, { type: "ESTABLISHMENT_FOUND", businessId: HOTEL.id, category: "hotel" });
    j = transitionJourney(j, { type: "OFFER_PICKED", offer: OFFERS_BY_BIZ[HOTEL.id]![0]! });
    j = transitionJourney(j, { type: "ABANDON" });
    expect(j.state).toBe("ABANDONED");

    j = transitionJourney(j, { type: "MESSAGE", text: "Bonjour, je veux reprendre ma demande", channel: "whatsapp_text", messageId: "msg_2" });
    expect(j.state).toBe("OFFER_SELECTED");
    expect(j.selected_offer_id).toBe(OFFERS_BY_BIZ[HOTEL.id]![0]!.id);
  });

  it("Scénario 10 — Aucune offre disponible (jamais de carrousel vide, état UNAVAILABLE)", async () => {
    const res = await groundedLiveReply({
      apiKey: "sk-test",
      message: "Je veux réserver une chambre au Grand Hôtel Fleuve",
      previous: "",
      instructions: "",
      catalog: CATALOG,
      allowActions: true,
      loadDetails: mockLoadDetails,
      loadCatalogOffers: async () => [],
      fetchImpl: makeMockFetch("action", [HOTEL.id]),
    });

    expect(res.interactiveMode).toBe("none");
    expect(res.offers).toEqual([]);
    expect(res.journey?.state).toBe("UNAVAILABLE");
    expect(res.text).toMatch(/aucun/i);
  });

  it("Form Builder — Schémas par défaut cohérents par domaine", () => {
    expect(defaultFormSchemaForCategory(HOTEL.id, "hotel", "room").sections.length).toBeGreaterThanOrEqual(2);
    expect(defaultFormSchemaForCategory(HOTEL.id, "hotel", "space").title).toMatch(/espace|salle/i);
    expect(defaultFormSchemaForCategory(SALON.id, "beauty").sections.length).toBeGreaterThanOrEqual(1);
    expect(buildOfferActionLabel(OFFERS_BY_BIZ[HOTEL.id]![2]!)).toBe("Réserver cet espace");
    expect(extractPrefilledData("Demain à 19h30 pour 4 personnes").guests).toBe(4);
  });
});
