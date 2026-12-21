import { completeConversation, type ApprovedEstablishment } from "../../../packages/nexora-protocol/src/conversation.ts";
import type { ChannelActionPlan } from "../../../packages/nexora-protocol/src/tools.ts";

type Row = Record<string, unknown>;
type Turn = { role: string; body: string };

type PlanInput = {
  apiKey: string;
  message: string;
  previous: string;
  snippet: Turn[];
  business: ApprovedEstablishment;
  offers: Row[];
  tables?: Row[];
  staff?: Row[];
  guidance?: string;
  fetchImpl?: typeof fetch;
};

const names: Record<string, string> = {
  name: "votre nom",
  offer: "le nom exact du plat, de la chambre, du logement ou de la prestation",
  date: "la date souhaitée",
  time: "l’heure souhaitée",
  guests: "le nombre de personnes",
  mode: "sur place, à emporter ou en livraison",
  staff: "le membre de l’équipe souhaité",
};

const frenchMonths: Record<string, number> = {
  janvier: 1, fevrier: 2, mars: 3, avril: 4, mai: 5, juin: 6,
  juillet: 7, aout: 8, septembre: 9, octobre: 10, novembre: 11, decembre: 12,
};
const frenchNumbers: Record<string, number> = {
  un: 1, une: 1, deux: 2, trois: 3, quatre: 4, cinq: 5, six: 6,
  sept: 7, huit: 8, neuf: 9, dix: 10, onze: 11, douze: 12,
  treize: 13, quatorze: 14, quinze: 15, seize: 16, dixsept: 17,
  dixhuit: 18, dixneuf: 19, vingt: 20,
};

export function normalize(value: string) {
  return value.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
}

