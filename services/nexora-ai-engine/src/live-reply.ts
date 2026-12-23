import {
  completeConversation,
  type ApprovedEstablishment,
} from "../../../packages/nexora-protocol/src/conversation.ts";
import {
  buildLayeredInstructions,
  buildOfferActionLabel,
  decodeOfferSelectionId,
  detectOfferGroupIntent,
  extractPrefilledData,
  initialJourney,
  transitionJourney,
  type CommunicationChannel,
  type JourneyPrefill,
  type JourneySnapshot,
  type OfferGroup,
  type UnifiedCatalogOffer,
} from "../../../packages/nexora-protocol/src/journey.ts";
import type { ChannelActionPlan } from "../../../packages/nexora-protocol/src/tools.ts";

const rpcForCategory: Record<string, string> = {
  restaurant: "get_public_menu", hotel: "get_public_room_types",
  apartment: "get_public_listings", beauty: "get_public_services",
};
const policy = {
  none: "Je n’ai pas encore trouvé d’adresse qui corresponde. On peut essayer un autre quartier ou un autre type d’établissement.",
  availability: "Je peux vous présenter les offres publiées par l’établissement, mais je ne peux pas confirmer un créneau sans validation.",
} as const;
const money = new Intl.NumberFormat("fr-FR", { style: "currency", currency: "USD" });

type Turn = { role: string; body: string };

function normalize(value: string) {
  return value.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
}

function editDistance(a: string, b: string) {
  const row = Array.from({ length: b.length + 1 }, (_, index) => index);
  for (let i = 1; i <= a.length; i++) {
    let diagonal = row[0]!;
    row[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const above = row[j]!;
      row[j] = Math.min(row[j]! + 1, row[j - 1]! + 1, diagonal + (a[i - 1] === b[j - 1] ? 0 : 1));
      diagonal = above;
    }
  }
  return row[b.length]!;
}

function findBusinessMentions(message: string, catalog: ApprovedEstablishment[]) {
  const normalized = normalize(message);
  const messageTokens = normalized.split(/[^\p{L}\p{N}]+/u).filter(Boolean);
  return catalog.filter((business) => {
    const name = normalize(business.name).replace(/[^\p{L}\p{N}]+/gu, " ").trim();
    if (!name) return false;
    if (normalized.includes(name)) return true;
    const nameTokens = name.split(/\s+/).filter((token) => token.length >= 4);
    if (nameTokens.length === 0) return false;
    let exact = 0;
    let matched = 0;
    for (const token of nameTokens) {
      if (messageTokens.includes(token)) {
        exact++;
        matched++;
        continue;
      }
      const threshold = token.length >= 9 ? 2 : 1;
      if (messageTokens.some((candidate) => candidate.length >= 4 && editDistance(token, candidate) <= threshold)) matched++;
    }
    return matched === nameTokens.length && (nameTokens.length === 1 ? exact === 1 : exact >= 1);
  });
}

function suggestedBusinesses(snippet: Turn[], catalog: ApprovedEstablishment[]) {
  for (const turn of [...snippet].reverse().filter((row) => row.role !== "client").slice(0, 8)) {
    const body = normalize(turn.body);
    if (!/\b(?:suggere|propose|recommande|conseille|voici)\b/.test(body)) continue;
    const mentioned = catalog.filter((business) => body.includes(normalize(business.name)));
    if (mentioned.length === 1) return mentioned;
  }
  return [];
}

function rememberedBusinesses(snippet: Turn[], catalog: ApprovedEstablishment[], message: string) {
  const current = findBusinessMentions(message, catalog);
  if (current.length === 1) return current;
  const suggestions = suggestedBusinesses(snippet, catalog);
  if (suggestions.length === 1) return suggestions;
  for (const turn of [...snippet].reverse().slice(0, 14)) {
    const mentioned = findBusinessMentions(turn.body, catalog);
    if (mentioned.length === 1) return mentioned;
  }
  return [];
}

function formatGuidance(rows: Record<string, unknown>[]) {
  const row = rows[0];
  if (!row) return "";
  const parts = [
    typeof row["tagline"] === "string" && row["tagline"].trim() ? `Accroche : ${row["tagline"].trim()}` : "",
    typeof row["hours_text"] === "string" && row["hours_text"].trim() ? `Horaires : ${row["hours_text"].trim()}` : "",
    typeof row["assistant_instructions"] === "string" && row["assistant_instructions"].trim()
      ? `Consignes établissement : ${row["assistant_instructions"].trim()}`
      : "",
    typeof row["house_rules"] === "string" && row["house_rules"].trim()
      ? `Règles / notes : ${row["house_rules"].trim()}`
      : "",
  ].filter(Boolean);
  return parts.join("\n").slice(0, 1600);
}

const bookingStatusLabel: Record<string, string> = {
  pending: "en attente de validation par l’établissement",
  confirmed: "confirmée / validée par l’établissement",
  cancelled: "annulée",
  completed: "terminée",
  received: "reçue par l’établissement",
  preparing: "en préparation",
  ready: "prête",
  delivered: "livrée / remise",
};

function formatCustomerBookings(rows: Record<string, unknown>[] | undefined) {
  if (!Array.isArray(rows) || rows.length === 0) return "";
  const lines = rows.slice(0, 8).map((row) => {
    const kind = row["kind"] === "order" ? "commande" : "réservation";
    const status = typeof row["status"] === "string" ? (bookingStatusLabel[row["status"]] ?? row["status"]) : "inconnu";
    const business = typeof row["business"] === "string" ? row["business"] : "établissement";
    const name = typeof row["customer_name"] === "string" && row["customer_name"].trim()
      ? ` pour ${row["customer_name"].trim()}`
      : "";
    const when = typeof row["when"] === "string" && row["when"] ? ` le ${row["when"]}` : "";
    const guests = typeof row["guests"] === "number" ? ` · ${row["guests"]} pers.` : "";
    const notes = typeof row["notes"] === "string" && row["notes"].trim() ? ` · note : ${row["notes"].trim()}` : "";
    const ref = typeof row["reference"] === "string" && row["reference"]
      ? row["reference"]
      : typeof row["ref"] === "string" ? row["ref"] : "";
    const total = typeof row["total_cents"] === "number"
      ? ` · total ${money.format(row["total_cents"] / 100)}`
      : "";
    const mode = typeof row["mode"] === "string" && row["mode"] ? ` · mode ${row["mode"]}` : "";
    return `• ${kind} chez ${business}${name}${when}${guests}${mode}${total}${notes}${ref ? ` · réf. ${ref}` : ""} — statut : ${status}`;
  });
  return [
    "Demandes déjà enregistrées pour ce client WhatsApp (source unique pour répondre au statut) :",
    ...lines,
    "Si le client demande si c’est validé : utilise uniquement ces statuts. Ne dis jamais qu’aucune demande n’existe si une ligne apparaît ici.",
  ].join("\n");
}

function isBriefGreeting(message: string) {
  const compact = normalize(message).replace(/[!?.…,]/g, " ").replace(/\s+/g, " ").trim();
  if (!compact || compact.length > 48) return false;
  return /^(bonjour|salut|bjr|hello|bonsoir|coucou|hey|bonne journee|bonne soiree)(\s+(monsieur|madame|nexora|la|le))*$/.test(compact);
}

