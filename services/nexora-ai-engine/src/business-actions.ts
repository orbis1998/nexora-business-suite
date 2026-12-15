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

export async function planChannelAction(input: PlanInput): Promise<{ action: ChannelActionPlan | null; question: string | null; usage: { input_tokens: number; output_tokens: number } | null }> {
  const dateParts = new Intl.DateTimeFormat("en", {
    timeZone: "Africa/Kinshasa", year: "numeric", month: "2-digit", day: "2-digit",
  }).formatToParts(new Date()).reduce<Record<string, string>>((result, part) => {
    if (part.type !== "literal") result[part.type] = part.value;
    return result;
  }, {});
  const data = {
    business: { id: input.business.id, name: input.business.name, category: input.business.category },
    offers: input.offers.slice(0, 60),
    tables: (input.tables ?? []).slice(0, 60),
    staff: (input.staff ?? []).slice(0, 40),
    date_today_kinshasa: `${dateParts["year"]}-${dateParts["month"]}-${dateParts["day"]}`,
  };
  const history = input.snippet.slice(-10).map((turn) => `${turn.role === "client" ? "Client" : "Assistant"} : ${turn.body.slice(0, 500)}`).join("\n");
  const completion = await completeConversation({
    apiKey: input.apiKey,
    message: [history, `Dernier message client : ${input.message.slice(0, 900)}`].filter(Boolean).join("\n\n"),
    responseFormat: "json_object",
    instructions: [
      "Tu prépares une opération NEXORA pour un seul établissement actif et approuvé.",
      "Retourne exclusivement un objet JSON avec les clés kind, business_id, customer_name, table_id, menu_items, mode, room_type_id, listing_id, service_id, staff_id, date, time, arrival, departure, guests.",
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
  if (completion.error || !completion.configured) return { action: null, question: null, usage: completion.usage };
  const noAction = (question: string | null) => ({ action: null, question, usage: completion.usage });

  let plan: Row;
  try { plan = JSON.parse(completion.text) as Row; }
  catch { return noAction(null); }
  if (plan["business_id"] !== input.business.id) return noAction(null);
  const customer = text(plan, "customer_name");
  const kind = plan["kind"];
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
    if (missing.length) return noAction(ask(missing));
    return {
      question: null,
      action: {
        name: "create_food_order_channel", business_id: businessId,
        params: { p_customer_name: customer, p_mode: mode as "delivery" | "pickup" | "dine_in", p_items: cleanItems },
      },
      usage: completion.usage,
    };
  }

  if (kind === "table_reservation" && input.business.category === "restaurant") {
    const date = plan["date"];
    const time = plan["time"];
    const guests = plan["guests"];
    const validGuests = Number.isInteger(guests) && Number(guests) > 0 && Number(guests) <= 40;
    const table = validGuests ? (input.tables ?? []).find((row) => Number(row["capacity"]) >= Number(guests)) ?? null : null;
    const missing = [!customer && "name", !dateValue(date) && "date", !timeValue(time) && "time", !validGuests && "guests"]
      .filter((field): field is string => Boolean(field));
    if (missing.length) return noAction(ask(missing));
    if (!table) return noAction("Aucune table publiée ne peut accueillir ce nombre de personnes. Vous pouvez contacter directement l’établissement pour trouver une solution.");
    return {
      question: null,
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
    if (missing.length) return noAction(ask(missing.filter((field): field is string => Boolean(field))));
    if (String(departure) <= String(arrival)) return noAction("La date de départ doit être après la date d’arrivée.");
    return { question: null, usage: completion.usage, action: { name: "create_hotel_stay_channel", business_id: businessId, params: { p_room_type_id: String(offer?.["id"]), p_customer_name: customer, p_arrival: String(arrival), p_departure: String(departure) } } };
  }

  if (kind === "listing_stay" && input.business.category === "apartment") {
    const offer = selected(input.offers, plan["listing_id"]);
    const arrival = plan["arrival"];
    const departure = plan["departure"];
    const missing = [!customer && "name", !offer && "offer", !dateValue(arrival) && "date d’arrivée", !dateValue(departure) && "date de départ"];
    if (missing.length) return noAction(ask(missing.filter((field): field is string => Boolean(field))));
    if (String(departure) <= String(arrival)) return noAction("La date de départ doit être après la date d’arrivée.");
    return { question: null, usage: completion.usage, action: { name: "create_listing_stay_channel", business_id: businessId, params: { p_listing_id: String(offer?.["id"]), p_customer_name: customer, p_arrival: String(arrival), p_departure: String(departure) } } };
  }

  if (kind === "appointment" && input.business.category === "beauty") {
    const service = selected(input.offers, plan["service_id"]);
    const staff = selected(input.staff ?? [], plan["staff_id"]);
    const date = plan["date"];
    const time = plan["time"];
    const missing = [!customer && "name", !service && "offer", !staff && "staff", !dateValue(date) && "date", !timeValue(time) && "time"];
    if (missing.length) return noAction(ask(missing.filter((field): field is string => Boolean(field))));
    return { question: null, usage: completion.usage, action: { name: "create_appointment_channel", business_id: businessId, params: { p_service_id: String(service?.["id"]), p_staff_id: String(staff?.["id"]), p_customer_name: customer, p_on: String(date), p_at: String(time) } } };
  }

  return noAction(null);
}