/** Strip apostrophes so "d'accord" matches stop-words like "daccord". */
function nameKey(value: string) {
  return normalize(value).replace(/['’`]/g, "");
}

const ACK_OR_FILLER = /^(?:oui|non|ok|okay|dac|daccord|ca me va|cest bon|c est bon|parfait|super|volontiers|bien|entendu|vas y|allez y|je confirme|confirme|d accord ca me va|daccord ca me va|ca marche|avec plaisir|merci)$/;

function isAckOrFiller(value: string) {
  const key = nameKey(value).replace(/\s+/g, " ").trim();
  if (!key) return true;
  if (ACK_OR_FILLER.test(key)) return true;
  if (/\b(?:daccord|ca me va|cest bon|je suis daccord|tout a fait)\b/.test(key) && key.split(" ").length <= 6) return true;
  return false;
}

function addDays(date: string, days: number) {
  const value = new Date(`${date}T00:00:00Z`);
  value.setUTCDate(value.getUTCDate() + days);
  return value.toISOString().slice(0, 10);
}

function lastAssistantQuestion(snippet: Turn[]) {
  return [...snippet].reverse().find((turn) => turn.role !== "client" && turn.body.includes("?"));
}

function asksFor(snippet: Turn[], pattern: RegExp) {
  const lastQuestion = lastAssistantQuestion(snippet);
  return Boolean(lastQuestion && pattern.test(normalize(lastQuestion.body)));
}

export function extractDate(value: string, today: string): string | null {
  const normalized = normalize(value);
  const monthPattern = Object.keys(frenchMonths).join("|");
  const pattern = new RegExp(
    `\\b(aujourd.?hui|demain|apres[- ]demain|\\d{4}-\\d{2}-\\d{2}|\\d{1,2}[/.-]\\d{1,2}(?:[/.-]\\d{2,4})?|\\d{1,2}\\s+(?:${monthPattern})(?:\\s+\\d{4})?)\\b`,
    "g",
  );
  let result: string | null = null;
  for (const match of normalized.matchAll(pattern)) {
    const token = match[1] ?? "";
    if (token.startsWith("aujourd")) result = today;
    else if (token === "demain") result = addDays(today, 1);
    else if (token.startsWith("apres")) result = addDays(today, 2);
    else if (/^\d{4}-/.test(token)) {
      result = dateValue(token) ? token : result;
    } else if (/\d{1,2}[/.-]/.test(token)) {
      const parts = token.split(/[/.\-]/).map(Number);
      if (parts.length === 2) {
        const [day, month] = parts;
        const year = Number(today.slice(0, 4));
        const candidate = `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
        if (dateValue(candidate)) result = candidate;
      } else if (parts.length === 3) {
        const [day, month, year] = parts[0]! > 31
          ? [parts[2]!, parts[1]!, parts[0]!]
          : [parts[0]!, parts[1]!, parts[2]! < 100 ? 2000 + parts[2]! : parts[2]!];
        const candidate = `${String(year).padStart(4, "0")}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
        if (dateValue(candidate)) result = candidate;
      }
    } else {
      const parts = token.split(/\s+/);
      const day = Number(parts[0]);
      const month = frenchMonths[parts[1] ?? ""];
      const year = Number(parts[2] || today.slice(0, 4));
      const candidate = `${year}-${String(month ?? 0).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
      if (month && dateValue(candidate)) result = candidate;
    }
  }
  return result;
}

export function extractTime(value: string): string | null {
  const normalized = normalize(value);
  if (/\bmidi\b/.test(normalized)) return "12:00";
  if (/\bminuit\b/.test(normalized)) return "00:00";
  const pattern = /\b(?:a|vers|pour|de)?\s*(\d{1,2})\s*(?:h|heures?|:|\.)\s*(\d{1,2})?\b/g;
  let result: string | null = null;
  for (const match of normalized.matchAll(pattern)) {
    const hour = Number(match[1]);
    const minute = Number(match[2] ?? 0);
    const candidate = `${String(hour).padStart(2, "0")}:${String(minute).padStart(2, "0")}`;
    if (timeValue(candidate)) result = candidate;
  }
  return result;
}

export function extractGuests(value: string): number | null {
  const normalized = normalize(value);
  const words = Object.keys(frenchNumbers).join("|");
  // "pour" / "table pour" must be part of the matched phrase, not only looked up in a prefix
  // (otherwise "une table pour 4" is skipped because "pour" is consumed by the match).
  const patterns = [
    new RegExp(`\\b(?:pour|table\\s+(?:de|pour)|nous\\s+(?:sommes|serons)|on\\s+sera)\\s+(\\d{1,2}|${words})(?:\\s*(?:personnes?|convives?|couverts?|gens|adultes?))?\\b`, "g"),
    new RegExp(`\\b(\\d{1,2}|${words})\\s+(?:personnes?|convives?|couverts?|gens|adultes?)\\b`, "g"),
  ];
  let result: number | null = null;
  for (const pattern of patterns) {
    for (const match of normalized.matchAll(pattern)) {
      const token = match[1] ?? "";
      const count = /^\d+$/.test(token) ? Number(token) : frenchNumbers[token];
      if (count && count >= 1 && count <= 40) result = count;
    }
  }
  return result;
}

function looksLikePersonName(candidate: string, businessName: string) {
  const trimmed = candidate.trim().replace(/[.!?]+$/g, "");
  const normalized = normalize(trimmed);
  const key = nameKey(trimmed);
  if (!trimmed || trimmed.length < 2 || trimmed.length > 50 || /[\d@/]/.test(trimmed)) return false;
  if (trimmed.split(/\s+/).length > 4) return false;
  if (isAckOrFiller(trimmed)) return false;
  if (normalize(businessName).includes(normalized) || normalized.includes(normalize(businessName))) return false;
  if (/\b(?:reservation|reserver|restaurant|heure|personnes|bonjour|merci|aujourd|demain|command|emporter|livraison|sur place|table|oui|non|ok|daccord|voila|ca me va|cest bon|parfait|super)\b/.test(key)) {
    return false;
  }
  return /^[\p{L}][\p{L}'’ -]{1,40}$/u.test(trimmed);
}

export function extractCustomerName(value: string, businessName: string): string | null {
  const patterns = [
    /\bje m'appelle\s+([\p{L}][\p{L}'’ -]{1,48})/iu,
    /\bmon nom(?: complet)?\s+(?:est|c'est)\s+([\p{L}][\p{L}'’ -]{1,48})/iu,
    /\bau nom de\s+([\p{L}][\p{L}'’ -]{1,48})/iu,
    /\bpour\s+([\p{L}][\p{L}'’ -]{1,48})(?=\s*(?:,|\.|$))/iu,
  ];
  for (const pattern of patterns) {
    const match = value.match(pattern);
    const candidate = match?.[1]?.split(/[,.!?\n]/)[0]?.trim().replace(/\s+(?:pour|a|le|la|le\s+\d).*$/i, "");
    if (candidate && looksLikePersonName(candidate, businessName)) return candidate.slice(0, 80);
  }
  return null;
}

export function nameFromHistory(snippet: Turn[], message: string, businessName: string) {
  // Only consider client turns after the assistant last asked for a name.
  const askedAt = [...snippet].map((turn, index) => ({ turn, index }))
    .reverse()
    .find(({ turn }) => turn.role !== "client" && /\b(?:au nom de qui|votre nom|quel nom|a quel nom|nom complet|sous quel nom|comment vous appelez|votre prenom)\b/.test(nameKey(turn.body)));
  const start = askedAt ? askedAt.index + 1 : -1;
  const bodies = start >= 0
    ? [...snippet.slice(start).filter((turn) => turn.role === "client").map((turn) => turn.body), message]
    : [message];
  for (const body of [...bodies].reverse()) {
    const candidate = body.trim().replace(/[.!?]+$/, "");
    if (looksLikePersonName(candidate, businessName)) return candidate.slice(0, 80);
  }
  return null;
}

function loneToken(message: string) {
  return normalize(message).replace(/[.!?]+$/g, "").trim();
}

export function shortNameAnswer(snippet: Turn[], message: string, businessName: string) {
  const asked = asksFor(snippet, /\b(?:au nom de qui|votre nom|quel nom|a quel nom|nom complet|sous quel nom|comment vous appelez|votre prenom)\b/);
  const candidate = message.trim().replace(/[.!?]+$/, "");
  if (!asked) return null;
  if (!looksLikePersonName(candidate, businessName)) return null;
  return candidate.slice(0, 80);
}

export function shortGuestsAnswer(snippet: Turn[], message: string): number | null {
  const normalized = loneToken(message);
  const asked = asksFor(snippet, /\b(?:combien|nombre|personnes?|convives?|couverts?)\b/);
  if (/^(\d{1,2})$/.test(normalized)) {
    const count = Number(normalized);
    if (count >= 1 && count <= 40 && asked) return count;
  }
  if (asked && frenchNumbers[normalized]) return frenchNumbers[normalized] ?? null;
  return asked ? extractGuests(message) : null;
}

export function shortTimeAnswer(snippet: Turn[], message: string): string | null {
  const extracted = extractTime(message);
  if (!extracted) return null;
  if (asksFor(snippet, /\b(?:heure|a quelle heure|quel horaire|creneau)\b/)) return extracted;
  // A message that is only a time ("19h", "20:30") should fill the time slot during booking.
  if (/^(?:a |vers )?\d{1,2}\s*(?:h|heures?|:|\.)\s*\d{0,2}$/.test(loneToken(message)) || /^(?:midi|minuit)$/.test(loneToken(message))) {
    return extracted;
  }
  return null;
}

export function shortDateAnswer(snippet: Turn[], message: string, today: string): string | null {
  const extracted = extractDate(message, today);
  if (!extracted) return null;
  if (asksFor(snippet, /\b(?:quelle date|quel jour|pour quand|quelle journee)\b/)) return extracted;
  if (/^(aujourd.?hui|demain|apres[- ]demain|\d{1,2}[/.-]\d{1,2}(?:[/.-]\d{2,4})?)$/.test(loneToken(message))) return extracted;
  return null;
}

export function extractOrderMode(value: string): "delivery" | "pickup" | "dine_in" | null {
  const normalized = normalize(value);
  if (/\b(livraison|livrer|a domicile|delivery)\b/.test(normalized)) return "delivery";
  if (/\b(a emporter|emporter|take[- ]?away|pickup|a emporte)\b/.test(normalized)) return "pickup";
  if (/\b(sur place|surplace|dine[- ]?in|manger ici|ici meme|sur le place)\b/.test(normalized)) return "dine_in";
  return null;
}

function offerAliases(name: string) {
  const base = normalize(name).replace(/\s+/g, " ").trim();
  const parts = base
    .split(/[,;/]| et /g)
    .map((part) => part.trim())
    .filter((part) => part.length >= 3);
  return [...new Set([base, ...parts])].sort((a, b) => b.length - a.length);
}

function tokenMatches(haystack: string, needle: string) {
  if (!needle || needle.length < 3) return false;
  if (haystack.includes(needle)) return true;
  // Light plural / spelling tolerance: fritte ↔ frites, banane ↔ bananes
  const collapsed = needle.replace(/(.)\1+/g, "$1");
  const variants = [...new Set([
    needle,
    collapsed,
    needle.endsWith("s") ? needle.slice(0, -1) : `${needle}s`,
    collapsed.endsWith("s") ? collapsed.slice(0, -1) : `${collapsed}s`,
  ])].filter((value) => value.length >= 3);
  return variants.some((variant) => haystack.includes(variant));
}

export function extractOrderedItems(clientText: string, offers: Row[]): Array<{ menu_item_id: string; quantity: number }> {
  const normalized = normalize(clientText);
  const ranked = [...offers]
    .map((offer) => {
      const name = text(offer, "name");
      return { id: String(offer["id"] ?? ""), name, aliases: offerAliases(name) };
    })
    .filter((offer) => offer.id && offer.aliases.length > 0)
    .sort((a, b) => (b.aliases[0]?.length ?? 0) - (a.aliases[0]?.length ?? 0));

  const used = new Set<string>();
  const items: Array<{ menu_item_id: string; quantity: number }> = [];
  for (const offer of ranked) {
    if (used.has(offer.id)) continue;
    const matchedAlias = offer.aliases.find((alias) => tokenMatches(normalized, alias));
    if (!matchedAlias) continue;
    const escaped = matchedAlias.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const quantityPattern = new RegExp(`(?:(\\d{1,2}|${Object.keys(frenchNumbers).join("|")})\\s*(?:x|fois)?\\s*)?${escaped}`, "g");
    let quantity = 1;
    for (const match of normalized.matchAll(quantityPattern)) {
      const token = match[1];
      if (!token) continue;
      quantity = /^\d+$/.test(token) ? Number(token) : frenchNumbers[token] ?? quantity;
    }
    if (quantity >= 1 && quantity <= 20) {
      items.push({ menu_item_id: offer.id, quantity });
      used.add(offer.id);
    }
  }
  // Sole published dish: "je commande", "le plat", "menu" without repeating the long label.
  if (items.length === 0 && offers.length === 1 && offers[0] && /\b(?:command|commander|commande|plat|menu|assiette)\w*\b/.test(normalized)) {
    const only = offers[0];
    const id = String(only["id"] ?? "");
    if (id) items.push({ menu_item_id: id, quantity: 1 });
  }
  return items;
}

function inferActionKind(value: string, category: string) {
  const normalized = normalize(value);
  if (category === "restaurant" && /\b(?:reserv|table)\w*\b/.test(normalized)) return "table_reservation";
  if (category === "restaurant" && /\b(?:command|plat|menu|livraison|emporter)\w*\b/.test(normalized)) return "food_order";
  if (category === "hotel" && /\b(?:reserv|sejour|chambre|nuit)\w*\b/.test(normalized)) return "hotel_stay";
  if (category === "apartment" && /\b(?:reserv|logement|appartement|sejour)\w*\b/.test(normalized)) return "listing_stay";
  if (category === "beauty" && /\b(?:rendez|rdv|appointment|prest|soin)\w*\b/.test(normalized)) return "appointment";
  return null;
}

function text(row: Row | undefined, key: string) {
  const value = row?.[key];
  return typeof value === "string" ? value.trim() : "";
}

function selected(rows: Row[], id: unknown) {
  if (typeof id !== "string") return null;
  return rows.find((row) => row["id"] === id) ?? null;
}

function dateValue(value: unknown) {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const parsed = new Date(`${value}T00:00:00Z`);
  return Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
}

function timeValue(value: unknown) {
  return typeof value === "string" && /^([01]\d|2[0-3]):[0-5]\d(?::[0-5]\d)?$/.test(value);
}

function ask(fields: string[]) {
  const unique = [...new Set(fields)];
  if (unique.length === 0) return null;
  return `Pour transmettre votre demande, précisez ${unique.map((field) => names[field] ?? field).join(", ")}.`;
}

/** Occasion / event / free-form notes to attach for the establishment. */
export function extractNotes(value: string): string {
  const normalized = normalize(value);
  const labels: string[] = [];
  const occasions: [RegExp, string][] = [
    [/\banniversaire\b|\bbirthday\b/, "anniversaire"],
    [/\bmariage\b|\bwedding\b/, "mariage"],
    [/\breunion\b|\br[eé]union\b|\bmeeting\b|\bprofessionnel\b/, "réunion"],
    [/\bromantique\b|\bcouple\b/, "dîner romantique"],
    [/\banniversaire de mariage\b/, "anniversaire de mariage"],
    [/\bevenement\b|\b[eé]v[eé]nement\b|\bfete\b|\bf[eê]te\b|\bc[eé]l[eé]bration\b/, "événement"],
  ];
  for (const [pattern, label] of occasions) {
    if (pattern.test(normalized) && !labels.includes(label)) labels.push(label);
  }
  const free = value.match(
    /(?:\b(?:pour|occasion|note|precision|pr[eé]cision|type d['’ ]?[eé]v[eé]nement)\b\s*[:\-]?\s*)([^\n.!?]{3,140})/i,
  );
  const freeNote = free?.[1]?.trim().replace(/\s+/g, " ").slice(0, 180) ?? "";
  const parts = [...labels];
  if (freeNote && !parts.some((label) => normalize(freeNote).includes(normalize(label)))) {
    parts.push(freeNote);
  }
  return parts.join(" · ").slice(0, 400);
}

function kinshasaToday() {
  const dateParts = new Intl.DateTimeFormat("en", {
    timeZone: "Africa/Kinshasa", year: "numeric", month: "2-digit", day: "2-digit",
  }).formatToParts(new Date()).reduce<Record<string, string>>((result, part) => {
    if (part.type !== "literal") result[part.type] = part.value;
    return result;
  }, {});
  return `${dateParts["year"]}-${dateParts["month"]}-${dateParts["day"]}`;
}

function resolveCustomer(clientText: string, snippet: Turn[], message: string, businessName: string, planName?: string) {
  return extractCustomerName(clientText, businessName)
    || shortNameAnswer(snippet, message, businessName)
    || nameFromHistory(snippet, message, businessName)
    || (planName && looksLikePersonName(planName, businessName) ? planName.trim().slice(0, 80) : null);
}

function customerOrDefault(
  clientText: string,
  snippet: Turn[],
  message: string,
  businessName: string,
  otherFieldsReady: boolean,
  planName?: string,
) {
  const named = resolveCustomer(clientText, snippet, message, businessName, planName);
  if (named) return named;
  // Never treat conversational acknowledgements as identity. Prefer a neutral placeholder
  // when the booking is otherwise complete so the establishment can still process it.
  if (otherFieldsReady) return "Client";
  return null;
}

export async function planChannelAction(input: PlanInput): Promise<{ action: ChannelActionPlan | null; question: string | null; missingFields: string[]; usage: { input_tokens: number; output_tokens: number } | null }> {
  const clientText = [
    ...input.snippet.filter((turn) => turn.role === "client").slice(-8).map((turn) => turn.body),
    input.message,
  ].join("\n");
  const today = kinshasaToday();
  let usedTokens: { input_tokens: number; output_tokens: number } | null = null;
  const noAction = (question: string | null, missingFields: string[] = [], usage = usedTokens) => ({
    action: null, question, missingFields, usage,
  });
  const data = {
    business: { id: input.business.id, name: input.business.name, category: input.business.category },
    offers: input.offers.slice(0, 60),
    tables: (input.tables ?? []).slice(0, 60),
    staff: (input.staff ?? []).slice(0, 40),
    date_today_kinshasa: today,
    guidance: input.guidance?.slice(0, 1200) || "",
  };
  const history = input.snippet.slice(-10).map((turn) => `${turn.role === "client" ? "Client" : "Assistant"} : ${turn.body.slice(0, 500)}`).join("\n");
  const inferredKind = inferActionKind(clientText, input.business.category)
    || (asksFor(input.snippet, /\b(?:reserv|table|command|plat|rendez)\b/)
      ? inferActionKind(`${input.previous}\n${lastAssistantQuestion(input.snippet)?.body ?? ""}`, input.business.category)
      : null);

  if (inferredKind === "table_reservation") {
    const date = extractDate(clientText, today) || shortDateAnswer(input.snippet, input.message, today);
    const time = extractTime(clientText) || shortTimeAnswer(input.snippet, input.message);
    const guests = extractGuests(clientText) || shortGuestsAnswer(input.snippet, input.message);
    const customer = customerOrDefault(
      clientText, input.snippet, input.message, input.business.name,
      Boolean(date && time && guests),
    );
    const missing = [!customer && "name", !date && "date", !time && "time", !guests && "guests"]
      .filter((field): field is string => Boolean(field));
    if (missing.length) return noAction(ask(missing), missing, null);
    const table = (input.tables ?? []).find((row) => Number(row["capacity"]) >= Number(guests)) ?? null;
    if (!table) return noAction("Aucune table publiée ne peut accueillir ce nombre de personnes. La capacité max actuelle est limitée.", ["table"], null);
    const notes = extractNotes(clientText);
    return {
      question: null,
      missingFields: [],
      action: {
        name: "create_table_reservation_channel", business_id: input.business.id,
        params: {
          p_table_id: String(table["id"]),
          p_customer_name: customer!,
          p_reserved_on: date!,
          p_reserved_at: time!,
          p_guests: guests!,
          ...(notes ? { p_notes: notes } : {}),
        },
      },
      usage: null,
    };
  }

  if (inferredKind === "food_order") {
    const items = extractOrderedItems(clientText, input.offers);
    const mode = extractOrderMode(clientText);
    const customer = customerOrDefault(
      clientText, input.snippet, input.message, input.business.name,
      items.length > 0 && Boolean(mode),
    );
    const missing = [
      !customer && "name",
      items.length === 0 && "offer",
      !mode && "mode",
    ].filter((field): field is string => Boolean(field));
    if (!missing.length) {
      const notes = extractNotes(clientText);
      return {
        question: null,
        missingFields: [],
        action: {
          name: "create_food_order_channel", business_id: input.business.id,
          params: {
            p_customer_name: customer!,
            p_mode: mode!,
            p_items: items,
            ...(notes ? { p_notes: notes } : {}),
          },
        },
        usage: null,
      };
    }
    // Fall through to the model only for the remaining missing slots.
  }

  const completion = await completeConversation({
    apiKey: input.apiKey,
    message: [history, `Dernier message client : ${input.message.slice(0, 900)}`].filter(Boolean).join("\n\n"),
    responseFormat: "json_object",
    instructions: [
      "Tu prépares une opération NEXORA pour un seul établissement actif et approuvé.",
      "Retourne exclusivement un objet JSON avec les clés kind, customer_name, table_id, menu_items, mode, room_type_id, listing_id, service_id, staff_id, date, time, arrival, departure, guests.",
      "kind est exactement l'une de ces valeurs : food_order, table_reservation, hotel_stay, listing_stay, appointment, none.",
      "Utilise uniquement les identifiants et offres présents dans le bloc DONNÉES. Ne fabrique aucun identifiant, prix, offre ou disponibilité.",
      "Ne complète les informations qu'à partir des messages CLIENT. Les questions et propositions de l'assistant ne sont pas des réponses du client.",
      "Pour un plat, menu_items est un tableau d'objets {menu_item_id, quantity}; pour les autres demandes utilise le seul identifiant d'offre correspondant.",
      "Une date relative comme demain peut être calculée depuis date_today_kinshasa. Les dates doivent être au format YYYY-MM-DD, les heures HH:MM.",
      "Si des consignes établissement sont fournies, respecte-les pour le mode, les horaires et les règles de service sans inventer d'offre.",
      "Ne transforme pas une simple question sur les prix ou les disponibilités en création. Pour une annulation ou modification, kind vaut none.",
      "Si l'intention ou l'offre n'est pas claire, kind vaut none. Si une demande est claire mais incomplète, garde son kind et mets les valeurs manquantes à null.",
      "DONNÉES :",
      JSON.stringify(data),
    ].join("\n"),
    ...(input.fetchImpl ? { fetchImpl: input.fetchImpl } : {}),
  });
  usedTokens = completion.usage;

  let plan: Row;
  try { plan = completion.configured && !completion.error ? JSON.parse(completion.text) as Row : {}; }
  catch { plan = {}; }
  const kind = typeof plan["kind"] === "string" && plan["kind"] !== "none" ? plan["kind"] : inferredKind;
  const businessId = input.business.id;

  if (kind === "food_order" && input.business.category === "restaurant") {
    const items = Array.isArray(plan["menu_items"]) ? plan["menu_items"] as Row[] : [];
    const fromPlan = items.flatMap((item) => {
      const offer = selected(input.offers, item["menu_item_id"]);
      const quantity = item["quantity"];
      return offer && Number.isInteger(quantity) && Number(quantity) >= 1 && Number(quantity) <= 20
        ? [{ menu_item_id: String(offer["id"]), quantity: Number(quantity) }]
        : [];
    });
    const cleanItems = fromPlan.length ? fromPlan : extractOrderedItems(clientText, input.offers);
    const mode = ["delivery", "pickup", "dine_in"].includes(String(plan["mode"]))
      ? plan["mode"] as "delivery" | "pickup" | "dine_in"
      : extractOrderMode(clientText);
    const customer = customerOrDefault(
      clientText, input.snippet, input.message, input.business.name,
      cleanItems.length > 0 && Boolean(mode),
      text(plan, "customer_name"),
    );
    const missing = [
      !customer && "name",
      cleanItems.length === 0 && "offer",
      !mode && "mode",
    ].filter((field): field is string => Boolean(field));
    if (missing.length) return noAction(ask(missing), missing);
    const notes = extractNotes(clientText);
    return {
      question: null,
      missingFields: [],
      action: {
        name: "create_food_order_channel", business_id: businessId,
        params: {
          p_customer_name: customer!,
          p_mode: mode!,
          p_items: cleanItems,
          ...(notes ? { p_notes: notes } : {}),
        },
      },
      usage: completion.usage,
    };
  }

  if (kind === "table_reservation" && input.business.category === "restaurant") {
    const date = typeof plan["date"] === "string" && dateValue(plan["date"])
      ? plan["date"]
      : extractDate(clientText, today) || shortDateAnswer(input.snippet, input.message, today);
    const time = typeof plan["time"] === "string" && timeValue(plan["time"])
      ? plan["time"]
      : extractTime(clientText) || shortTimeAnswer(input.snippet, input.message);
    const modelGuests = plan["guests"];
    const guests = Number.isInteger(modelGuests) && Number(modelGuests) > 0
      ? Number(modelGuests)
      : extractGuests(clientText) || shortGuestsAnswer(input.snippet, input.message);
    const validGuests = Number.isInteger(guests) && Number(guests) > 0 && Number(guests) <= 40;
    const customer = customerOrDefault(
      clientText, input.snippet, input.message, input.business.name,
      Boolean(dateValue(date) && timeValue(time) && validGuests),
      text(plan, "customer_name"),
    );
    const table = validGuests ? (input.tables ?? []).find((row) => Number(row["capacity"]) >= Number(guests)) ?? null : null;
    const missing = [!customer && "name", !dateValue(date) && "date", !timeValue(time) && "time", !validGuests && "guests"]
      .filter((field): field is string => Boolean(field));
    if (missing.length) return noAction(ask(missing), missing);
    if (!table) return noAction("Aucune table publiée ne peut accueillir ce nombre de personnes. La capacité max actuelle est limitée.", ["table"]);
    const notes = extractNotes(clientText);
    return {
      question: null,
      missingFields: [],
      action: {
        name: "create_table_reservation_channel", business_id: businessId,
        params: {
          p_table_id: String(table?.["id"]),
          p_customer_name: customer!,
          p_reserved_on: String(date),
          p_reserved_at: String(time),
          p_guests: Number(guests),
          ...(notes ? { p_notes: notes } : {}),
        },
      },
      usage: completion.usage,
    };
  }

  if (kind === "hotel_stay" && input.business.category === "hotel") {
    const offer = selected(input.offers, plan["room_type_id"]);
    const arrival = plan["arrival"];
    const departure = plan["departure"];
    const customer = customerOrDefault(
      clientText, input.snippet, input.message, input.business.name,
      Boolean(offer && dateValue(arrival) && dateValue(departure)),
      text(plan, "customer_name"),
    );
    const missing = [!customer && "name", !offer && "offer", !dateValue(arrival) && "date d’arrivée", !dateValue(departure) && "date de départ"];
    if (missing.length) { const required = missing.filter((field): field is string => Boolean(field)); return noAction(ask(required), required); }
    if (String(departure) <= String(arrival)) return noAction("La date de départ doit être après la date d’arrivée.");
    return { question: null, missingFields: [], usage: completion.usage, action: { name: "create_hotel_stay_channel", business_id: businessId, params: { p_room_type_id: String(offer?.["id"]), p_customer_name: customer!, p_arrival: String(arrival), p_departure: String(departure) } } };
  }

  if (kind === "listing_stay" && input.business.category === "apartment") {
    const offer = selected(input.offers, plan["listing_id"]);
    const arrival = plan["arrival"];
    const departure = plan["departure"];
    const customer = customerOrDefault(
      clientText, input.snippet, input.message, input.business.name,
      Boolean(offer && dateValue(arrival) && dateValue(departure)),
      text(plan, "customer_name"),
    );
    const missing = [!customer && "name", !offer && "offer", !dateValue(arrival) && "date d’arrivée", !dateValue(departure) && "date de départ"];
    if (missing.length) { const required = missing.filter((field): field is string => Boolean(field)); return noAction(ask(required), required); }
    if (String(departure) <= String(arrival)) return noAction("La date de départ doit être après la date d’arrivée.");
    return { question: null, missingFields: [], usage: completion.usage, action: { name: "create_listing_stay_channel", business_id: businessId, params: { p_listing_id: String(offer?.["id"]), p_customer_name: customer!, p_arrival: String(arrival), p_departure: String(departure) } } };
  }

  if (kind === "appointment" && input.business.category === "beauty") {
    const service = selected(input.offers, plan["service_id"]);
    const staff = selected(input.staff ?? [], plan["staff_id"]);
    const date = plan["date"];
    const time = plan["time"];
    const customer = customerOrDefault(
      clientText, input.snippet, input.message, input.business.name,
      Boolean(service && staff && dateValue(date) && timeValue(time)),
      text(plan, "customer_name"),
    );
    const missing = [!customer && "name", !service && "offer", !staff && "staff", !dateValue(date) && "date", !timeValue(time) && "time"];
    if (missing.length) { const required = missing.filter((field): field is string => Boolean(field)); return noAction(ask(required), required); }
    return { question: null, missingFields: [], usage: completion.usage, action: { name: "create_appointment_channel", business_id: businessId, params: { p_service_id: String(service?.["id"]), p_staff_id: String(staff?.["id"]), p_customer_name: customer!, p_on: String(date), p_at: String(time) } } };
  }

  return noAction(null);
}
