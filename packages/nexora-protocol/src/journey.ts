export const JOURNEY_STATES = [
  "DISCOVERY",
  "ESTABLISHMENT_SELECTED",
  "OFFERS_PRESENTED",
  "OFFER_SELECTED",
  "FORM_IN_PROGRESS",
  "FORM_COMPLETED",
  "SUMMARY_PENDING",
  "AWAITING_CONFIRMATION",
  "PAYMENT_PENDING",
  "COMPLETED",
  "CANCELLED",
  "ABANDONED",
  "UNAVAILABLE",
  "HUMAN_HANDOFF",
] as const;

export type JourneyState = (typeof JOURNEY_STATES)[number];

export type CommunicationChannel = "whatsapp_text" | "voice_note" | "voice_call" | "web_app";

export type OfferGroup = "room" | "space" | "menu" | "listing" | "service" | "";

export type OfferOptionKind = "included" | "extra" | "variant" | "side";
export type OptionPricingMode = "fixed" | "per_night" | "per_guest_night" | "per_guest" | "per_item";

export type OfferOption = {
  id: string;
  name: string;
  description?: string;
  kind: OfferOptionKind;
  price_cents: number;
  pricing_mode: OptionPricingMode;
  required?: boolean;
  min_qty?: number;
  max_qty?: number;
  icon?: string;
};

export type OfferAttributes = {
  surface_m2?: number;
  view?: string;
  rooms_count?: number;
  has_ac?: boolean;
  has_wifi?: boolean;
  has_pool?: boolean;
  has_breakfast?: boolean;
  has_kitchen?: boolean;
  has_parking?: boolean;
  has_balcony?: boolean;
  has_tv?: boolean;
  has_generator?: boolean;
  has_security?: boolean;
  pets_allowed?: boolean;
  prep_minutes?: number;
  spicy_level?: string;
};

export const STANDARD_AMENITIES: { key: keyof OfferAttributes; label: string; domains: string[] }[] = [
  { key: "has_ac", label: "Climatisation", domains: ["hotel", "apartment"] },
  { key: "has_wifi", label: "Wi-Fi", domains: ["hotel", "apartment", "beauty", "restaurant"] },
  { key: "has_pool", label: "Piscine", domains: ["hotel", "apartment"] },
  { key: "has_breakfast", label: "Petit déjeuner", domains: ["hotel"] },
  { key: "has_kitchen", label: "Cuisine équipée", domains: ["apartment"] },
  { key: "has_parking", label: "Parking", domains: ["hotel", "apartment", "restaurant", "beauty"] },
  { key: "has_balcony", label: "Balcon / Terrasse", domains: ["hotel", "apartment"] },
  { key: "has_tv", label: "TV écran plat", domains: ["hotel", "apartment"] },
  { key: "has_generator", label: "Groupe électrogène", domains: ["hotel", "apartment"] },
  { key: "has_security", label: "Sécurité 24h/24", domains: ["hotel", "apartment"] },
];

export type UnifiedCatalogOffer = {
  id: string;
  offer_kind: "menu_item" | "room_type" | "hotel_space" | "listing" | "beauty_service";
  offer_group: OfferGroup;
  subcategory?: string;
  name: string;
  category: string;
  description: string;
  image_path: string;
  gallery_paths?: string[];
  price_cents: number;
  weekly_cents?: number | null;
  deposit_cents?: number | null;
  max_price_cents?: number | null;
  price_unit: string;
  capacity?: number | null;
  beds?: string;
  bedrooms?: number | null;
  bathrooms?: number | null;
  duration_minutes?: number | null;
  space_type?: string;
  amenities?: string[];
  structured_attributes?: OfferAttributes;
  offer_options?: OfferOption[];
  conditions?: string;
  available: boolean;
};

export type SelectedOptionInput = {
  id: string;
  quantity?: number;
};

export type PriceLine = {
  label: string;
  detail?: string;
  amount_cents: number;
};

export type PricingBreakdown = {
  base_cents: number;
  options_cents: number;
  total_cents: number;
  lines: PriceLine[];
};

/**
 * Calcule le détail ligne par ligne d'une réservation ou d'une commande (miroir exact de nexora_compute_options_cents en SQL).
 */
