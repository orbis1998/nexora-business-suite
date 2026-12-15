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

function isBriefGreeting(message: string) {
  const compact = normalize(message).replace(/[!?.…,]/g, " ").replace(/\s+/g, " ").trim();
  if (!compact || compact.length > 48) return false;
  return /^(bonjour|salut|bjr|hello|bonsoir|coucou|hey|bonne journee|bonne soiree)(\s+(monsieur|madame|nexora|la|le))*$/.test(compact);
}

function isActionRequest(message: string) {
  const value = normalize(message).replace(/\s+/g, " ").trim();
  if (/\b(?:annul|modifi|changer|deplac)\w*\b/.test(value)) return false;
  return /\b(?:je (?:veux|voudrais|souhaite|desire) (?:faire (?:une )?reservation|reserver|commander|passer commande|prendre rendez[- ]?vous)|j'aimerais (?:reserver|commander|prendre rendez[- ]?vous)|je reserve\b|nous (?:voulons|voudrions|souhaitons) (?:reserver|commander)|(?:reserver|reservation) (?:une table|un hotel|un logement|pour|le|a|au|du)|faire (?:une )?reservation|passer commande|commander (?:un|une|des|le|la)|prendre rendez[- ]?vous|book (?:a table|for)|place an order)\b/.test(value);
}

function isActionFollowUp(snippet: Turn[], message: string) {
  const current = normalize(message).replace(/\s+/g, " ").trim();
  if (/^(?:non|pas vraiment|annul|laisse tomber|autre question)\b/.test(current)) return false;
  if (message.includes("?") || /^(?:pourquoi|comment|quel est|quelle est|ou est|combien (?:coute|coûte))\b/.test(current)) return false;
  const previousAssistant = [...snippet].reverse().find((turn) => turn.role !== "client");
  if (!previousAssistant) return false;
  const question = normalize(previousAssistant.body);
  const asksForBookingDetails = /\b(?:reserv|command|table|rendez vous|au nom de qui)\b/.test(question)
    && /\b(?:precis|indiqu|nom|date|heure|personne|combien|souhait|confirme|quel|quelle)\w*\b/.test(question);
  if (asksForBookingDetails) return true;
  const askedForBusiness = /\b(?:quel|quelle|indique|precise|nom)\w*\b/.test(question)
    && /\b(?:etablissement|restaurant|adresse)\b/.test(question);
  const priorBookingRequest = snippet.some((turn) => turn.role === "client" && isActionRequest(turn.body));
  if (askedForBusiness && priorBookingRequest) return true;
  const isWaitingForDetails = /\b(?:il me manque|precisez|indiquez|dites moi|pour continuer)\b/.test(question);
  return isWaitingForDetails && priorBookingRequest;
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
  if (field === "offer") return `Quel plat ou quelle offre de ${name} souhaitez-vous ?`;
  if (field === "mode") return `Vous préférez commander chez ${name} sur place, à emporter ou en livraison ?`;
  if (field === "staff") return `Avec quel membre de l’équipe de ${name} souhaitez-vous prendre rendez-vous ?`;
  if (field === "table") return "Je ne trouve pas de table adaptée pour le moment. Voulez-vous essayer un autre créneau ou un autre nombre de personnes ?";
  return `Que souhaitez-vous réserver chez ${name} ?`;
}

async function composeActionClarification(input: {
  apiKey: string;
  message: string;
  previous: string;
  snippet: Turn[];
  instructions: string;
  business?: ApprovedEstablishment;
  missingFields: string[];
  unavailable?: boolean;
  unavailableText?: string;
  fetchImpl?: typeof fetch;
}) {
  const fallback = actionQuestionFallback(input);
  if (input.unavailable) return fallback;
  const history = input.snippet.slice(-6).map((turn) => `${turn.role === "client" ? "Client" : "NEXORA"} : ${turn.body.slice(0, 240)}`).join("\n");
  const completion = await completeConversation({
    apiKey: input.apiKey,
    message: [
      `Historique récent :\n${history}`,
      `Dernière question de précision à poser : ${fallback}`,
      `Message du client : ${input.message.slice(0, 300)}`,
    ].filter(Boolean).join("\n\n"),
    instructions: [
      CONVERSATION_RULES,
      "Réponds par une seule question naturelle et très courte (une phrase, moins de 20 mots).",
      "Demande uniquement le premier renseignement manquant dans la question fournie. Ne demande pas à nouveau une information déjà donnée.",
      "N'annonce jamais qu'une demande est enregistrée, envoyée, confirmée ou validée.",
      "N'emploie aucun vocabulaire de programmation, de registre, de base de données ou de système.",
      "Respecte le ton, la langue et le vocabulaire des consignes opérateur ci-dessous, sans modifier le sens de la question.",
      input.instructions.trim() || "Ton professionnel, chaleureux et concis.",
      `Établissement autorisé : ${input.business?.name ?? "à préciser par le client"}.`,
    ].join("\n"),
    ...(input.fetchImpl ? { fetchImpl: input.fetchImpl } : {}),
  });
  const reply = completion.text.trim().replace(/^['"“”]+|['"“”]+$/g, "");
  if (completion.error || !completion.configured || !reply.includes("?") || reply.length > 180
      || /aucun établissement approuvé|registre|base de données|api|erreur|enregistrée|transmise|confirmée|validée/i.test(reply)) {
    return fallback;
  }
  return reply;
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

export async function groundedLiveReply(input: {
  apiKey: string;
  message: string;
  previous: string;
  instructions: string;
  snippet?: Turn[];
  catalog: ApprovedEstablishment[];
  loadDetails: (rpc: string, id: string) => Promise<Record<string, unknown>[]>;
  allowActions?: boolean;
  actionUnavailableMessage?: string;
  fetchImpl?: typeof fetch;
}) {
  const snippet = Array.isArray(input.snippet) ? input.snippet : [];
  const currentMatches = findBusinessMentions(input.message, input.catalog);
  const catalogForClassifier = currentMatches.length ? currentMatches : input.catalog;
  const suggestions = suggestedBusinesses(snippet, input.catalog);
  const actionFollowUp = isActionFollowUp(snippet, input.message);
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
  const ids = new Set(Array.isArray(choice.ids) ? choice.ids.slice(0, 4) : []);
  const classifiedBusinesses = input.catalog.filter((row) => ids.has(row.id));
  const found = currentMatches.length === 1
    ? currentMatches
    : intent === "action" && suggestions.length === 1
      ? suggestions
      : classifiedBusinesses;
  let action: ChannelActionPlan | null = null;
  let actionUsage: { input_tokens: number; output_tokens: number } | null = null;
  let clarification: { business?: ApprovedEstablishment; missingFields: string[]; unavailable?: boolean; unavailableText?: string } | null = null;
  if (isBriefGreeting(input.message) && !isActionRequest(input.message)) intent = "greeting";

  let facts: string = policy.none;
  if (intent === "discover") facts = listEstablishments(found) || policy.none;
  else if (intent === "none") facts = policy.none;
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
      const offers = rpc ? await input.loadDetails(rpc, business.id) : [];
      const tables = business.category === "restaurant" ? await input.loadDetails("get_public_restaurant_tables", business.id) : [];
      const staff = business.category === "beauty" ? await input.loadDetails("get_public_staff", business.id) : [];
      const plan = await planChannelAction({
        apiKey: input.apiKey,
        message: input.message,
        previous: input.previous,
        snippet,
        business,
        offers,
        tables,
        staff,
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
      }
    }
  } else if (intent === "details" && found.length === 1 && found[0]) {
    const row = found[0];
    const rpc = rpcForCategory[row.category];
    const items = rpc ? await input.loadDetails(rpc, row.id) : [];
    const offers = items.slice(0, 8).flatMap((item) => {
      const name = item["name"];
      const price = item["price_cents"] ?? item["nightly_cents"];
      if (typeof name !== "string" || typeof price !== "number" || !Number.isFinite(price)) return [];
      return [`• ${name} : ${money.format(price / 100)}${typeof item["nightly_cents"] === "number" ? " par nuit" : ""}`];
    });
    facts = [
      `${row.name}${row.commune || row.city ? ` — ${row.commune || row.city}` : ""}`,
      offers.join("\n") || "Aucune offre publiée dans NEXORA.",
    ].join("\n");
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

  if (action) {
    return {
      configured: true,
      text: "",
      model: classify.model,
      error: null,
      usage: mergeUsage(classify.usage, actionUsage),
      action,
    };
  }

  // Do not let free-form generation turn an incomplete or failed plan into a false booking confirmation.
  if (intent === "action") {
    const text = await composeActionClarification({
      apiKey: input.apiKey,
      message: input.message,
      previous: input.previous,
      snippet,
      instructions: input.instructions,
      ...(clarification?.business ? { business: clarification.business } : {}),
      missingFields: clarification?.missingFields ?? ["intent"],
      ...(clarification?.unavailable ? { unavailable: true } : {}),
      ...(clarification?.unavailableText ? { unavailableText: clarification.unavailableText } : {}),
      ...(input.fetchImpl ? { fetchImpl: input.fetchImpl } : {}),
    });
    return {
      configured: true,
      text,
      model: classify.model,
      error: null,
      usage: mergeUsage(classify.usage, actionUsage),
    };
  }

  const composed = await composeReply({
    apiKey: input.apiKey,
    message: input.message,
    previous: input.previous,
    instructions: input.instructions,
    snippet,
    facts,
    ...(input.fetchImpl ? { fetchImpl: input.fetchImpl } : {}),
  });
  const usage = mergeUsage(mergeUsage(classify.usage, actionUsage), composed.usage);
  if (composed.error || !composed.configured) {
    return { ...composed, text: composed.text || facts.slice(0, 900), usage };
  }
  const text = composed.text.trim() || facts.slice(0, 900);
  return {
    configured: true,
    text,
    model: composed.model,
    error: null,
    usage,
  };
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
