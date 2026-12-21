import {
  completeConversation,
  CONVERSATION_RULES,
  type ApprovedEstablishment,
} from "../../../packages/nexora-protocol/src/conversation.ts";
import type { ChannelActionPlan } from "../../../packages/nexora-protocol/src/tools.ts";
import { planChannelAction } from "./business-actions.ts";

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
  if (/^(?:reserver|reservation|commander|prendre rendez[- ]?vous|formulaire)\b/.test(value)) return true;
  if (/\b(?:je (?:veux|voudrais|souhaite|desire) (?:faire (?:une )?reservation|reserver|commander|passer commande|prendre rendez[- ]?vous|une table|un table)|j'aimerais (?:reserver|commander|prendre rendez[- ]?vous|une table)|je reserve\b|nous (?:voulons|voudrions|souhaitons) (?:reserver|commander)|(?:reserver|reservation) (?:une table|un hotel|un logement|pour|le|a|au|du)|faire (?:une )?reservation|passer commande|commander (?:un|une|des|le|la)|prendre rendez[- ]?vous|book (?:a table|for)|place an order)\b/.test(value)) {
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
  fetchImpl?: typeof fetch;
}) {
  const history = input.snippet
    .filter((row) => row.body.trim())
    .map((row) => `${row.role === "client" ? "Client" : "NEXORA"} : ${row.body.trim().slice(0, 500)}`)
    .join("\n");
  const instructions = [
    CONVERSATION_RULES,
    "Tu réponds sur WhatsApp en français, clairement et brièvement (1 à 5 phrases) sauf si l'opérateur demande plus de détail.",
    "Sur WhatsApp, utilise TOUJOURS un seul astérisque *mot* pour le gras (ex: *Exotic*), JAMAIS deux astérisques **mot** ni de titres markdown ###.",
    "Si le client arrive avec une demande vague sans préciser ce qu'il cherche, demande d'abord son besoin (type d'établissement, quartier, budget ou envie) avant de lister tous les établissements.",
    "Si le client envoie un message court, réponds en une phrase courte, sans ajouter une longue explication ni répéter tout l’historique.",
    "Suis les instructions opérateur ci-dessous quand elles sont compatibles avec les règles NEXORA et les faits vérifiés.",
    "Ne répète pas mot pour mot ton dernier message si le client vient d'apporter une précision.",
    "Si le client a déjà indiqué un type de lieu ou un quartier, propose des établissements ou des détails — ne redemande pas la même chose.",
    "N'invente aucun nom, prix, menu, prestation, horaire ou lien hors du bloc « Faits vérifiés ».",
    "N'envoie aucun URL externe (vercel, google, etc.). Réponds uniquement avec les faits NEXORA.",
    input.instructions.trim() || "Consignes opérateur : ton professionnel, chaleureux, orienté solution.",
    "Faits vérifiés (seule source autorisée) :",
    input.facts,
  ].join("\n");
  const userMessage = [
    history ? `Historique récent :\n${history.slice(-2600)}` : "",
    input.previous ? `Dernier message NEXORA (à ne pas répéter bêtement) :\n${input.previous.slice(0, 850)}` : "",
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
  if (/\b(?:hotel|hotels|chambre|chambres|suite|suites|nuitee|nuitees)\b/.test(normalized)) return "hotel";
  if (/\b(?:appartement|appartements|logement|logements|studio|studios|villa|villas|meuble|meubles)\b/.test(normalized)) return "apartment";
  if (/\b(?:salon|salons|coiffure|coiffeur|beaute|spa|massage|onglerie|manucure|pedicure|barbier)\b/.test(normalized)) return "beauty";
  if (/\b(?:restaurant|restaurants|resto|restos|table|tables|manger|diner|dejeuner|menu|plat|plats|cuisine)\b/.test(normalized)) return "restaurant";
  return null;
}

export async function groundedLiveReply(input: {
  apiKey: string;
  message: string;
  previous: string;
  instructions: string;
  snippet?: Turn[];
  catalog: ApprovedEstablishment[];
  loadDetails: (rpc: string, id: string) => Promise<Record<string, unknown>[]>;
  loadKnowledge?: (businessId?: string, category?: string) => Promise<Record<string, unknown>[]>;
  publicAppUrl?: string;
  allowActions?: boolean;
  actionUnavailableMessage?: string;
  customerBookings?: Record<string, unknown>[];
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
  businesses?: { id: string; name: string; city: string; commune: string; category: string; cover_path?: string | null }[];
  offers?: { id: string; name: string; price_label: string; description: string; image_path: string; business_id: string; business_name: string }[];
  interactiveMode?: "form" | "media_carousel" | "offers_carousel" | "details" | "discover" | "none";
}> {
  const snippet = Array.isArray(input.snippet) ? input.snippet : [];
  const currentMatches = findBusinessMentions(input.message, input.catalog);
  const catalogForClassifier = currentMatches.length ? currentMatches : input.catalog;
  const actionFollowUp = isActionFollowUp(snippet, input.message);
  const remembered = rememberedBusinesses(snippet, input.catalog, input.message);
  let media: { path: string; media_type: string; caption: string }[] = [];
  let offerCards: { id: string; name: string; price_label: string; description: string; image_path: string; business_id: string; business_name: string }[] = [];
  let formBusinessId: string | null = null;
  let formCategory: string | null = null;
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
      "details si le client demande prix/menu/prestation pour un établissement identifié ; discover si recherche large ; clarify seulement s'il manque une info indispensable.",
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
  const requestedCategory = detectRequestedCategory(input.message);
  const categoryCatalog = requestedCategory
    ? input.catalog.filter((row) => row.category === requestedCategory)
    : input.catalog;
  const ids = new Set(Array.isArray(choice.ids) ? choice.ids.slice(0, 4) : []);
  const classifiedBusinesses = categoryCatalog.filter((row) => ids.has(row.id));
  const currentCategoryMatches = requestedCategory
    ? currentMatches.filter((row) => row.category === requestedCategory)
    : currentMatches;
  const rememberedCategoryMatches = requestedCategory
    ? remembered.filter((row) => row.category === requestedCategory)
    : remembered;
  let found = currentCategoryMatches.length === 1
    ? currentCategoryMatches
    : intent === "action" && rememberedCategoryMatches.length === 1
      ? rememberedCategoryMatches
      : classifiedBusinesses.length === 1
        ? classifiedBusinesses
        : rememberedCategoryMatches.length === 1
          ? rememberedCategoryMatches
          : classifiedBusinesses;
  // Auto-select a single establishment only when it matches the requested category (never propose a restaurant for a hotel).
  if ((found.length !== 1 || !found[0]) && intent === "action" && categoryCatalog.length === 1 && categoryCatalog[0]) {
    found = [categoryCatalog[0]];
  }
  let action: ChannelActionPlan | null = null;
  let actionUsage: { input_tokens: number; output_tokens: number } | null = null;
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
      const knowledge = docs
        .map((row) => {
          const title = typeof row["title"] === "string" ? row["title"] : "";
          const body = typeof row["body"] === "string" ? row["body"] : "";
          return title && body ? `${title} : ${body}` : body || title;
        })
        .filter(Boolean)
        .join("\n")
        .slice(0, 2600);
      if (knowledge) {
        operatorInstructions = [
          "Base de connaissances publiée (prioritaire) :",
          knowledge,
          operatorInstructions.trim() ? `Complément opérateur :\n${operatorInstructions.trim()}` : "",
        ].filter(Boolean).join("\n\n");
      }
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
    const geo = extractGeo([input.message, ...snippet.map((turn) => turn.body)].join("\n"), categoryCatalog);
    if (!requestedCategory && !geo.city && !geo.commune && currentMatches.length === 0) {
      found = [];
      facts = "Demande d'abord brièvement au client ce qu'il recherche (restaurant, hôtel, logement ou salon de beauté, et le quartier souhaité) avant de lister tous les établissements.";
    } else {
      const distinctCities = [...new Set(categoryCatalog.map((row) => row.city).filter(Boolean))];
      if (!geo.city && distinctCities.length > 1 && categoryCatalog.length > 6) {
        const label = requestedCategory ? (categoryNamesFr[requestedCategory] ?? "établissement") : "établissement";
        facts = `Avec plaisir ! Dans quelle ville souhaitez-vous trouver un ${label} ? (${distinctCities.slice(0, 6).join(", ")})`;
      } else {
        let scoped = geo.city
          ? categoryCatalog.filter((row) => normalize(row.city) === normalize(geo.city!))
          : categoryCatalog;
        if (!geo.commune) {
          const communes = [...new Set(scoped.map((row) => row.commune).filter(Boolean))];
          if (communes.length > 1 && scoped.length > 6) {
            facts = `Dans quelle commune ou quel quartier${geo.city ? ` de ${geo.city}` : ""} souhaitez-vous aller ? (${communes.slice(0, 6).join(", ")})`;
          } else {
            found = scoped.slice(0, 6);
            facts = listEstablishments(found) || policy.none;
          }
        } else {
          scoped = scoped.filter((row) => normalize(row.commune) === normalize(geo.commune!));
          found = scoped.slice(0, 6);
          facts = listEstablishments(found) || policy.none;
        }
      }
    }
  } else if (intent === "none") facts = policy.none;
  else if (intent === "availability") {
    facts = `${policy.availability}${found.length ? `\n\n${listEstablishments(found)}` : ""}`;
  } else if (intent === "action") {
    if (input.allowActions === false) {
      facts = input.actionUnavailableMessage ?? "Je ne peux pas prendre cette demande ici. Vous pouvez contacter l’établissement depuis sa fiche NEXORA.";
      clarification = {
        missingFields: [],
        unavailable: true,
        ...(input.actionUnavailableMessage ? { unavailableText: input.actionUnavailableMessage } : {}),
      };
    } else if (found.length !== 1 || !found[0]) {
      facts = "Quel établissement souhaitez-vous réserver ?";
      clarification = { missingFields: ["business"] };
    } else {
      const business = found[0];
      const rpc = rpcForCategory[business.category];
      const [offers, tables, staff, guidanceRows] = await Promise.all([
        rpc ? input.loadDetails(rpc, business.id) : Promise.resolve([]),
        business.category === "restaurant" ? input.loadDetails("get_public_restaurant_tables", business.id) : Promise.resolve([]),
        business.category === "beauty" ? input.loadDetails("get_public_staff", business.id) : Promise.resolve([]),
        input.loadDetails("get_public_business_guidance", business.id).catch(() => []),
      ]);
      const guidance = formatGuidance(guidanceRows);
      if (guidance) {
        operatorInstructions = [operatorInstructions.trim(), guidance].filter(Boolean).join("\n\n");
      }
      const plan = await planChannelAction({
        apiKey: input.apiKey,
        message: input.message,
        previous: input.previous,
        snippet,
        business,
        offers,
        tables,
        staff,
        guidance,
        ...(input.fetchImpl ? { fetchImpl: input.fetchImpl } : {}),
      });
      action = plan.action;
      actionUsage = plan.usage;
      facts = plan.question ?? "";
      if (!action) {
        clarification = {
          business,
          missingFields: plan.missingFields.length ? plan.missingFields : ["intent"],
        };
        formBusinessId = business.id;
        formCategory = business.category;
      }
    }
  } else if (intent === "details" && found.length === 1 && found[0]) {
    const row = found[0];
    const rpc = rpcForCategory[row.category];
    const [items, guidanceRows] = await Promise.all([
      rpc ? input.loadDetails(rpc, row.id) : Promise.resolve([]),
      input.loadDetails("get_public_business_guidance", row.id).catch(() => []),
    ]);
    const guidance = formatGuidance(guidanceRows);
    if (guidance) operatorInstructions = [operatorInstructions.trim(), guidance].filter(Boolean).join("\n\n");
    const offers = items.slice(0, 8).flatMap((item) => {
      const name = item["name"];
      const price = item["price_cents"] ?? item["nightly_cents"];
      if (typeof name !== "string" || typeof price !== "number" || !Number.isFinite(price)) return [];
      const priceLabel = `${money.format(price / 100)}${typeof item["nightly_cents"] === "number" ? " / nuit" : ""}`;
      const description = typeof item["description"] === "string" ? item["description"].trim() : "";
      const imagePath = typeof item["image_path"] === "string" ? item["image_path"].trim() : "";
      offerCards.push({
        id: typeof item["id"] === "string" ? item["id"] : name,
        name,
        price_label: priceLabel,
        description,
        image_path: imagePath,
        business_id: row.id,
        business_name: row.name,
      });
      return [`• ${name} : ${priceLabel}${description ? ` — ${description}` : ""}`];
    });
    facts = [
      `${row.name}${row.commune || row.city ? ` — ${row.commune || row.city}` : ""}`,
      guidance,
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
    };
  }

  // Send the booking/order form directly when the establishment is identified — never loop if we just sent it.
  if (intent === "action") {
    const business = clarification?.business;
    const lastAssistant = [...snippet].reverse().find((t) => t.role !== "client")?.body ?? input.previous;
    const alreadySentForm = /\b(?:formulaire|remplissez directement)\b/i.test(normalize(lastAssistant));
    const directForm = Boolean(business && formBusinessId && !clarification?.unavailable && !alreadySentForm);
    const text = formatForWhatsApp(
      directForm
        ? `Parfait ! Remplissez directement le formulaire ci-dessous pour finaliser votre demande chez *${business!.name}*.`
        : composeActionClarification({
            ...(business ? { business } : {}),
            missingFields: clarification?.missingFields ?? ["intent"],
            ...(clarification?.unavailable ? { unavailable: true } : {}),
            ...(clarification?.unavailableText ? { unavailableText: clarification.unavailableText } : {}),
          }),
    );
    const actionBusinesses = directForm || business
      ? []
      : categoryCatalog.slice(0, 6).map(({ id, name, city, commune, category }) => ({ id, name, city, commune, category }));
    return {
      configured: true,
      text,
      model: classify.model,
      error: null,
      usage: mergeUsage(classify.usage, actionUsage),
      media,
      formBusinessId: directForm ? formBusinessId : null,
      formCategory: directForm ? formCategory : null,
      businesses: actionBusinesses,
      interactiveMode: directForm ? "form" : actionBusinesses.length > 0 ? "discover" : "none",
    };
  }

  const rawBusinesses = (intent === "discover" || intent === "details" || intent === "availability" || wantsMedia) && found.length > 0
    ? found.slice(0, 6)
    : [];
  const businesses = await Promise.all(rawBusinesses.map(async ({ id, name, city, commune, category }) => {
    let coverPath: string | null = null;
    try {
      const rows = await input.loadDetails("get_public_business_media", id);
      const image = rows.find((row) => row["media_type"] !== "video" && typeof row["object_path"] === "string" && row["object_path"]);
      if (image && typeof image["object_path"] === "string") coverPath = image["object_path"];
    } catch { /* cover optional */ }
    return { id, name, city, commune, category, cover_path: coverPath };
  }));
  if (offerCards.length === 0 && !wantsMedia && businesses.length === 1 && businesses[0]) {
    const solo = businesses[0];
    const rpc = rpcForCategory[solo.category];
    if (rpc) {
      const items = await input.loadDetails(rpc, solo.id).catch(() => []);
      for (const item of items.slice(0, 8)) {
        const name = item["name"];
        const price = item["price_cents"] ?? item["nightly_cents"];
        if (typeof name !== "string" || typeof price !== "number" || !Number.isFinite(price)) continue;
        const priceLabel = `${money.format(price / 100)}${typeof item["nightly_cents"] === "number" ? " / nuit" : ""}`;
        const description = typeof item["description"] === "string" ? item["description"].trim() : "";
        const imagePath = typeof item["image_path"] === "string" ? item["image_path"].trim() : "";
        offerCards.push({
          id: typeof item["id"] === "string" ? item["id"] : name,
          name,
          price_label: priceLabel,
          description,
          image_path: imagePath,
          business_id: solo.id,
          business_name: solo.name,
        });
      }
    }
  }
  const interactiveMode: "form" | "media_carousel" | "offers_carousel" | "details" | "discover" | "none" =
    wantsMedia
      ? "media_carousel"
      : offerCards.length >= 2
        ? "offers_carousel"
        : intent === "details"
          ? "details"
          : businesses.length > 0
            ? "discover"
            : "none";

  const composed = await composeReply({
    apiKey: input.apiKey,
    message: input.message,
    previous: input.previous,
    instructions: operatorInstructions,
    snippet,
    facts,
    ...(input.fetchImpl ? { fetchImpl: input.fetchImpl } : {}),
  });
  const usage = mergeUsage(mergeUsage(classify.usage, actionUsage), composed.usage);
  if (composed.error || !composed.configured) {
    return { ...composed, text: formatForWhatsApp(composed.text || facts.slice(0, 900)), usage, media, formBusinessId, formCategory, businesses, offers: offerCards, interactiveMode };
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
