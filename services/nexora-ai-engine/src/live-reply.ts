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
  none: "Le registre NEXORA ne contient aucun établissement actif et approuvé qui correspond à cette demande.",
  availability: "Je ne peux pas confirmer une disponibilité ici. Donnez le nom de l’établissement pour voir les offres publiées dans NEXORA.",
  action: "Il me manque le nom de l’établissement ou les informations nécessaires pour transmettre votre demande.",
} as const;
const money = new Intl.NumberFormat("fr-FR", { style: "currency", currency: "USD" });

type Turn = { role: string; body: string };

function normalize(value: string) {
  return value.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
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
  const previousAssistant = [...snippet].reverse().find((turn) => turn.role !== "client");
  if (!previousAssistant || !previousAssistant.body.includes("?")) return false;
  const question = normalize(previousAssistant.body);
  return /\b(?:reserv|command|table|rendez vous)\b/.test(question)
    && /\b(?:precis|indiqu|nom|date|heure|personne|combien|souhait|confirme)\w*\b/.test(question);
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
  const normalizeMsg = (value: string) => normalize(value);
  const current = normalizeMsg(input.message);
  const named = input.catalog.filter((row) => row.name.length > 2 && current.includes(normalizeMsg(row.name)));
  const catalog = named.length ? named : input.catalog;
  const snippet = Array.isArray(input.snippet) ? input.snippet : [];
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
      "greeting seulement pour une salutation sans demande ; si previous ou snippet montrent un échange en cours, préfère discover, details ou clarify.",
      JSON.stringify(catalog.map(({ id, name, category, city, commune }) => ({ id, name, category, city, commune }))),
    ].join("\n"),
    ...(input.fetchImpl ? { fetchImpl: input.fetchImpl } : {}),
  });
  if (classify.error || !classify.configured) return { ...classify, text: "" };
  let choice: { intent?: string; ids?: unknown[] } = {};
  try {
    choice = JSON.parse(classify.text.replace(/^```(?:json)?\s*|\s*```$/gi, "")) ?? {};
  } catch { /* clarification below */ }
  let intent = typeof choice.intent === "string" ? choice.intent : "clarify";
  if (isActionRequest(input.message) || isActionFollowUp(snippet, input.message)) intent = "action";
  const ids = new Set(Array.isArray(choice.ids) ? choice.ids.slice(0, 4) : []);
  const found = catalog.filter((row) => ids.has(row.id));
  let action: ChannelActionPlan | null = null;
  let actionUsage: { input_tokens: number; output_tokens: number } | null = null;
  if (intent === "greeting" && (input.previous.trim() || snippet.length > 0 || !isBriefGreeting(input.message))) {
    intent = found.length ? "discover" : current.length > 12 ? "clarify" : "discover";
  }

  let facts: string = policy.none;
  if (intent === "discover") facts = listEstablishments(found) || policy.none;
  else if (intent === "none") facts = policy.none;
  else if (intent === "availability") {
    facts = `${policy.availability}${found.length ? `\n\n${listEstablishments(found)}` : ""}`;
  } else if (intent === "action") {
    if (input.allowActions === false) {
      facts = input.actionUnavailableMessage ?? "L’enregistrement des commandes et réservations sur ce canal est désactivé. Le client peut contacter directement l’établissement depuis sa fiche NEXORA.";
    } else if (found.length !== 1 || !found[0]) {
      facts = "Pour transmettre la demande, indiquez le nom exact de l’établissement. Les demandes sont enregistrées uniquement auprès d’une fiche active et approuvée.";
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
      facts = plan.question ?? policy.action;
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
      "Salutation d'accueil pour un nouveau contact ou une reprise après silence.",
      catalog.length
        ? `Établissements actifs (exemples) :\n${listEstablishments(catalog.slice(0, 3))}`
        : policy.none,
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
    return {
      configured: true,
      text: facts.slice(0, 900),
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