function isActionRequest(message: string) {
  const value = normalize(message).replace(/\s+/g, " ").trim();
  if (/\b(?:annul|modifi|changer|deplac)\w*\b/.test(value)) return false;
  if (/^(?:reserver|reservation|commander|louer|location|prendre rendez[- ]?vous|formulaire)\b/.test(value)) return true;
  if (/\b(?:je (?:veux|voudrais|souhaite|desire) (?:faire (?:une )?reservation|reserver|commander|louer|passer commande|prendre rendez[- ]?vous|une table|un table)|j'aimerais (?:reserver|commander|louer|prendre rendez[- ]?vous|une table)|je reserve\b|nous (?:voulons|voudrions|souhaitons) (?:reserver|commander|louer)|(?:reserver|reservation|louer|location) (?:une table|un hotel|une chambre|une salle|un espace|un logement|un appartement|un studio|une villa|pour|le|a|au|du)|faire (?:une )?reservation|passer commande|commander (?:un|une|des|le|la)|prendre rendez[- ]?vous|book (?:a table|for)|place an order)\b/.test(value)) {
    return true;
  }
  // Colloquial restaurant asks often omit the verb "réserver/commander".
  if (/\b(?:table|reserv)\w*\b/.test(value) && /\b(?:pour|demain|aujourd|personnes?|\d{1,2}\s*h|\d{1,2}:\d{2})\b/.test(value)) return true;
  if (/\b(?:command|commander|commande|a emporter|livraison)\w*\b/.test(value)) return true;
  return false;
}

function isActionFollowUp(snippet: Turn[], message: string) {
  const current = normalize(message).replace(/\s+/g, " ").trim();
  if (/^(?:non|pas vraiment|annul|laisse tomber|autre question)\b/.test(current)) return false;
  if (message.includes("?") || /^(?:pourquoi|comment|quel est|quelle est|ou est|combien (?:coute|coûte))\b/.test(current)) return false;
  const previousAssistant = [...snippet].reverse().find((turn) => turn.role !== "client");
  if (!previousAssistant) return false;
  const question = normalize(previousAssistant.body);
  const asksForBookingDetails = /\b(?:reserv|command|table|rendez|nom|date|heure|personne|plat|offre|emporter|livraison|sur place)\b/.test(question)
    && /\b(?:precis|indiqu|nom|date|heure|personne|combien|souhait|confirme|quel|quelle|comment vous|a quel|pour combien|mode)\w*\b/.test(question);
  if (asksForBookingDetails) return true;
  const askedForBusiness = /\b(?:quel|quelle|indique|precise|nom)\w*\b/.test(question)
    && /\b(?:etablissement|restaurant|adresse)\b/.test(question);
  const priorBookingRequest = snippet.some((turn) => turn.role === "client" && isActionRequest(turn.body));
  if (askedForBusiness && priorBookingRequest) return true;
  const isWaitingForDetails = /\b(?:il me manque|precisez|indiquez|dites moi|pour continuer|a quel nom|quelle date|quelle heure|combien|quel plat)\b/.test(question);
  return isWaitingForDetails && (priorBookingRequest || asksForBookingDetails);
}

function actionQuestionFallback(input: {
  business?: ApprovedEstablishment;
  missingFields: string[];
  unavailable?: boolean;
  unavailableText?: string;
}) {
  if (input.unavailable) return input.unavailableText || "Je ne peux pas prendre cette demande ici. Vous pouvez contacter l’établissement depuis sa fiche NEXORA.";
  const name = input.business?.name;
  const field = input.missingFields[0];
  if (!input.business || field === "business") return "Quel établissement souhaitez-vous réserver ?";
  if (field === "name") return `Pour ${name}, à quel nom dois-je noter la réservation ?`;
  if (field === "date") return `Quelle date vous conviendrait pour ${name} ?`;
  if (field === "time") return `À quelle heure souhaitez-vous réserver chez ${name} ?`;
  if (field === "guests") return `Pour combien de personnes souhaitez-vous réserver chez ${name} ?`;
  if (field === "offer") return `Quel plat ou quelle offre de ${name} souhaitez-vous ? Donnez le nom exact publié sur la fiche.`;
  if (field === "mode") return `Vous préférez commander chez ${name} sur place, à emporter ou en livraison ?`;
  if (field === "staff") return `Avec quel membre de l’équipe de ${name} souhaitez-vous prendre rendez-vous ?`;
  if (field === "table") return "Je ne trouve pas de table adaptée pour le moment. Proposez un autre nombre de personnes (4 maximum si besoin) ou un autre créneau.";
  return `Que souhaitez-vous réserver chez ${name} ?`;
}

function composeActionClarification(input: {
  business?: ApprovedEstablishment;
  missingFields: string[];
  unavailable?: boolean;
  unavailableText?: string;
}) {
  // Keep a stable wording so short client answers (e.g. "4", "19h", "Jean") can be parsed reliably.
  // Free-form rephrasing was causing the same slot to be asked forever.
  return actionQuestionFallback(input);
}

function listEstablishments(found: ApprovedEstablishment[]) {
  return found.map((row) =>
    `${row.name}${row.commune || row.city ? ` — ${row.commune || row.city}` : ""}${row.category ? ` (${row.category})` : ""}`,
  ).join("\n");
}

async function composeReply(input: {
  apiKey: string;
  message: string;
  previous: string;
  instructions: string;
  snippet: Turn[];
  facts: string;
  business?: { name: string; category: string; city?: string; commune?: string; guidance?: string; knowledge?: string[] } | null;
  journey?: JourneySnapshot | null;
  offerCount?: number;
  fetchImpl?: typeof fetch;
}) {
  const history = input.snippet
    .filter((row) => row.body.trim())
    .map((row) => `${row.role === "client" ? "Client" : "NEXORA"} : ${row.body.trim().slice(0, 500)}`)
    .join("\n");
  const layered = buildLayeredInstructions({
    adminPolicy: input.instructions,
    business: input.business ?? null,
    journeyConfig: {
      hasOffers: input.offerCount === undefined ? undefined : input.offerCount > 0,
      offerCount: input.offerCount,
    },
    session: input.journey ?? null,
  });
  const instructions = [
    layered,
    "Mémoire & ton : exploite l'historique pour un suivi personnalisé (prénom, préférences, demandes déjà faites). Adapte le ton au client (direct, chaleureux, concis) sans jargon. Si le client change de sujet (ex. pizza après un hôtel), abandonne l'ancien établissement et suis la nouvelle demande.",
    "Prix & offres : cite uniquement les prix et noms présents dans les faits vérifiés. Ne propose jamais un hôtel pour une demande de plat ou de commande.",
    "Faits vérifiés (seule source autorisée, ne jamais inventer ni ajouter d'URL externe) :",
    input.facts,
  ].join("\n\n");
  const userMessage = [
    history ? `Historique récent (à retenir pour le suivi) :\n${history.slice(-3200)}` : "",
    input.previous ? `Dernier message NEXORA (à ne pas répéter) :\n${input.previous.slice(0, 850)}` : "",
    `Nouveau message client :\n${input.message.slice(0, 900)}`,
  ].filter(Boolean).join("\n\n");
  return completeConversation({
    apiKey: input.apiKey,
    message: userMessage,
    instructions,
    ...(input.fetchImpl ? { fetchImpl: input.fetchImpl } : {}),
  });
}

function extractGeo(message: string, catalog: ApprovedEstablishment[]) {
  const normalized = normalize(message);
  const cities = [...new Set(catalog.map((row) => row.city).filter(Boolean))];
  const communes = [...new Set(catalog.map((row) => row.commune).filter(Boolean))];
  const city = cities.find((value) => normalize(value).length >= 3 && normalized.includes(normalize(value))) ?? null;
  const commune = communes.find((value) => normalize(value).length >= 3 && normalized.includes(normalize(value))) ?? null;
  return { city, commune };
}

const CUISINE_HINTS = [
  "congolaise", "africaine", "chinoise", "italienne", "francaise", "française", "indienne",
  "japonaise", "sushi", "pizza", "grill", "barbecue", "bbq", "fast food", "fastfood",
  "seafood", "poisson", "viande", "vegetarien", "végétarien", "vegan", "libanaise",
  "turque", "mexicaine", "americaine", "américaine", "brunch", "cafe", "café", "patisserie",
  "pâtisserie", "boulangerie", "snack", "street food",
] as const;

function extractCuisine(message: string): string | null {
  const normalized = normalize(message);
  for (const hint of CUISINE_HINTS) {
    if (normalized.includes(normalize(hint))) return hint;
  }
  const match = normalized.match(/\bcuisine\s+([a-zàâäéèêëïîôùûüç-]{3,20})\b/);
  return match?.[1] ?? null;
}

function matchesCuisine(row: ApprovedEstablishment, cuisine: string) {
  const blob = normalize(`${row.name} ${row.tagline}`);
  const needle = normalize(cuisine);
  return needle.length >= 3 && blob.includes(needle);
}

function asksForMedia(message: string) {
  return /\b(?:photo|photos|image|images|galerie|video|vid[eé]o|medias?|visuel)\b/.test(normalize(message));
}

const categoryNamesFr: Record<string, string> = {
  restaurant: "restaurant",
  hotel: "hôtel",
  apartment: "logement",
  beauty: "salon de beauté",
};

function detectRequestedCategory(message: string): "restaurant" | "hotel" | "apartment" | "beauty" | null {
  const normalized = normalize(message);
  // Food / order intent first — never let a prior hotel journey steal "pizza", "commander", etc.
  if (/\b(?:restaurant|restaurants|resto|restos|table|tables|manger|diner|dejeuner|menu|plat|plats|cuisine|repas|commander|commande|commandes|pizza|pizzas|sushi|burger|burgers|brochette|brochettes|poisson|poulet|pasta|penne|tiramisu|grillade|grillades|emporter|livraison|a emporter)\b/.test(normalized)) {
    return "restaurant";
  }
  if (/\b(?:hotel|hotels|chambre|chambres|suite|suites|nuitee|nuitees|salle de conference|salle de reception|seminaire|banquet|evenement)\b/.test(normalized)) {
    return "hotel";
  }
  if (/\b(?:appartement|appartements|logement|logements|studio|studios|villa|villas|meuble|meubles)\b/.test(normalized)) return "apartment";
  if (/\b(?:salon|salons|coiffure|coiffeur|beaute|spa|massage|onglerie|manucure|pedicure|barbier|tresse|tresses|brushing|coloration|maquillage)\b/.test(normalized)) return "beauty";
  return null;
}

const OFFER_STOPWORDS = new Set([
  "je", "tu", "il", "elle", "nous", "vous", "les", "des", "une", "un", "du", "de", "la", "le", "et", "ou",
  "pour", "avec", "sans", "dans", "sur", "chez", "mon", "ma", "mes", "ton", "vos", "votre", "veux", "voudrais",
  "souhaite", "aimerais", "besoin", "svp", "merci", "bonjour", "bonsoir", "salut", "s il", "sil", "plait",
  "aujourd", "demain", "apres", "avant", "vers", "quel", "quelle", "quoi", "comment", "combien",
]);

/** Extract a searchable offer needle (e.g. "pizza") from free-form client text. */
function extractOfferSearchNeedle(message: string): string | null {
  const cuisine = extractCuisine(message);
  if (cuisine && cuisine.length >= 3) return cuisine;
  const normalized = normalize(message);
  const afterVerb = normalized.match(
    /\b(?:commander|commande|manger|prendre|reserver|chercher|trouver|voir)\s+(?:un|une|des|du|de la|le|la|les)?\s*([a-z0-9àâäéèêëïîôùûüç][a-z0-9àâäéèêëïîôùûüç' -]{2,40})/,
  );
  if (afterVerb?.[1]) {
    const candidate = afterVerb[1].replace(/\s+/g, " ").trim();
    if (candidate.length >= 3 && !OFFER_STOPWORDS.has(candidate.split(" ")[0] ?? "")) return candidate.slice(0, 40);
  }
  const tokens = normalized.split(/[^\p{L}\p{N}]+/u).filter((t) => t.length >= 4 && !OFFER_STOPWORDS.has(t));
  const foodish = tokens.find((t) =>
    /pizza|sushi|burger|brochette|poisson|poulet|pasta|penne|tiramisu|grill|moambe|liboke|pondu|tresse|manucure|chambre|suite|studio|villa/.test(t),
  );
  return foodish ?? null;
}

function formatOfferHits(rows: Record<string, unknown>[]) {
  return rows.slice(0, 12).map((row) => {
    const name = typeof row["offer_name"] === "string" ? row["offer_name"] : "Offre";
    const business = typeof row["business_name"] === "string" ? row["business_name"] : "établissement";
    const place = [row["commune"], row["city"]].filter((v) => typeof v === "string" && v.trim()).join(", ");
    const cents = typeof row["price_cents"] === "number" ? row["price_cents"] : null;
    const price = cents !== null && Number.isFinite(cents) ? money.format(cents / 100) : "prix sur fiche";
    const kind = typeof row["offer_kind"] === "string" ? row["offer_kind"] : "";
    return `• ${name} — ${price} chez ${business}${place ? ` (${place})` : ""}${kind ? ` [${kind}]` : ""}`;
  }).join("\n");
}

export type OfferCard = {
  id: string;
  name: string;
  price_label: string;
  description: string;
  image_path: string;
  business_id: string;
  business_name: string;
  offer_kind?: string;
  offer_group?: OfferGroup;
  action_label?: string;
};

function toUnifiedFromLegacyRow(item: Record<string, unknown>, category: string): UnifiedCatalogOffer | null {
  const name = typeof item["name"] === "string" ? item["name"] : "";
  const price = typeof item["price_cents"] === "number"
    ? item["price_cents"]
    : typeof item["nightly_cents"] === "number"
      ? item["nightly_cents"]
      : null;
  if (!name || price === null || !Number.isFinite(price)) return null;
  const offerKind: UnifiedCatalogOffer["offer_kind"] =
    item["offer_kind"] === "hotel_space"
      ? "hotel_space"
      : category === "hotel"
        ? "room_type"
        : category === "apartment"
          ? "listing"
          : category === "beauty"
            ? "beauty_service"
            : "menu_item";
  const offerGroup: OfferGroup =
    offerKind === "hotel_space"
      ? "space"
      : offerKind === "room_type"
        ? "room"
        : offerKind === "listing"
          ? "listing"
          : offerKind === "beauty_service"
            ? "service"
            : "menu";
  return {
    id: typeof item["id"] === "string" ? item["id"] : name,
    offer_kind: offerKind,
    offer_group: offerGroup,
    name,
    category: typeof item["category"] === "string" ? item["category"] : offerGroup,
    description: typeof item["description"] === "string" ? item["description"].trim() : "",
    image_path: typeof item["image_path"] === "string" ? item["image_path"].trim() : "",
    price_cents: price,
    max_price_cents: typeof item["max_price_cents"] === "number" ? item["max_price_cents"] : null,
    price_unit: typeof item["price_unit"] === "string" ? item["price_unit"] : offerKind === "room_type" || offerKind === "listing" ? "night" : "item",
    capacity: typeof item["capacity"] === "number" ? item["capacity"] : null,
    duration_minutes: typeof item["duration_minutes"] === "number" ? item["duration_minutes"] : null,
    available: item["available"] !== false,
  };
}

function buildOfferCards(offers: UnifiedCatalogOffer[], business: ApprovedEstablishment): OfferCard[] {
  return offers.slice(0, 8).map((o) => {
    const basePrice = money.format(o.price_cents / 100);
    const range = o.max_price_cents && o.max_price_cents > o.price_cents ? ` – ${money.format(o.max_price_cents / 100)}` : "";
    const unit = o.price_unit === "night" ? " / nuit" : o.price_unit === "day" ? " / jour" : "";
    const meta = [
      o.capacity ? `${o.capacity} pers.` : "",
      o.duration_minutes ? `${o.duration_minutes} min` : "",
      o.description,
    ].filter(Boolean).join(" · ");
    return {
      id: o.id,
      name: o.name,
      price_label: `${basePrice}${range}${unit}`,
      description: meta.slice(0, 140),
      image_path: o.image_path,
      business_id: business.id,
      business_name: business.name,
      offer_kind: o.offer_kind,
      offer_group: o.offer_group,
      action_label: buildOfferActionLabel(o),
    };
  });
}

export async function groundedLiveReply(input: {
  apiKey: string;
  message: string;
  previous: string;
  instructions: string;
  snippet?: Turn[];
  catalog: ApprovedEstablishment[];
  loadDetails: (rpc: string, id: string) => Promise<Record<string, unknown>[]>;
  loadCatalogOffers?: (businessId: string, offerGroup: OfferGroup) => Promise<UnifiedCatalogOffer[]>;
  loadKnowledge?: (businessId?: string, category?: string) => Promise<Record<string, unknown>[]>;
  /** Cross-business offer search (menu dishes, rooms, beauty services…) with prices. */
  searchOffers?: (query: string) => Promise<Record<string, unknown>[]>;
  publicAppUrl?: string;
  allowActions?: boolean;
  actionUnavailableMessage?: string;
  customerBookings?: Record<string, unknown>[];
  journey?: JourneySnapshot | null;
  channel?: CommunicationChannel;
  selectedOfferId?: string | null;
  messageId?: string;
  fetchImpl?: typeof fetch;
}): Promise<{
  configured: boolean;
  text: string;
  model: string | null;
  error: string | null;
  usage: { input_tokens: number; output_tokens: number } | null;
  action?: ChannelActionPlan | null;
  media?: { path: string; media_type: string; caption: string }[];
  formBusinessId?: string | null;
  formCategory?: string | null;
  selectedOfferId?: string | null;
  offerGroup?: OfferGroup;
  prefilledData?: JourneyPrefill;
  journey?: JourneySnapshot;
  businesses?: { id: string; name: string; city: string; commune: string; category: string; cover_path?: string | null }[];
  offers?: OfferCard[];
  interactiveMode?: "form" | "media_carousel" | "offers_carousel" | "details" | "discover" | "none";
}> {
  const snippet = Array.isArray(input.snippet) ? input.snippet : [];
  const channel: CommunicationChannel = input.channel ?? "whatsapp_text";
  let journey: JourneySnapshot = transitionJourney(
    input.journey ?? initialJourney(channel),
    { type: "MESSAGE", text: input.message, channel, messageId: input.messageId },
  );
  const decodedOfferId = input.selectedOfferId || decodeOfferSelectionId(input.message);
  const currentMatches = findBusinessMentions(input.message, input.catalog);
  const catalogForClassifier = currentMatches.length ? currentMatches : input.catalog;
  const actionFollowUp = isActionFollowUp(snippet, input.message);
  const remembered = rememberedBusinesses(snippet, input.catalog, input.message);
  let media: { path: string; media_type: string; caption: string }[] = [];
  let offerCards: OfferCard[] = [];
  let formBusinessId: string | null = null;
  let formCategory: string | null = null;
  let selectedOfferId: string | null = decodedOfferId || journey.selected_offer_id || null;
  let activeOfferGroup: OfferGroup = journey.offer_group || "";
  let activeBusinessGuidance = "";
  let activeBusinessKnowledge: string[] = [];

  async function fetchUnifiedOffers(business: ApprovedEstablishment, group: OfferGroup): Promise<UnifiedCatalogOffer[]> {
    if (input.loadCatalogOffers) {
      try {
        const rows = await input.loadCatalogOffers(business.id, group);
        if (Array.isArray(rows) && rows.length > 0) return rows;
      } catch { /* fallback to legacy RPC below */ }
    }
    const rpc = rpcForCategory[business.category];
    if (!rpc) return [];
    const legacy = await input.loadDetails(rpc, business.id).catch(() => []);
    return legacy
      .map((item) => toUnifiedFromLegacyRow(item, business.category))
      .filter((row): row is UnifiedCatalogOffer => Boolean(row && row.available));
  }

  async function loadCoverPath(businessId: string): Promise<string | null> {
    try {
      const rows = await input.loadDetails("get_public_business_media", businessId);
      const cover = rows.find((row) => row["is_cover"] === true && row["media_type"] !== "video" && typeof row["object_path"] === "string")
        ?? rows.find((row) => row["media_type"] !== "video" && typeof row["object_path"] === "string" && row["object_path"]);
      return cover && typeof cover["object_path"] === "string" ? cover["object_path"] : null;
    } catch {
      return null;
    }
  }

  async function businessCard(business: ApprovedEstablishment) {
    const coverPath = await loadCoverPath(business.id);
    return {
      id: business.id,
      name: business.name,
      city: business.city,
      commune: business.commune,
      category: business.category,
      cover_path: coverPath,
    };
  }

  // Direct deterministic transition when the customer explicitly selected an offer (carousel button / list row)
  if (decodedOfferId) {
    const boundBusiness = input.catalog.find((b) => b.id === journey.business_id)
      ?? remembered[0]
      ?? currentMatches[0]
      ?? (input.catalog.length === 1 ? input.catalog[0] : undefined);
    if (boundBusiness) {
      const allOffers = await fetchUnifiedOffers(boundBusiness, "");
      const picked = allOffers.find((o) => o.id === decodedOfferId);
      if (picked) {
        journey = transitionJourney(journey, { type: "ESTABLISHMENT_FOUND", businessId: boundBusiness.id, category: boundBusiness.category });
        journey = transitionJourney(journey, { type: "OFFER_PICKED", offer: picked });
        journey = transitionJourney(journey, { type: "FORM_OPENED" });
        const knownBits = Object.entries(journey.prefilled_data)
          .filter(([, v]) => v !== undefined && v !== null && String(v).trim() !== "")
          .map(([k, v]) => `${k} : ${v}`);
        const prefillNote = knownBits.length > 0
          ? `\nVos informations déjà communiquées sont pré-remplies.`
          : "";
        return {
          configured: true,
          text: formatForWhatsApp(
            `Parfait ! J'ai bien noté votre choix : *${picked.name}* chez *${boundBusiness.name}*.${prefillNote}\nComplétez simplement le formulaire ci-dessous pour finaliser votre demande.`,
          ),
          model: null,
          error: null,
          usage: null,
          formBusinessId: boundBusiness.id,
          formCategory: boundBusiness.category,
          selectedOfferId: picked.id,
          offerGroup: picked.offer_group,
          prefilledData: journey.prefilled_data,
          journey,
          offers: [],
          businesses: [],
          interactiveMode: "form",
        };
      }
    }
  }

  // Handle explicit cancellation or human handoff deterministically without looping
  if (journey.state === "CANCELLED") {
    return {
      configured: true,
      text: "C'est noté, votre demande en cours est annulée. Dites-moi quand vous souhaitez reprendre ou découvrir un autre établissement.",
      model: null,
      error: null,
      usage: null,
      journey,
      prefilledData: journey.prefilled_data,
      interactiveMode: "none",
    };
  }
  if (journey.state === "HUMAN_HANDOFF") {
    return {
      configured: true,
      text: "Je transmets votre demande à un conseiller de l'établissement. Vous pouvez aussi consulter les coordonnées directes sur la fiche NEXORA.",
      model: null,
      error: null,
      usage: null,
      journey,
      prefilledData: journey.prefilled_data,
      interactiveMode: "none",
    };
  }
  const classify = await completeConversation({
    apiKey: input.apiKey,
    message: JSON.stringify({
      message: input.message.slice(0, 900),
      previous: input.previous.slice(0, 850),
      snippet: snippet.slice(-6),
    }),
    instructions: [
      "Classe une demande client NEXORA. Retourne uniquement du JSON avec intent et ids (0 à 4 identifiants).",
      "intent : greeting, clarify, none, discover, details, availability ou action.",
      "Utilise seulement les établissements approuvés listés. Ne devine pas une correspondance quartier/type.",
      "Classe en action toute intention de déposer une réservation, une commande ou un rendez-vous, même si des informations manquent. Une simple question sur le fonctionnement, le prix ou la disponibilité n'est pas une action.",
      "details si le client demande prix/menu/prestation pour un établissement identifié ; discover si recherche large (ne jamais lister avant d'avoir ville/commune, et type de cuisine pour un restaurant) ; clarify seulement s'il manque une info indispensable.",
      "greeting seulement pour une salutation sans demande. Une salutation seule reçoit une salutation courte, même si un ancien échange existe.",
      JSON.stringify(catalogForClassifier.map(({ id, name, category, city, commune }) => ({ id, name, category, city, commune }))),
    ].join("\n"),
    ...(input.fetchImpl ? { fetchImpl: input.fetchImpl } : {}),
  });
  if (classify.error || !classify.configured) return { ...classify, text: "" };
  let choice: { intent?: string; ids?: unknown[] } = {};
  try {
    choice = JSON.parse(classify.text.replace(/^```(?:json)?\s*|\s*```$/gi, "")) ?? {};
  } catch { /* clarification below */ }
  let intent = typeof choice.intent === "string" ? choice.intent : "clarify";
  if (isActionRequest(input.message) || actionFollowUp) intent = "action";
  const requestedCategory = detectRequestedCategory(input.message)
    || (journey.requested_category === "restaurant" || journey.requested_category === "hotel"
      || journey.requested_category === "apartment" || journey.requested_category === "beauty"
      ? journey.requested_category
      : null);
  // Topic switch: drop prior hotel/business binding when the client clearly asks another category.
  if (requestedCategory && journey.requested_category && journey.requested_category !== requestedCategory) {
    journey = {
      ...journey,
      business_id: null,
      selected_offer_id: null,
      selected_offer_name: "",
      selected_offer_price_cents: null,
      offer_group: "",
      state: "DISCOVERY",
      requested_category: requestedCategory,
    };
  } else if (requestedCategory && !journey.requested_category) {
    journey = { ...journey, requested_category: requestedCategory };
  }
  const categoryCatalog = requestedCategory
    ? input.catalog.filter((row) => row.category === requestedCategory)
    : input.catalog;
  const ids = new Set(Array.isArray(choice.ids) ? choice.ids.slice(0, 4) : []);
  const classifiedBusinesses = categoryCatalog.filter((row) => ids.has(row.id));
  const currentCategoryMatches = requestedCategory
    ? currentMatches.filter((row) => row.category === requestedCategory)
    : currentMatches;
  // Never reuse a remembered establishment from another category (Ixora hotel vs pizza).
  const rememberedCategoryMatches = remembered.filter((row) =>
    requestedCategory ? row.category === requestedCategory : true,
  );
  let found = currentCategoryMatches.length === 1
    ? currentCategoryMatches
    : classifiedBusinesses.length >= 1
      ? classifiedBusinesses
      : intent === "action" && rememberedCategoryMatches.length === 1
        ? rememberedCategoryMatches
        : rememberedCategoryMatches.length === 1 && !requestedCategory
          ? rememberedCategoryMatches
          : classifiedBusinesses;
  // Auto-select a single establishment only when it matches the requested category.
  if ((found.length !== 1 || !found[0]) && intent === "action" && categoryCatalog.length === 1 && categoryCatalog[0]) {
    found = [categoryCatalog[0]];
  }

  // Cross-catalog offer search (pizza, chambre, tresse…) with real prices.
  const offerNeedle = extractOfferSearchNeedle(input.message);
  let offerHits: Record<string, unknown>[] = [];
  if (offerNeedle && input.searchOffers) {
    try {
      offerHits = await input.searchOffers(offerNeedle);
    } catch { /* optional */ }
  }
  if (offerHits.length > 0) {
    const hitBusinessIds = new Set(
      offerHits
        .map((row) => (typeof row["business_id"] === "string" ? row["business_id"] : ""))
        .filter(Boolean),
    );
    const fromOffers = input.catalog.filter((row) => hitBusinessIds.has(row.id));
    const scopedOffers = requestedCategory
      ? fromOffers.filter((row) => row.category === requestedCategory)
      : fromOffers;
    if (scopedOffers.length > 0) {
      found = scopedOffers.slice(0, 6);
      if (intent === "clarify" || intent === "none" || intent === "greeting") intent = "discover";
      if (isActionRequest(input.message)) intent = "action";
    }
  }
  const action: ChannelActionPlan | null = null;
  const actionUsage: { input_tokens: number; output_tokens: number } | null = null;
  let clarification: { business?: ApprovedEstablishment; missingFields: string[]; unavailable?: boolean; unavailableText?: string } | null = null;
  let operatorInstructions = input.instructions;
  if (isBriefGreeting(input.message) && !isActionRequest(input.message)) intent = "greeting";

  const bookingFacts = formatCustomerBookings(input.customerBookings);
  const asksBookingStatus = /\b(?:valid[eé]|confirm[eé]|statut|status|acceptee|accept[eé]|refus[eé]|annul[eé]|ma (?:reservation|commande)|mon (?:dossier|rdv))\b/.test(
    normalize(input.message),
  );
  if (input.loadKnowledge) {
    try {
      const docs = await input.loadKnowledge(found[0]?.id, requestedCategory ?? found[0]?.category);
      activeBusinessKnowledge = docs
        .map((row) => {
          const title = typeof row["title"] === "string" ? row["title"] : "";
          const body = typeof row["body"] === "string" ? row["body"] : "";
          return title && body ? `${title} : ${body}` : body || title;
        })
        .filter(Boolean);
    } catch { /* knowledge optional */ }
  }

  const wantsMedia = asksForMedia(input.message);
  let facts: string = policy.none;
  if (requestedCategory && categoryCatalog.length === 0 && (intent === "discover" || intent === "action" || intent === "availability" || intent === "clarify")) {
    const label = categoryNamesFr[requestedCategory] ?? requestedCategory;
    found = [];
    intent = "none";
    facts = `Aucun ${label} actif et approuvé n'est enregistré dans NEXORA pour le moment. Ne propose pas un établissement d'une autre catégorie.`;
  } else if (wantsMedia && intent !== "action") {
    const target = found[0] ?? remembered[0] ?? (categoryCatalog.length === 1 ? categoryCatalog[0] : undefined);
    if (target) {
      found = [target];
      intent = "details";
      const rows = await input.loadDetails("get_public_business_media", target.id).catch(() => []);
      media = rows.flatMap((row) => {
        const path = typeof row["object_path"] === "string" ? row["object_path"] : "";
        const mediaType = typeof row["media_type"] === "string" ? row["media_type"] : "image";
        if (!path) return [];
        return [{
          path,
          media_type: mediaType,
          caption: typeof row["alt_text"] === "string" && row["alt_text"].trim() ? row["alt_text"] : target.name,
        }];
      }).slice(0, 6);
      const wantsVideo = /\bvid[eé]o/.test(normalize(input.message));
      if (wantsVideo) {
        const videos = media.filter((item) => item.media_type === "video");
        media = videos;
        facts = videos.length
          ? `Voici la ou les vidéos publiées pour ${target.name} (${videos.length} fichier(s)). Présente-les brièvement sans dire qu'il n'y en a pas.`
          : `Aucune vidéo publiée pour ${target.name} dans NEXORA.`;
      } else {
        facts = media.length
          ? `Voici les médias publiés pour ${target.name} (${media.length} fichier(s) envoyés en pièce jointe). Présente-les brièvement et propose de réserver.`
          : `Aucun média publié pour ${target.name} dans NEXORA.`;
      }
    } else {
      facts = categoryCatalog.length > 0
        ? `Pour quel établissement souhaitez-vous voir les photos ?\n${listEstablishments(categoryCatalog.slice(0, 6))}`
        : policy.none;
      found = categoryCatalog.slice(0, 6);
    }
  } else if (intent === "discover") {
    const conversationBlob = [input.message, ...snippet.map((turn) => turn.body)].join("\n");
    const geo = extractGeo(conversationBlob, categoryCatalog);
    const cuisine = extractCuisine(conversationBlob);
    if (offerHits.length > 0 && found.length > 0) {
      // Concrete dish/service already matched — propose those places with prices, no interrogation loop.
      const label = requestedCategory ? (categoryNamesFr[requestedCategory] ?? "établissement") : "établissement";
      facts = [
        `Offres publiées correspondant à « ${offerNeedle} » (prix NEXORA, ne rien inventer) :`,
        formatOfferHits(offerHits),
        `Établissements à proposer (${label}) :`,
        listEstablishments(found),
        "Propose ces options brièvement et oriente vers Commander / Réserver via NEXORA.",
      ].join("\n");
    } else if (!requestedCategory && !geo.city && !geo.commune && currentMatches.length === 0) {
      found = [];
      facts = "Demande d'abord brièvement au client ce qu'il recherche (restaurant, hôtel, logement ou salon de beauté) avant de proposer des établissements.";
    } else {
      const label = requestedCategory ? (categoryNamesFr[requestedCategory] ?? "établissement") : "établissement";
      const distinctCities = [...new Set(categoryCatalog.map((row) => row.city).filter(Boolean))];
      // Skip city/commune interrogation when the client already named a dish/service and we have hits elsewhere.
      if (!geo.city && distinctCities.length > 1 && offerHits.length === 0) {
        found = [];
        facts = `Avec plaisir ! Dans quelle ville souhaitez-vous trouver un ${label} ? (${distinctCities.slice(0, 6).join(", ")})`;
      } else {
        let scoped = geo.city
          ? categoryCatalog.filter((row) => normalize(row.city) === normalize(geo.city!))
          : categoryCatalog;
        const communes = [...new Set(scoped.map((row) => row.commune).filter(Boolean))];
        if (!geo.commune && communes.length > 1 && offerHits.length === 0) {
          found = [];
          facts = `Dans quelle commune ou quel quartier${geo.city ? ` de ${geo.city}` : ""} souhaitez-vous aller ? (${communes.slice(0, 8).join(", ")})`;
        } else {
          if (geo.commune) {
            scoped = scoped.filter((row) => normalize(row.commune) === normalize(geo.commune!));
          }
          if (requestedCategory === "restaurant" && !cuisine && !offerNeedle && scoped.length > 1) {
            found = [];
            facts = "Quel type de cuisine préférez-vous (congolaise, chinoise, italienne, grill, pizza, poisson…) ?";
          } else {
            if (requestedCategory === "restaurant" && cuisine) {
              const cuisineMatches = scoped.filter((row) => matchesCuisine(row, cuisine));
              if (cuisineMatches.length > 0) scoped = cuisineMatches;
            }
            found = scoped.slice(0, 6);
            facts = found.length
              ? `Voici des ${label}s correspondants (ne liste pas d'autres lieux hors NEXORA) :\n${listEstablishments(found)}`
              : policy.none;
          }
        }
      }
    }
  } else if (intent === "none") facts = policy.none;
  else if (intent === "availability") {
    facts = `${policy.availability}${found.length ? `\n\n${listEstablishments(found)}` : ""}`;
  } else if (intent === "action") {
    const journeyBiz = journey.business_id
      ? input.catalog.find((b) => b.id === journey.business_id)
      : undefined;
    const journeyBizOk = journeyBiz
      && (!requestedCategory || journeyBiz.category === requestedCategory)
      ? journeyBiz
      : undefined;
    const resolvedBiz = found.length === 1 && found[0]
      ? found[0]
      : journeyBizOk;
    if (!resolvedBiz) {
      if (offerHits.length > 0 && found.length > 0) {
        facts = [
          `Le client veut commander/réserver « ${offerNeedle} ». Offres trouvées :`,
          formatOfferHits(offerHits),
          "Établissements possibles :",
          listEstablishments(found),
          "Demande-lui de choisir un établissement (ou propose le carrousel), sans parler d'hôtel si ce sont des restaurants.",
        ].join("\n");
        clarification = { missingFields: ["business"] };
      } else {
        facts = requestedCategory === "restaurant"
          ? "Quel restaurant souhaitez-vous pour cette commande ?"
          : "Quel établissement souhaitez-vous réserver ?";
        clarification = { missingFields: ["business"] };
      }
    } else {
      const business = resolvedBiz;
      found = [business];
      journey = transitionJourney(journey, { type: "ESTABLISHMENT_FOUND", businessId: business.id, category: business.category });
      const detectedGroup = detectOfferGroupIntent(input.message, business.category);
      activeOfferGroup = detectedGroup || journey.offer_group || "";
      const [unifiedOffers, guidanceRows] = await Promise.all([
        fetchUnifiedOffers(business, activeOfferGroup),
        input.loadDetails("get_public_business_guidance", business.id).catch(() => []),
      ]);
      activeBusinessGuidance = formatGuidance(guidanceRows);
      formBusinessId = business.id;
      formCategory = business.category;

      // Check if the customer already named a specific offer in their message
      const normMsg = normalize(input.message);
      const normConversation = normalize([input.message, ...snippet.map((t) => t.body)].join(" "));
      const matchedOffer = unifiedOffers.find((o) => normMsg.includes(normalize(o.name)));
      const wantsFoodOrder = /\b(commander|commande|plat|plats|livraison|emporter|menu|repas)\b/.test(normConversation);
      const wantsTableOnly = business.category === "restaurant"
        && !wantsFoodOrder
        && (actionFollowUp || /\b(table|couverts?|diner|dejeuner|reserver|reservation)\b/.test(normConversation));

      if (matchedOffer) {
        journey = transitionJourney(journey, { type: "OFFER_PICKED", offer: matchedOffer });
        journey = transitionJourney(journey, { type: "FORM_OPENED" });
        selectedOfferId = matchedOffer.id;
        activeOfferGroup = matchedOffer.offer_group;
        return {
          configured: true,
          text: formatForWhatsApp(
            `Avec plaisir ! J'ai sélectionné *${matchedOffer.name}* chez *${business.name}*. Complétez le formulaire ci-dessous (vos informations déjà communiquées y sont pré-remplies).`,
          ),
          model: classify.model,
          error: null,
          usage: classify.usage,
          media,
          formBusinessId: business.id,
          formCategory: business.category,
          selectedOfferId: matchedOffer.id,
          offerGroup: matchedOffer.offer_group,
          prefilledData: journey.prefilled_data,
          journey,
          offers: [],
          businesses: [await businessCard(business)],
          interactiveMode: "form",
        };
      }

      if (!wantsTableOnly) {
        journey = transitionJourney(journey, { type: "OFFERS_LOADED", offers: unifiedOffers, offerGroup: activeOfferGroup });
        if (unifiedOffers.length === 0) {
          const groupLabel = activeOfferGroup === "space"
            ? "espace ou salle"
            : business.category === "hotel"
              ? "chambre"
              : business.category === "beauty"
                ? "prestation"
                : business.category === "apartment"
                  ? "logement"
                  : "plat";
          return {
            configured: true,
            text: formatForWhatsApp(
              `*${business.name}* n'a actuellement aucun(e) ${groupLabel} publié(e) comme disponible dans NEXORA. Souhaitez-vous découvrir un autre établissement ou voir une autre catégorie d'offres ?`,
            ),
            model: classify.model,
            error: null,
            usage: classify.usage,
            media,
            formBusinessId: null,
            formCategory: null,
            selectedOfferId: null,
            offerGroup: activeOfferGroup,
            prefilledData: journey.prefilled_data,
            journey,
            offers: [],
            businesses: [],
            interactiveMode: "none",
          };
        }

        // Phase 2 — Open the NEXORA Web App catalog DIRECTLY (photos, options, pricing, booking).
        journey = transitionJourney(journey, { type: "FORM_OPENED" });
        const intro = activeOfferGroup === "space"
          ? `Avec plaisir ! Ouvrez le catalogue de *${business.name}* pour voir les espaces, photos et tarifs, puis finaliser votre réservation.`
          : business.category === "hotel"
            ? `Avec plaisir ! Ouvrez le catalogue de *${business.name}* pour voir les chambres en photos, choisir vos dates et options, puis confirmer.`
            : business.category === "beauty"
              ? `Avec plaisir ! Ouvrez le catalogue de *${business.name}* pour voir les prestations, choisir un créneau et confirmer.`
              : business.category === "apartment"
                ? `Avec plaisir ! Ouvrez le catalogue de *${business.name}* pour voir les logements en photos, choisir vos dates et confirmer.`
                : `Avec plaisir ! Ouvrez le menu de *${business.name}* pour voir les plats, personnaliser votre commande et confirmer.`;
        return {
          configured: true,
          text: formatForWhatsApp(intro),
          model: classify.model,
          error: null,
          usage: classify.usage,
          media,
          formBusinessId: business.id,
          formCategory: business.category,
          selectedOfferId: null,
          offerGroup: activeOfferGroup,
          prefilledData: journey.prefilled_data,
          journey,
          offers: [],
          businesses: [await businessCard(business)],
          interactiveMode: "form",
        };
      }

      // Restaurant table booking — Web App only (no chat Q&A / no channel action create)
      journey = transitionJourney(journey, { type: "FORM_OPENED" });
      return {
        configured: true,
        text: formatForWhatsApp(
          `Avec plaisir ! Ouvrez le catalogue de *${business.name}* pour choisir votre table, vos horaires et confirmer la réservation.`,
        ),
        model: classify.model,
        error: null,
        usage: classify.usage,
        media,
        formBusinessId: business.id,
        formCategory: business.category,
        selectedOfferId: null,
        offerGroup: "menu",
        prefilledData: journey.prefilled_data,
        journey,
        offers: [],
        businesses: [await businessCard(business)],
        interactiveMode: "form",
      };
    }
  } else if (intent === "details" && found.length === 1 && found[0]) {
    const row = found[0];
    journey = transitionJourney(journey, { type: "ESTABLISHMENT_FOUND", businessId: row.id, category: row.category });
    activeOfferGroup = detectOfferGroupIntent(input.message, row.category);
    const [unifiedOffers, guidanceRows] = await Promise.all([
      fetchUnifiedOffers(row, activeOfferGroup),
      input.loadDetails("get_public_business_guidance", row.id).catch(() => []),
    ]);
    activeBusinessGuidance = formatGuidance(guidanceRows);
    journey = transitionJourney(journey, { type: "OFFERS_LOADED", offers: unifiedOffers, offerGroup: activeOfferGroup });
    offerCards = buildOfferCards(unifiedOffers, row);
    const offers = offerCards.map((o) => `• ${o.name} : ${o.price_label}${o.description ? ` — ${o.description}` : ""}`);
    facts = [
      `${row.name}${row.commune || row.city ? ` — ${row.commune || row.city}` : ""}`,
      activeBusinessGuidance,
      offers.join("\n") || "Aucune offre publiée dans NEXORA.",
    ].filter(Boolean).join("\n");
    formBusinessId = row.id;
    formCategory = row.category;
  } else if (intent === "clarify") {
    facts = [
      "Il manque une précision utile (type d'établissement, quartier ou nom).",
      found.length ? listEstablishments(found) : "Aucune correspondance claire dans le registre pour le moment.",
    ].join("\n\n");
  } else if (intent === "greeting") {
    facts = [
      "Réponds simplement à la salutation, sans reprendre un ancien sujet ni inventer une demande.",
    ].join("\n\n");
  }

  if (offerHits.length > 0 && intent !== "discover" && !facts.includes("Offres publiées correspondant")) {
    facts = [
      `Offres publiées correspondant à « ${offerNeedle} » (prix NEXORA) :`,
      formatOfferHits(offerHits),
      facts,
    ].filter(Boolean).join("\n\n");
  }
  if (bookingFacts && (asksBookingStatus || (intent !== "action" && intent !== "greeting"))) {
    facts = [bookingFacts, facts].filter(Boolean).join("\n\n");
  }

  if (action) {
    return {
      configured: true,
      text: "",
      model: classify.model,
      error: null,
      usage: mergeUsage(classify.usage, actionUsage),
      action,
      media,
      formBusinessId,
      formCategory,
      selectedOfferId,
      offerGroup: activeOfferGroup,
      prefilledData: journey.prefilled_data,
      journey,
    };
  }

  // Send the booking/order form directly when the establishment is identified — never loop if we just sent it.
  if (intent === "action") {
    const business = clarification?.business;
    const lastAssistant = [...snippet].reverse().find((t) => t.role !== "client")?.body ?? input.previous;
    const alreadySentForm = /\b(?:formulaire|remplissez directement)\b/i.test(normalize(lastAssistant));
    const directForm = Boolean(business && formBusinessId && !clarification?.unavailable && !alreadySentForm);
    const pickList = (found.length > 0 ? found : categoryCatalog).slice(0, 6);
    const actionBusinesses = directForm || business
      ? []
      : pickList.map(({ id, name, city, commune, category }) => ({ id, name, city, commune, category }));
    const offerLead = offerHits.length > 0
      ? formatForWhatsApp(
          [
            offerNeedle ? `J'ai trouvé des offres pour *${offerNeedle}* :` : "Voici les offres trouvées :",
            formatOfferHits(offerHits),
            actionBusinesses.length > 1
              ? "Choisissez un établissement ci-dessous pour commander ou réserver."
              : actionBusinesses.length === 1
                ? `Je peux vous ouvrir *${actionBusinesses[0]!.name}* pour finaliser.`
                : "Indiquez l'établissement souhaité.",
          ].join("\n"),
        )
      : null;
    const text = formatForWhatsApp(
      directForm
        ? `Parfait ! Remplissez directement le formulaire ci-dessous pour finaliser votre demande chez *${business!.name}*.`
        : offerLead
          || composeActionClarification({
            ...(business ? { business } : {}),
            missingFields: clarification?.missingFields ?? ["intent"],
            ...(clarification?.unavailable ? { unavailable: true } : {}),
            ...(clarification?.unavailableText ? { unavailableText: clarification.unavailableText } : {}),
          }),
    );
    return {
      configured: true,
      text,
      model: classify.model,
      error: null,
      usage: mergeUsage(classify.usage, actionUsage),
      media,
      formBusinessId: directForm ? formBusinessId : null,
      formCategory: directForm ? formCategory : null,
      selectedOfferId,
      offerGroup: activeOfferGroup || (requestedCategory === "restaurant" ? "menu" : ""),
      prefilledData: journey.prefilled_data,
      journey,
      businesses: actionBusinesses.length > 0
        ? await Promise.all(actionBusinesses.map(async (b) => {
            const full = input.catalog.find((row) => row.id === b.id);
            return full ? businessCard(full) : { ...b, cover_path: null };
          }))
        : [],
      interactiveMode: directForm ? "form" : actionBusinesses.length > 0 ? "discover" : "none",
    };
  }

  const rawBusinesses = (intent === "discover" || intent === "details" || intent === "availability" || wantsMedia || formBusinessId) && found.length > 0
    ? found.slice(0, 6)
    : [];
  const businesses = await Promise.all(rawBusinesses.map((b) => businessCard(b)));
  if (!wantsMedia && businesses.length === 1 && businesses[0]) {
    const solo = found[0];
    if (solo) {
      if (offerCards.length === 0) {
        const group = detectOfferGroupIntent(input.message, solo.category);
        const unified = await fetchUnifiedOffers(solo, group);
        offerCards = buildOfferCards(unified, solo);
        activeOfferGroup = group;
      }
      // Always prepare the Web App booking token for a single selected establishment
      if (!formBusinessId) {
        formBusinessId = solo.id;
        formCategory = solo.category;
      }
    }
  }
  // Prefer Web App form CTA whenever a business is ready — never trap users in dead-end lists
  const interactiveMode: "form" | "media_carousel" | "offers_carousel" | "details" | "discover" | "none" =
    wantsMedia
      ? "media_carousel"
      : formBusinessId
        ? "form"
        : intent === "details"
          ? "details"
          : businesses.length > 0
            ? "discover"
            : "none";

  const activeBiz = found.length === 1 && found[0]
    ? {
        name: found[0].name,
        category: found[0].category,
        city: found[0].city,
        commune: found[0].commune,
        guidance: activeBusinessGuidance,
        knowledge: activeBusinessKnowledge,
      }
    : null;
  const composed = await composeReply({
    apiKey: input.apiKey,
    message: input.message,
    previous: input.previous,
    instructions: operatorInstructions,
    snippet,
    facts,
    business: activeBiz,
    journey,
    offerCount: offerCards.length,
    ...(input.fetchImpl ? { fetchImpl: input.fetchImpl } : {}),
  });
  const usage = mergeUsage(mergeUsage(classify.usage, actionUsage), composed.usage);
  if (composed.error || !composed.configured) {
    return {
      ...composed,
      text: formatForWhatsApp(composed.text || facts.slice(0, 900)),
      usage,
      media,
      formBusinessId,
      formCategory,
      selectedOfferId,
      offerGroup: activeOfferGroup,
      prefilledData: journey.prefilled_data,
      journey,
      businesses,
      offers: offerCards,
      interactiveMode,
    };
  }
  const text = formatForWhatsApp(composed.text.trim() || facts.slice(0, 900));
  return {
    configured: true,
    text,
    model: composed.model,
    error: null,
    usage,
    media,
    formBusinessId,
    formCategory,
    selectedOfferId,
    offerGroup: activeOfferGroup,
    prefilledData: journey.prefilled_data,
    journey,
    businesses,
    offers: offerCards,
    interactiveMode,
  };
}

function formatForWhatsApp(value: string) {
  return value
    .replace(/\*\*([^*]+)\*\*/g, "*$1*")
    .replace(/^#{1,6}\s+(.+)$/gm, "*$1*")
    .trim();
}

function mergeUsage(
  a: { input_tokens: number; output_tokens: number } | null,
  b: { input_tokens: number; output_tokens: number } | null,
) {
  if (!a && !b) return null;
  return {
    input_tokens: (a?.input_tokens ?? 0) + (b?.input_tokens ?? 0),
    output_tokens: (a?.output_tokens ?? 0) + (b?.output_tokens ?? 0),
  };
}