export function calculateBookingPrice(input: {
  offer: Pick<UnifiedCatalogOffer, "name" | "price_cents" | "price_unit" | "offer_options">;
  nights?: number;
  guests?: number;
  quantity?: number;
  selectedOptions?: SelectedOptionInput[];
}): PricingBreakdown {
  const nights = Math.max(Math.round(input.nights ?? 1), 1);
  const guests = Math.max(Math.round(input.guests ?? 1), 1);
  const quantity = Math.max(Math.round(input.quantity ?? 1), 1);
  const isNightly = input.offer.price_unit === "night";
  const baseUnits = isNightly ? nights : quantity;
  const baseCents = Math.max(0, input.offer.price_cents) * baseUnits;
  const lines: PriceLine[] = [
    {
      label: isNightly
        ? `${input.offer.name} (${nights} nuit${nights > 1 ? "s" : ""})`
        : quantity > 1
          ? `${input.offer.name} (×${quantity})`
          : input.offer.name,
      amount_cents: baseCents,
    },
  ];

  const catalogOpts = Array.isArray(input.offer.offer_options) ? input.offer.offer_options : [];
  let optionsCents = 0;

  for (const sel of input.selectedOptions ?? []) {
    const opt = catalogOpts.find((o) => o.id === sel.id);
    if (!opt) continue;
    const qty = Math.max(Math.round(sel.quantity ?? 1), 1);
    if (opt.kind === "included") {
      lines.push({ label: `${opt.name} (inclus)`, amount_cents: 0 });
      continue;
    }
    const unit = Math.max(0, opt.price_cents);
    let lineCents = unit * qty;
    let detail = qty > 1 ? `×${qty}` : undefined;
    if (opt.pricing_mode === "per_night") {
      lineCents = unit * nights * qty;
      detail = `${nights} nuit${nights > 1 ? "s" : ""}`;
    } else if (opt.pricing_mode === "per_guest_night") {
      lineCents = unit * guests * nights * qty;
      detail = `${guests} pers. × ${nights} nuit${nights > 1 ? "s" : ""}`;
    } else if (opt.pricing_mode === "per_guest") {
      lineCents = unit * guests * qty;
      detail = `${guests} pers.`;
    } else if (opt.pricing_mode === "per_item" && quantity > 1) {
      lineCents = unit * quantity * qty;
      detail = `×${quantity * qty}`;
    }
    optionsCents += lineCents;
    lines.push({
      label: detail ? `${opt.name} (${detail})` : opt.name,
      amount_cents: lineCents,
    });
  }

  return {
    base_cents: baseCents,
    options_cents: optionsCents,
    total_cents: baseCents + optionsCents,
    lines,
  };
}

export type FormFieldType =
  | "text"
  | "number"
  | "date"
  | "time"
  | "select"
  | "multiselect"
  | "checkbox"
  | "textarea"
  | "phone"
  | "email";

export type FormFieldCondition = {
  field_key: string;
  equals: string;
};

export type FormField = {
  id: string;
  key: string;
  label: string;
  type: FormFieldType;
  required: boolean;
  enabled: boolean;
  placeholder?: string;
  options?: string[];
  min?: number;
  max?: number;
  show_if?: FormFieldCondition | null;
};

export type FormSection = {
  id: string;
  title: string;
  description?: string;
  fields: FormField[];
};

export type FormSchema = {
  id?: string;
  business_id: string;
  scope: "business" | "offer_group" | "offer";
  offer_group: OfferGroup;
  offer_id: string | null;
  title: string;
  description: string;
  sections: FormSection[];
  payment_policy: "pay_at_establishment" | "pay_on_arrival" | "pay_on_delivery" | "fixed_deposit" | "percent_deposit" | "full";
  deposit_amount_cents: number;
  deposit_percent: number;
  mobile_money_operators: string[];
  enabled: boolean;
};

export type JourneyPrefill = {
  customer_name?: string;
  contact?: string;
  date?: string;
  time?: string;
  arrival?: string;
  departure?: string;
  guests?: number;
  adults?: number;
  children?: number;
  notes?: string;
  mode?: "dine_in" | "pickup" | "delivery";
};

