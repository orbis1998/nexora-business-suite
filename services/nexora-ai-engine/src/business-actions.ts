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

function normalize(value: string) {
  return value.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
}

function addDays(date: string, days: number) {
  const value = new Date(`${date}T00:00:00Z`);
  value.setUTCDate(value.getUTCDate() + days);
  return value.toISOString().slice(0, 10);
}

function extractDate(value: string, today: string): string | null {
  const normalized = normalize(value);
  const monthPattern = Object.keys(frenchMonths).join("|");
  const pattern = new RegExp(
    `\\b(aujourd.?hui|demain|apres[- ]demain|\\d{4}-\\d{2}-\\d{2}|\\d{1,2}[/.-]\\d{1,2}[/.-]\\d{4}|\\d{1,2}\\s+(?:${monthPattern})(?:\\s+\\d{4})?)\\b`,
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
      if (parts.length === 3) {
        const [day, month, year] = parts[0]! > 31
          ? [parts[2]!, parts[1]!, parts[0]!]
          : [parts[0]!, parts[1]!, parts[2]!];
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

function extractTime(value: string): string | null {
  const normalized = normalize(value);
  const pattern = /\b(?:a|vers|pour)?\s*(\d{1,2})\s*(?:h|heures?)(?:\s*(\d{1,2}))?\b/g;
  let result: string | null = null;
  for (const match of normalized.matchAll(pattern)) {
    const hour = Number(match[1]);
    const minute = Number(match[2] ?? 0);
    const candidate = `${String(hour).padStart(2, "0")}:${String(minute).padStart(2, "0")}`;
    if (timeValue(candidate)) result = candidate;
  }
  return result;
}

function extractGuests(value: string): number | null {
  const normalized = normalize(value);
  const words = Object.keys(frenchNumbers).join("|");
  const pattern = new RegExp(`\\b(?:(?:pour)\\s+)?(\\d{1,2}|${words})\\s*(personnes?|convives?|couverts?)?\\b`, "g");
  let result: number | null = null;
  for (const match of normalized.matchAll(pattern)) {
    const token = match[1] ?? "";
    const hasQualifier = Boolean(match[2]);
    const start = match.index ?? 0;
    const hasPour = /\bpour\s+$/.test(normalized.slice(Math.max(0, start - 8), start));
    if (!hasQualifier && !hasPour) continue;
    const count = /^\d+$/.test(token) ? Number(token) : frenchNumbers[token];
    if (count && count <= 40) result = count;
  }
  return result;
}

function extractCustomerName(value: string, businessName: string): string | null {
  const patterns = [
    /\bje m'appelle\s+([\p{L}][\p{L}'’ -]{1,48})/iu,
    /\bmon nom(?: complet)?\s+(?:est|c'est)\s+([\p{L}][\p{L}'’ -]{1,48})/iu,
    /\bau nom de\s+([\p{L}][\p{L}'’ -]{1,48})/iu,
  ];
  for (const pattern of patterns) {
    const match = value.match(pattern);
    const candidate = match?.[1]?.split(/[,.!?\n]/)[0]?.trim().replace(/\s+(?:pour|a|le|la|le\s+\d).*$/i, "");
    if (candidate && candidate.length >= 2) {
      const normalized = normalize(candidate);
      const knownBusiness = normalize(businessName);
      if (normalized.includes(knownBusiness) || knownBusiness.includes(normalized) || /^(?:l |le |la |les )?etablissement\b/.test(normalized)) continue;
      return candidate.slice(0, 80);
    }
  }
  return null;
}

function shortNameAnswer(snippet: Turn[], message: string, businessName: string) {
  const lastQuestion = [...snippet].reverse().find((turn) => turn.role !== "client" && turn.body.includes("?"));
  if (!lastQuestion || !/\b(?:au nom de qui|votre nom|quel nom|a quel nom|nom complet)\b/.test(normalize(lastQuestion.body))) return null;
  const candidate = message.trim().replace(/[.!?]+$/, "");
  const normalized = normalize(candidate);
  if (!candidate || candidate.length > 50 || /[\d@/]/.test(candidate)) return null;
  if (normalize(businessName).includes(normalized) || normalized.includes(normalize(businessName))) return null;
  if (/\b(?:reservation|reserver|restaurant|heure|personnes|bonjour|merci|aujourd|demain)\b/.test(normalized)) return null;
  return candidate;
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

export async function planChannelAction(input: PlanInput): Promise<{ action: ChannelActionPlan | null; question: string | null; missingFields: string[]; usage: { input_tokens: number; output_tokens: number } | null }> {
  const clientText = [
    ...input.snippet.filter((turn) => turn.role === "client").slice(-8).map((turn) => turn.body),
    input.message,
  ].join("\n");
  const dateParts = new Intl.DateTimeFormat("en", {
    timeZone: "Africa/Kinshasa", year: "numeric", month: "2-digit", day: "2-digit",
  }).formatToParts(new Date()).reduce<Record<string, string>>((result, part) => {
    if (part.type !== "literal") result[part.type] = part.value;
    return result;
  }, {});
  const today = `${dateParts["year"]}-${dateParts["month"]}-${dateParts["day"]}`;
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
  };
  const history = input.snippet.slice(-10).map((turn) => `${turn.role === "client" ? "Client" : "Assistant"} : ${turn.body.slice(0, 500)}`).join("\n");
  const inferredKind = inferActionKind(clientText, input.business.category);

  // Restaurant bookings use the trusted business context and deterministic extraction for
  // the common date/time/party-size fields. The model must not be able to erase that context.
  if (inferredKind === "table_reservation") {
    const customer = extractCustomerName(clientText, input.business.name)
      || shortNameAnswer(input.snippet, input.message, input.business.name);
    const date = extractDate(clientText, today);
    const time = extractTime(clientText);
    const guests = extractGuests(clientText);
    const missing = [!customer && "name", !date && "date", !time && "time", !guests && "guests"]
      .filter((field): field is string => Boolean(field));
    if (missing.length) return noAction(ask(missing), missing, null);
    const table = (input.tables ?? []).find((row) => Number(row["capacity"]) >= Number(guests)) ?? null;
    if (!table) return noAction("Aucune table publiée ne peut accueillir ce nombre de personnes.", ["table"], null);
    return {
      question: null,
      missingFields: [],
      action: {
        name: "create_table_reservation_channel", business_id: input.business.id,
        params: { p_table_id: String(table["id"]), p_customer_name: customer!, p_reserved_on: date!, p_reserved_at: time!, p_guests: guests! },
      },
      usage: null,
    };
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
  const customer = extractCustomerName(clientText, input.business.name)
    || shortNameAnswer(input.snippet, input.message, input.business.name)
    || text(plan, "customer_name");
  const kind = typeof plan["kind"] === "string" && plan["kind"] !== "none" ? plan["kind"] : inferredKind;
  const businessId = input.business.id;

  if (kind === "food_order" && input.business.category === "restaurant") {
    const items = Array.isArray(plan["menu_items"]) ? plan["menu_items"] as Row[] : [];
    const cleanItems = items.flatMap((item) => {
      const offer = selected(input.offers, item["menu_item_id"]);
      const quantity = item["quantity"];
      return offer && Number.isInteger(quantity) && Number(quantity) >= 1 && Number(quantity) <= 20
        ? [{ menu_item_id: String(offer["id"]), quantity: Number(quantity) }]
        : [];
    });
    const mode = plan["mode"];
    const missing = [
      !customer && "name",
      cleanItems.length === 0 && "offer",
      !["delivery", "pickup", "dine_in"].includes(String(mode)) && "mode",
    ].filter((field): field is string => Boolean(field));
    if (missing.length) return noAction(ask(missing), missing);
    return {
      question: null,
      missingFields: [],
      action: {
        name: "create_food_order_channel", business_id: businessId,
        params: { p_customer_name: customer, p_mode: mode as "delivery" | "pickup" | "dine_in", p_items: cleanItems },
      },
      usage: completion.usage,
    };
  }

  if (kind === "table_reservation" && input.business.category === "restaurant") {
    const date = typeof plan["date"] === "string" && dateValue(plan["date"]) ? plan["date"] : extractDate(clientText, today);
    const time = typeof plan["time"] === "string" && timeValue(plan["time"]) ? plan["time"] : extractTime(clientText);
    const modelGuests = plan["guests"];
    const guests = Number.isInteger(modelGuests) && Number(modelGuests) > 0 ? Number(modelGuests) : extractGuests(clientText);
    const validGuests = Number.isInteger(guests) && Number(guests) > 0 && Number(guests) <= 40;
    const table = validGuests ? (input.tables ?? []).find((row) => Number(row["capacity"]) >= Number(guests)) ?? null : null;
    const missing = [!customer && "name", !dateValue(date) && "date", !timeValue(time) && "time", !validGuests && "guests"]
      .filter((field): field is string => Boolean(field));
    if (missing.length) return noAction(ask(missing), missing);
    if (!table) return noAction("Aucune table publiée ne peut accueillir ce nombre de personnes.", ["table"]);
    return {
      question: null,
      missingFields: [],
      action: {
        name: "create_table_reservation_channel", business_id: businessId,
        params: { p_table_id: String(table?.["id"]), p_customer_name: customer, p_reserved_on: String(date), p_reserved_at: String(time), p_guests: Number(guests) },
      },
      usage: completion.usage,
    };
  }

  if (kind === "hotel_stay" && input.business.category === "hotel") {
    const offer = selected(input.offers, plan["room_type_id"]);
    const arrival = plan["arrival"];
    const departure = plan["departure"];
    const missing = [!customer && "name", !offer && "offer", !dateValue(arrival) && "date d’arrivée", !dateValue(departure) && "date de départ"];
    if (missing.length) { const required = missing.filter((field): field is string => Boolean(field)); return noAction(ask(required), required); }
    if (String(departure) <= String(arrival)) return noAction("La date de départ doit être après la date d’arrivée.");
    return { question: null, missingFields: [], usage: completion.usage, action: { name: "create_hotel_stay_channel", business_id: businessId, params: { p_room_type_id: String(offer?.["id"]), p_customer_name: customer, p_arrival: String(arrival), p_departure: String(departure) } } };
  }

  if (kind === "listing_stay" && input.business.category === "apartment") {
    const offer = selected(input.offers, plan["listing_id"]);
    const arrival = plan["arrival"];
    const departure = plan["departure"];
    const missing = [!customer && "name", !offer && "offer", !dateValue(arrival) && "date d’arrivée", !dateValue(departure) && "date de départ"];
    if (missing.length) { const required = missing.filter((field): field is string => Boolean(field)); return noAction(ask(required), required); }
    if (String(departure) <= String(arrival)) return noAction("La date de départ doit être après la date d’arrivée.");
    return { question: null, missingFields: [], usage: completion.usage, action: { name: "create_listing_stay_channel", business_id: businessId, params: { p_listing_id: String(offer?.["id"]), p_customer_name: customer, p_arrival: String(arrival), p_departure: String(departure) } } };
  }

  if (kind === "appointment" && input.business.category === "beauty") {
    const service = selected(input.offers, plan["service_id"]);
    const staff = selected(input.staff ?? [], plan["staff_id"]);
    const date = plan["date"];
    const time = plan["time"];
    const missing = [!customer && "name", !service && "offer", !staff && "staff", !dateValue(date) && "date", !timeValue(time) && "time"];
    if (missing.length) { const required = missing.filter((field): field is string => Boolean(field)); return noAction(ask(required), required); }
    return { question: null, missingFields: [], usage: completion.usage, action: { name: "create_appointment_channel", business_id: businessId, params: { p_service_id: String(service?.["id"]), p_staff_id: String(staff?.["id"]), p_customer_name: customer, p_on: String(date), p_at: String(time) } } };
  }

  return noAction(null);
}