export type JourneySnapshot = {
  id?: string;
  conversation_id?: string;
  customer_wa_id?: string;
  channel: CommunicationChannel;
  state: JourneyState;
  requested_category: string;
  requested_operation: string;
  business_id: string | null;
  offer_group: OfferGroup;
  selected_offer_id: string | null;
  selected_offer_name: string;
  selected_offer_price_cents: number | null;
  prefilled_data: JourneyPrefill;
  last_message_id?: string;
};

export const MOBILE_MONEY_OPERATORS = [
  { id: "mpesa", label: "M-Pesa (Vodacom)", countries: ["CD", "KE", "TZ"], ussd: "*1122#" },
  { id: "airtel_money", label: "Airtel Money", countries: ["CD", "CG", "UG", "KE", "GA"], ussd: "*501#" },
  { id: "orange_money", label: "Orange Money", countries: ["CD", "CI", "SN", "CM", "ML"], ussd: "*144#" },
  { id: "afrimoney", label: "Afrimoney", countries: ["CD", "AO", "GM", "SL"], ussd: "*111#" },
  { id: "mtn_momo", label: "MTN MoMo", countries: ["CG", "CI", "CM", "UG", "RW", "BJ"], ussd: "*126#" },
] as const;

/**
 * Niveau 1 — Instructions fondamentales NEXORA (immuables, jamais surchargeables).
 */
export const NEXORA_LEVEL_1_CORE = [
  "Tu es NEXORA, l'assistant commercial et de réservation intelligent des établissements partenaires.",
  "Règles fondamentales (priorité absolue, non surchargeables) :",
  "1. Utilise exclusivement les établissements actifs/approuvés, offres, tarifs et disponibilités transmis dans le contexte.",
  "2. Ne confirme jamais une réservation, une commande ou un paiement sans confirmation serveur enregistrée.",
  "3. Principe d'orientation : le client choisit d'abord son offre (chambre, salle, prestation, logement ou plat), puis le formulaire adapté collecte les informations manquantes.",
  "4. Interdiction absolue des boucles : ne redemande jamais une information déjà fournie par le client (texte, note vocale ou sélection précédente).",
  "5. Format WhatsApp : écris *mot* avec un seul astérisque pour le gras, jamais **mot** ni de titres Markdown.",
  "6. Réponds de façon chaleureuse, fluide, concise et orientée action (2 à 4 phrases maximum quand un carrousel ou un formulaire accompagne le message).",
].join("\n");

export type LayeredInstructionInput = {
  // Niveau 2 : Configuration métier de l'établissement (depuis le dashboard)
  business?: {
    name: string;
    category: string;
    city?: string;
    commune?: string;
    guidance?: string;
    knowledge?: string[];
  } | null;
  // Niveau 3 : Configuration du parcours / formulaire (depuis le Form Builder)
  journeyConfig?: {
    formTitle?: string;
    requiredFields?: string[];
    paymentPolicy?: string;
    hasOffers?: boolean;
    offerCount?: number;
  } | null;
  // Niveau 4 : Contexte conversationnel persisté (machine à états)
  session?: JourneySnapshot | null;
  // Consigne opérateur globale (dashboard admin) — subordonnée au Niveau 1
  adminPolicy?: string;
};

/**
 * Composeur unique et hiérarchique des instructions IA (4 niveaux).
 * Remplace les multiples concaténations concurrentes du code historique.
 */
export function buildLayeredInstructions(input: LayeredInstructionInput): string {
  const blocks: string[] = [
    "=== NIVEAU 1 — INSTRUCTIONS FONDAMENTALES NEXORA ===",
    NEXORA_LEVEL_1_CORE,
  ];

  if (input.adminPolicy?.trim()) {
    blocks.push("Directives plateforme (subordonnées au Niveau 1) :\n" + input.adminPolicy.trim().slice(0, 2000));
  }

  if (input.business) {
    const b = input.business;
    const place = [b.commune, b.city].filter(Boolean).join(", ");
    const lines = [
      "=== NIVEAU 2 — CONFIGURATION DE L'ÉTABLISSEMENT ===",
      `Établissement actif : ${b.name} (${b.category}${place ? ` · ${place}` : ""}).`,
    ];
    if (b.guidance?.trim()) lines.push("Règles de l'établissement :\n" + b.guidance.trim().slice(0, 2500));
    if (b.knowledge && b.knowledge.length > 0) {
      lines.push("Base de connaissances publiée :\n" + b.knowledge.slice(0, 6).join("\n---\n").slice(0, 3500));
    }
    blocks.push(lines.join("\n"));
  }

  if (input.journeyConfig) {
    const j = input.journeyConfig;
    const lines = ["=== NIVEAU 3 — CONFIGURATION DU PARCOURS CLIENT ==="];
    if (j.formTitle) lines.push(`Formulaire actif : ${j.formTitle}.`);
    if (j.requiredFields && j.requiredFields.length > 0) {
      lines.push(`Champs obligatoires du formulaire : ${j.requiredFields.join(", ")}.`);
    }
    if (j.paymentPolicy) {
      lines.push(`Politique de règlement : ${j.paymentPolicy}.`);
    }
    if (j.hasOffers === false) {
      lines.push("Aucune offre publiée actuellement : informe clairement le client sans jamais inventer ni afficher de carrousel vide.");
    } else if (typeof j.offerCount === "number" && j.offerCount > 0) {
      lines.push(`${j.offerCount} offre(s) active(s) présentable(s) en carrousel ou sur la page interactive.`);
    }
    blocks.push(lines.join("\n"));
  }

  if (input.session) {
    const s = input.session;
    const lines = [
      "=== NIVEAU 4 — CONTEXTE CONVERSATIONNEL ACTUEL ===",
      `Canal : ${s.channel} | État : ${s.state}.`,
    ];
    if (s.selected_offer_name) {
      lines.push(`Offre déjà choisie (NE PAS REDEMANDER) : ${s.selected_offer_name}.`);
    }
    const known = Object.entries(s.prefilled_data ?? {})
      .filter(([, v]) => v !== undefined && v !== null && String(v).trim() !== "")
      .map(([k, v]) => `${k}=${v}`);
    if (known.length > 0) {
      lines.push(`Informations déjà communiquées par le client (NE PAS REDEMANDER) : ${known.join(", ")}.`);
    }
    blocks.push(lines.join("\n"));
  }

  return blocks.join("\n\n");
}

/**
 * Libellé explicite du bouton d'action d'une carte carrousel selon le type d'offre.
 */
export function buildOfferActionLabel(offer: Pick<UnifiedCatalogOffer, "offer_kind" | "offer_group">): string {
  switch (offer.offer_kind) {
    case "room_type":
      return "Choisir cette chambre";
    case "hotel_space":
      return "Réserver cet espace";
    case "beauty_service":
      return "Réserver cette prestation";
    case "menu_item":
      return "Commander ce plat";
    case "listing":
      return "Sélectionner ce logement";
    default:
      return "Choisir cette offre";
  }
}

export function encodeOfferSelectionId(offerId: string): string {
  return `offer_${offerId}`;
}

export function decodeOfferSelectionId(raw: string): string | null {
  const dashed = raw.match(/offer_([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})/i);
  if (dashed?.[1]) return dashed[1].toLowerCase();
  const compact = raw.match(/offer([0-9a-f]{32})/i);
  if (compact?.[1]) {
    const h = compact[1].toLowerCase();
    return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20, 32)}`;
  }
  return null;
}

/**
 * Détecte si le client cherche spécifiquement une chambre ou une salle/espace dans un hôtel.
 */
export function detectOfferGroupIntent(message: string, businessCategory: string): OfferGroup {
  const low = normalize(message);
  if (businessCategory === "hotel") {
    if (/\b(salle|conference|reunion|reception|evenement|banquet|piscine|seminaire|mariage|espace|fete)\b/.test(low)) {
      return "space";
    }
    if (/\b(chambre|suite|nuit|nuitee|dormir|sejour|deluxe|standard|superieure|presidentielle|lit)\b/.test(low)) {
      return "room";
    }
    return "room";
  }
  if (businessCategory === "restaurant") return "menu";
  if (businessCategory === "apartment") return "listing";
  if (businessCategory === "beauty") return "service";
  return "";
}

/**
 * Extrait les informations structurées déjà mentionnées dans un message texte ou une note vocale
 * pour pré-remplir le formulaire et empêcher l'agent de reposer les mêmes questions.
 */
export function extractPrefilledData(message: string, now = new Date()): JourneyPrefill {
  const out: JourneyPrefill = {};
  const text = message.trim();
  const low = normalize(text);

  // Nombre de personnes / adultes (ne jamais confondre "pour une autre chambre" avec 1 personne)
  const guestsMatch = low.match(/\b(\d{1,3})\s*(personnes?|pers|adultes?|couverts?|invites?|participants?|places?|gens)\b/)
    ?? low.match(/\bpour\s+(deux|trois|quatre|cinq|six|sept|huit|neuf|dix|\d{1,3})\b(?!\s*(?:autre|chambre|salle|table|nuit|nuits|prestation|date|logement|appartement|plat|jours?|semaines?))/);
  if (guestsMatch) {
    const wordMap: Record<string, number> = {
      deux: 2, trois: 3, quatre: 4, cinq: 5, six: 6, sept: 7, huit: 8, neuf: 9, dix: 10,
    };
    const parsed = wordMap[guestsMatch[1]] ?? Number.parseInt(guestsMatch[1], 10);
    if (Number.isFinite(parsed) && parsed >= 1 && parsed <= 500) {
      out.guests = parsed;
      out.adults = parsed;
    }
  }

  // Heure (ex: 19h30, 14h, 18:00)
  const timeMatch = low.match(/\b([01]?\d|2[0-3])\s*(?:h|:)\s*([0-5]\d)?\b/);
  if (timeMatch) {
    const hh = timeMatch[1].padStart(2, "0");
    const mm = (timeMatch[2] ?? "00").padStart(2, "0");
    out.time = `${hh}:${mm}`;
  }

  // Dates ISO explicites (YYYY-MM-DD) ou JJ/MM/AAAA
  const isoDates = [...text.matchAll(/\b(20\d{2}-\d{2}-\d{2})\b/g)].map((m) => m[1]);
  const frDates = [...text.matchAll(/\b(\d{1,2})\/(\d{1,2})(?:\/(20\d{2}))?\b/g)].map((m) => {
    const yr = m[3] ?? String(now.getFullYear());
    return `${yr}-${m[2].padStart(2, "0")}-${m[1].padStart(2, "0")}`;
  });
  const allDates = [...isoDates, ...frDates];
  if (allDates.length >= 2) {
    out.arrival = allDates[0];
    out.departure = allDates[1];
    out.date = allDates[0];
  } else if (allDates.length === 1) {
    out.date = allDates[0];
    out.arrival = allDates[0];
  } else {
    // Dates relatives courantes ("demain", "ce week-end", "samedi et dimanche")
    if (/\b(ce\s*week-?end|samedi\s+et\s+dimanche)\b/.test(low)) {
      const sat = nextWeekday(now, 6);
      const mon = addDays(sat, 2);
      out.arrival = toIsoDate(sat);
      out.departure = toIsoDate(mon);
      out.date = out.arrival;
    } else if (/\bdemain\b/.test(low)) {
      const tom = addDays(now, 1);
      out.date = toIsoDate(tom);
      out.arrival = out.date;
      out.departure = toIsoDate(addDays(tom, 1));
    } else if (/\baujourd'?hui\b|\bce soir\b/.test(low)) {
      out.date = toIsoDate(now);
      out.arrival = out.date;
    }
  }

  // Téléphone éventuel (en excluant les dates ISO / FR)
  const textWithoutDates = text
    .replace(/\b20\d{2}-\d{2}-\d{2}\b/g, " ")
    .replace(/\b\d{1,2}\/\d{1,2}(?:\/20\d{2})?\b/g, " ");
  const phoneMatch = textWithoutDates.match(/(\+\d[\d\s-]{7,15}\d|\b0\d[\d\s-]{7,13}\d\b)/);
  if (phoneMatch) {
    out.contact = phoneMatch[1].replace(/[^\d+]/g, "");
  }

  // Nom explicite ("je m'appelle ...", "mon nom est ...")
  const nameMatch = text.match(/(?:je m['’]appelle|mon nom est|au nom de)\s+([A-Za-zÀ-ÿ][A-Za-zÀ-ÿ'\-\s]{1,40})/i);
  if (nameMatch) {
    out.customer_name = nameMatch[1].trim().replace(/[.,;!?].*$/, "").trim();
  }

  // Mode de commande restaurant
  if (/\b(livraison|livrer|chez moi|a domicile)\b/.test(low)) out.mode = "delivery";
  else if (/\b(emporter|recuperer|retrait|take\s*away)\b/.test(low)) out.mode = "pickup";
  else if (/\b(sur place|au restaurant)\b/.test(low)) out.mode = "dine_in";

  return out;
}

export type JourneyEvent =
  | { type: "MESSAGE"; text: string; channel: CommunicationChannel; messageId?: string }
  | { type: "ESTABLISHMENT_FOUND"; businessId: string; category: string }
  | { type: "OFFERS_LOADED"; offers: UnifiedCatalogOffer[]; offerGroup: OfferGroup }
  | { type: "OFFER_PICKED"; offer: UnifiedCatalogOffer }
  | { type: "FORM_OPENED" }
  | { type: "FORM_SUBMITTED"; paymentRequired: boolean }
  | { type: "PAYMENT_CONFIRMED" }
  | { type: "CHANGE_CHOICE" }
  | { type: "CANCEL" }
  | { type: "ABANDON" }
  | { type: "HANDOFF" };

export function initialJourney(channel: CommunicationChannel = "whatsapp_text"): JourneySnapshot {
  return {
    channel,
    state: "DISCOVERY",
    requested_category: "",
    requested_operation: "",
    business_id: null,
    offer_group: "",
    selected_offer_id: null,
    selected_offer_name: "",
    selected_offer_price_cents: null,
    prefilled_data: {},
  };
}

/**
 * Transition déterministe de la machine à états NEXORA (sans boucles).
 */
export function transitionJourney(current: JourneySnapshot, event: JourneyEvent, now = new Date()): JourneySnapshot {
  const next: JourneySnapshot = {
    ...current,
    prefilled_data: { ...current.prefilled_data },
  };

  if (event.type === "MESSAGE") {
    // Idempotence sur message déjà traité
    if (event.messageId && current.last_message_id === event.messageId) return current;
    next.channel = event.channel;
    if (event.messageId) next.last_message_id = event.messageId;
    const low = normalize(event.text);

    // Détection annulation / changement d'avis / transfert humain
    if (/\b(annuler|annule|laisser tomber|stop|j'annule)\b/.test(low)) {
      next.state = "CANCELLED";
      return next;
    }
    if (/\b(parler a un humain|conseiller|agent humain|responsable|gerant)\b/.test(low)) {
      next.state = "HUMAN_HANDOFF";
      return next;
    }
    if (/\b(changer|autre chambre|autre salle|autre prestation|modifier mon choix|finalement|plutot)\b/.test(low)) {
      next.selected_offer_id = null;
      next.selected_offer_name = "";
      next.selected_offer_price_cents = null;
      next.state = next.business_id ? "ESTABLISHMENT_SELECTED" : "DISCOVERY";
    }
    // Reprise après abandon/annulation
    if ((current.state === "ABANDONED" || current.state === "CANCELLED") && /\b(reprendre|continuer|finaliser|je reviens)\b/.test(low)) {
      next.state = next.selected_offer_id ? "OFFER_SELECTED" : next.business_id ? "OFFERS_PRESENTED" : "DISCOVERY";
    }

    // Fusion des nouvelles informations extraites (sans écraser les infos déjà connues par du vide)
    const extracted = extractPrefilledData(event.text, now);
    next.prefilled_data = { ...next.prefilled_data, ...extracted };

    // Détection de catégorie / opération si encore en découverte
    // Food/order before hotel — "commander une pizza" must not stay stuck on a prior hotel.
    if (/\b(restaurant|manger|plat|menu|repas|commander|commande|table|diner|dejeuner|pizza|sushi|burger|brochette|grillade|emporter|livraison)\b/.test(low)) {
      if (next.requested_category && next.requested_category !== "restaurant" && next.business_id) {
        next.business_id = null;
        next.selected_offer_id = null;
        next.selected_offer_name = "";
        next.selected_offer_price_cents = null;
        next.offer_group = "";
        next.state = "DISCOVERY";
      }
      next.requested_category = "restaurant";
    } else if (/\b(hotel|chambre|suite|salle de conference|salle de reception|reception)\b/.test(low)) {
      next.requested_category = "hotel";
    } else if (/\b(coiff|salon|beaute|manucure|pedicure|tresse|brushing|maquillage|barbier)\b/.test(low)) {
      next.requested_category = "beauty";
    } else if (/\b(appartement|meuble|studio|villa|logement)\b/.test(low)) {
      next.requested_category = "apartment";
    }

    if (/\b(commander|commande|livraison|plat|repas|pizza)\b/.test(low)) next.requested_operation = "order";
    else if (/\b(louer|location|appartement|studio|villa)\b/.test(low)) next.requested_operation = "rental";
    else if (/\b(rendez-vous|rdv|coiff|manucure|soin)\b/.test(low)) next.requested_operation = "appointment";
    else if (/\b(reserver|reservation|chambre|table)\b/.test(low)) next.requested_operation = "reservation";

    return next;
  }

  if (event.type === "ESTABLISHMENT_FOUND") {
    const changedBusiness = next.business_id && next.business_id !== event.businessId;
    next.business_id = event.businessId;
    next.requested_category = event.category;
    if (changedBusiness) {
      next.selected_offer_id = null;
      next.selected_offer_name = "";
      next.selected_offer_price_cents = null;
    }
    if (!next.selected_offer_id) next.state = "ESTABLISHMENT_SELECTED";
    return next;
  }

  if (event.type === "OFFERS_LOADED") {
    next.offer_group = event.offerGroup;
    if (event.offers.length === 0) {
      next.state = "UNAVAILABLE";
      return next;
    }
    if (!next.selected_offer_id) {
      next.state = "OFFERS_PRESENTED";
    }
    return next;
  }

  if (event.type === "OFFER_PICKED") {
    next.selected_offer_id = event.offer.id;
    next.selected_offer_name = event.offer.name;
    next.selected_offer_price_cents = event.offer.price_cents;
    next.offer_group = event.offer.offer_group;
    next.state = "OFFER_SELECTED";
    return next;
  }

  if (event.type === "FORM_OPENED") {
    next.state = "FORM_IN_PROGRESS";
    return next;
  }

  if (event.type === "FORM_SUBMITTED") {
    next.state = event.paymentRequired ? "PAYMENT_PENDING" : "AWAITING_CONFIRMATION";
    return next;
  }

  if (event.type === "PAYMENT_CONFIRMED") {
    next.state = "COMPLETED";
    return next;
  }

  if (event.type === "CHANGE_CHOICE") {
    next.selected_offer_id = null;
    next.selected_offer_name = "";
    next.selected_offer_price_cents = null;
    next.state = next.business_id ? "OFFERS_PRESENTED" : "DISCOVERY";
    return next;
  }

  if (event.type === "CANCEL") {
    next.state = "CANCELLED";
    return next;
  }
  if (event.type === "ABANDON") {
    next.state = "ABANDONED";
    return next;
  }
  if (event.type === "HANDOFF") {
    next.state = "HUMAN_HANDOFF";
    return next;
  }

  return next;
}

/**
 * Schéma de formulaire par défaut généré intelligemment selon le domaine d'activité.
 * Modifiable entièrement depuis le Form Builder du dashboard.
 */
export function defaultFormSchemaForCategory(businessId: string, category: string, offerGroup: OfferGroup = ""): FormSchema {
  const base: Omit<FormSchema, "title" | "description" | "sections"> = {
    business_id: businessId,
    scope: offerGroup ? "offer_group" : "business",
    offer_group: offerGroup,
    offer_id: null,
    payment_policy: "pay_at_establishment",
    deposit_amount_cents: 0,
    deposit_percent: 0,
    mobile_money_operators: ["mpesa", "airtel_money", "orange_money", "afrimoney"],
    enabled: true,
  };

  if (category === "hotel" && offerGroup === "space") {
    return {
      ...base,
      title: "Réservation d'espace ou salle",
      description: "Précisez les détails de votre événement pour préparer l'espace.",
      sections: [
        {
          id: "sec_event",
          title: "Détails de l'événement",
          fields: [
            { id: "f_event_type", key: "event_type", label: "Type d'événement", type: "select", required: true, enabled: true, options: ["Conférence", "Réunion", "Réception / Mariage", "Séminaire", "Événement privé"] },
            { id: "f_equipment", key: "equipment", label: "Équipements souhaités", type: "multiselect", required: false, enabled: true, options: ["Projecteur & écran", "Sonorisation & micros", "Pause café / Traiteur", "Wi-Fi dédié"] },
          ],
        },
        {
          id: "sec_contact",
          title: "Coordonnées organisateur",
          fields: [
            { id: "f_company", key: "company", label: "Organisation / Entreprise", type: "text", required: false, enabled: true, placeholder: "Optionnel" },
            { id: "f_email", key: "email", label: "Adresse e-mail", type: "email", required: false, enabled: true, placeholder: "contact@entreprise.com" },
          ],
        },
      ],
    };
  }

  if (category === "hotel") {
    return {
      ...base,
      title: "Réservation de séjour hôtelier",
      description: "Complétez les informations de votre séjour.",
      sections: [
        {
          id: "sec_stay",
          title: "Informations sur le séjour",
          fields: [
            { id: "f_adults", key: "adults", label: "Nombre d'adultes", type: "number", required: true, enabled: true, min: 1, max: 12 },
            { id: "f_children", key: "children", label: "Nombre d'enfants", type: "number", required: false, enabled: true, min: 0, max: 10 },
            { id: "f_breakfast", key: "breakfast", label: "Inclure le petit-déjeuner", type: "checkbox", required: false, enabled: true },
            { id: "f_airport", key: "airport_pickup", label: "Navette aéroport souhaitée", type: "checkbox", required: false, enabled: true },
          ],
        },
        {
          id: "sec_guest",
          title: "Informations personnelles",
          fields: [
            { id: "f_email", key: "email", label: "Adresse e-mail", type: "email", required: false, enabled: true, placeholder: "vous@exemple.com" },
            { id: "f_arrival_time", key: "arrival_time", label: "Heure d'arrivée estimée", type: "time", required: false, enabled: true },
          ],
        },
      ],
    };
  }

  if (category === "apartment") {
    return {
      ...base,
      title: "Réservation de logement meublé",
      description: "Renseignez les détails de votre séjour.",
      sections: [
        {
          id: "sec_apt",
          title: "Détails du séjour",
          fields: [
            { id: "f_occupants", key: "occupants", label: "Nombre d'occupants", type: "number", required: true, enabled: true, min: 1, max: 20 },
            { id: "f_reason", key: "stay_reason", label: "Motif du séjour", type: "select", required: false, enabled: true, options: ["Professionnel", "Vacances / Famille", "Transition", "Autre"] },
            { id: "f_email", key: "email", label: "Adresse e-mail", type: "email", required: false, enabled: true },
          ],
        },
      ],
    };
  }

  if (category === "beauty") {
    return {
      ...base,
      title: "Prise de rendez-vous salon",
      description: "Précisez vos préférences pour votre prestation.",
      sections: [
        {
          id: "sec_beauty",
          title: "Préférences de soin",
          fields: [
            { id: "f_hair_type", key: "preferences", label: "Préférences ou précisions", type: "textarea", required: false, enabled: true, placeholder: "Longueur, style souhaité, sensibilités du cuir chevelu…" },
            { id: "f_first_visit", key: "first_visit", label: "C'est ma première visite", type: "checkbox", required: false, enabled: true },
          ],
        },
      ],
    };
  }

  return {
    ...base,
    title: "Demande restaurant",
    description: "Complétez vos informations pour finaliser votre réservation ou commande.",
    sections: [
      {
        id: "sec_resto",
        title: "Préférences & livraison",
        fields: [
          { id: "f_delivery_address", key: "delivery_address", label: "Adresse de livraison", type: "text", required: false, enabled: true, placeholder: "Commune, avenue, numéro & repère", show_if: { field_key: "mode", equals: "delivery" } },
          { id: "f_allergies", key: "allergies", label: "Allergies ou préférences alimentaires", type: "text", required: false, enabled: true, placeholder: "Sans piment, végétarien, etc." },
        ],
      },
    ],
  };
}

function normalize(value: string): string {
  return value.toLowerCase().normalize("NFD").replace(/\p{Diacritic}/gu, "");
}

function nextWeekday(base: Date, weekday: number): Date {
  const d = new Date(base.getFullYear(), base.getMonth(), base.getDate());
  const diff = (weekday - d.getDay() + 7) % 7 || 7;
  d.setDate(d.getDate() + diff);
  return d;
}

function addDays(base: Date, days: number): Date {
  const d = new Date(base.getFullYear(), base.getMonth(), base.getDate());
  d.setDate(d.getDate() + days);
  return d;
}

function toIsoDate(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}
