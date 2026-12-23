import { AI_WAITING, assistantReadiness } from "./ai.ts";
import { redactSecrets } from "./call.ts";
import { NO_CATALOG_MATCH, catalogText } from "./tools.ts";

export const RESPONSES_URL = "https://api.openai.com/v1/responses";
export const CONVERSATION_MODEL = "gpt-5.6-luna";

const CATEGORIES = new Set(["", "restaurant", "hotel", "apartment", "beauty"]);

export const CONVERSATION_RULES = [
  "Tu es le conseiller client NEXORA (centre d'appels). Tu réponds en français, naturellement, sans jargon technique.",
  "Tu retiens le fil de la conversation pour un suivi personnalisé (préférences, prénom, demandes en cours) et tu adaptes ton ton au client.",
  "Tu ne cites qu'un établissement présent dans la liste JSON fournie, actif et approuvé.",
  "Tu n'inventes aucun nom, prix, menu, prestation, horaire, stock ou disponibilité — tu utilises uniquement les faits fournis.",
  "Si le client demande un plat (pizza, poisson…) ou une prestation, tu cherches dans les offres/prix fournis et tu ne proposes pas un hôtel à la place.",
  "Tu n'utilises pas le web. Tu ne mentionnes jamais la base de données, les API, les erreurs HTTP ni les états internes.",
  "Si la liste est vide, propose d'élargir la recherche (autre quartier, autre catégorie) sans inventer d'enseigne.",
  "Pour une réservation ou une commande, oriente vers le formulaire NEXORA ; la confirmation WhatsApp part automatiquement après envoi, le client n'a rien à écrire.",
  "Ne dis jamais qu'une opération a réussi si le serveur ne l'a pas confirmée.",
].join(" ");

export const SEARCH_RULES = [
  "Tu es la recherche NEXORA. Tu réponds en français, en quelques phrases, comme un conseiller.",
  "Tu ne cites qu'un établissement présent dans la liste JSON.",
  "Tu n'inventes aucun nom, prix, menu, prestation, horaire ou disponibilité.",
  "Tu n'utilises pas le web. Tu ne parles pas d'erreurs système.",
  `Si aucun élément ne correspond, réponds de façon naturelle que tu n'as pas encore trouvé d'établissement adapté, et propose d'élargir. Ne copie pas de message technique. Référence interne : ${NO_CATALOG_MATCH}`,
].join(" ");

export type ApprovedEstablishment = {
  id: string;
  name: string;
  category: string;
  tagline: string;
  commune: string;
  city: string;
  country: string;
};

export type ConversationCompletion = {
  configured: boolean;
  text: string;
  model: string | null;
  error: string | null;
  usage: { input_tokens: number; output_tokens: number } | null;
};

export type SearchAnswer = ConversationCompletion & { rows: ApprovedEstablishment[] };

type FetchImpl = typeof fetch;

export function conversationApiKey(env: { [key: string]: string | undefined }): string | undefined {
  const dedicated = env["OPENAI_CONVERSATION_API_KEY"]?.trim();
  if (dedicated) return dedicated;
  const shared = env["OPENAI_API_KEY"]?.trim();
  return shared || undefined;
}

export function conversationRequest(message: string, instructions: string, responseFormat: "text" | "json_object" = "text") {
  return {
    model: CONVERSATION_MODEL,
    service_tier: "default",
    instructions,
    input: message,
    text: {
      format: { type: responseFormat },
      verbosity: "medium",
    },
    reasoning: {
      effort: "medium",
      mode: "standard",
      summary: "auto",
    },
    tools: [] as [],
    stream: true,
    store: true,
    include: ["reasoning.encrypted_content", "web_search_call.action.sources"],
  };
}

export function collectResponseStream(raw: string): {
  text: string;
  error: string | null;
  usage: { input_tokens: number; output_tokens: number } | null;
} {
  const trimmed = raw.trim();
  if (trimmed.startsWith("{")) {
    const payload = parseJson(trimmed);
    if (payload) {
      const output = payload["output_text"];
      const error = payload["error"];
      let message: string | null = null;
      if (typeof error === "string") message = error;
      else if (error && typeof error === "object") {
        const nested = (error as Record<string, unknown>)["message"];
        if (typeof nested === "string") message = nested;
      }
      return {
        text: typeof output === "string" ? output.trim() : "",
        error: message,
        usage: readUsage(payload),
      };
    }
  }
  let text = "";
  let error: string | null = null;
  let usage: { input_tokens: number; output_tokens: number } | null = null;
  for (const block of raw.split(/\r?\n\r?\n/)) {
    let event = "";
    const dataLines: string[] = [];
    for (const line of block.split(/\r?\n/)) {
      if (line.startsWith("event:")) event = line.slice(6).trim();
      else if (line.startsWith("data:")) dataLines.push(line.slice(5).trim());
    }
    const data = dataLines.join("\n");
    if (!data || data === "[DONE]") continue;
    const payload = parseJson(data);
    if (!payload) continue;
    const type = event || (typeof payload["type"] === "string" ? payload["type"] : "");
    if (type === "response.output_text.delta" || type === "response.refusal.delta") {
      if (typeof payload["delta"] === "string") text += payload["delta"];
    } else if (type === "error") {
      error = typeof payload["message"] === "string" ? payload["message"] : "Erreur du modèle";
    } else if (type === "response.failed") {
      error = failedMessage(payload["response"]);
    } else if (type === "response.completed") {
      usage = readUsage(payload["response"]) ?? usage;
      if (!text) {
        const completed = payload["response"];
        if (completed && typeof completed === "object") {
          const output = (completed as Record<string, unknown>)["output_text"];
          if (typeof output === "string") text = output;
        }
      }
    }
  }
  return { text: text.trim(), error, usage };
}

export async function completeConversation(input: {
  apiKey: string | undefined;
  message: string;
  instructions: string;
  responseFormat?: "text" | "json_object";
  fetchImpl?: FetchImpl;
}): Promise<ConversationCompletion> {
  const apiKey = input.apiKey?.trim();
  const message = input.message.trim().slice(0, 2000);
  if (!apiKey || !assistantReadiness(apiKey).configured) {
    return { configured: false, text: AI_WAITING, model: null, error: null, usage: null };
  }
  if (!message) {
    return { configured: true, text: "", model: CONVERSATION_MODEL, error: "Message vide", usage: null };
  }
  const fetchImpl = input.fetchImpl ?? fetch;
  const requested = conversationRequest(message, input.instructions, input.responseFormat);
  try {
    let response = await postResponses(fetchImpl, apiKey, requested);
    let raw = await response.text();
    if (!response.ok && /web_search|include/i.test(raw)) {
      response = await postResponses(fetchImpl, apiKey, { ...requested, include: ["reasoning.encrypted_content"] });
      raw = await response.text();
    }
    if (!response.ok) {
      return { configured: true, text: "", model: CONVERSATION_MODEL, error: redactSecrets(raw).slice(0, 500), usage: null };
    }
    const collected = collectResponseStream(raw);
    if (collected.error) {
      return {
        configured: true,
        text: collected.text,
        model: CONVERSATION_MODEL,
        error: redactSecrets(collected.error).slice(0, 500),
        usage: collected.usage,
      };
    }
    return {
      configured: true,
      text: collected.text || "Le modèle n'a renvoyé aucun texte.",
      model: CONVERSATION_MODEL,
      error: null,
      usage: collected.usage,
    };
  } catch (caught) {
    const messageText = caught instanceof Error ? caught.message : "Appel impossible";
    return { configured: true, text: "", model: CONVERSATION_MODEL, error: redactSecrets(messageText).slice(0, 500), usage: null };
  }
}

export async function fetchApprovedBusinesses(input: {
  supabaseUrl: string | undefined;
  anonKey: string | undefined;
  query: string;
  category: string;
  fetchImpl?: FetchImpl;
}): Promise<ApprovedEstablishment[]> {
  const url = input.supabaseUrl?.replace(/\/$/, "");
  const anonKey = input.anonKey?.trim();
  if (!url || !anonKey) throw new Error("Le registre n'est pas configuré.");
  const fetchImpl = input.fetchImpl ?? fetch;
  const response = await fetchImpl(`${url}/rest/v1/rpc/search_approved_businesses`, {
    method: "POST",
    headers: {
      apikey: anonKey,
      Authorization: `Bearer ${anonKey}`,
      "Content-Type": "application/json",
      Accept: "application/json",
    },
    body: JSON.stringify({
      p_query: input.query.trim().slice(0, 200),
      p_category: normalizeCategory(input.category),
    }),
    signal: AbortSignal.timeout(20_000),
  });
  if (!response.ok) throw new Error("Le registre n'a pas répondu.");
  const payload = (await response.json()) as unknown;
  if (!Array.isArray(payload)) return [];
  return payload.flatMap((row) => {
    if (!row || typeof row !== "object") return [];
    const record = row as Record<string, unknown>;
    const id = record["id"];
    const name = record["name"];
    if (typeof id !== "string" || typeof name !== "string" || !name.trim()) return [];
    return [{
      id,
      name,
      category: typeof record["category"] === "string" ? record["category"] : "",
      tagline: typeof record["tagline"] === "string" ? record["tagline"] : "",
      commune: typeof record["commune"] === "string" ? record["commune"] : "",
      city: typeof record["city"] === "string" ? record["city"] : "",
      country: typeof record["country"] === "string" ? record["country"] : "",
    }];
  });
}

export async function answerEstablishmentSearch(input: {
  apiKey: string | undefined;
  query: string;
  category: string;
  place: string;
  loadRows: (query: string, category: string) => Promise<ApprovedEstablishment[]>;
  fetchImpl?: FetchImpl;
}): Promise<SearchAnswer> {
  const category = normalizeCategory(input.category);
  const place = input.place.trim().slice(0, 80);
  const needle = (input.query.trim() || place).slice(0, 200);
  const keyReady = assistantReadiness(input.apiKey).configured;
  const located = inPlace(await input.loadRows(needle, category), place);
  if (!needle) {
    return { configured: keyReady, text: located.length ? "" : NO_CATALOG_MATCH, rows: located, model: null, error: null, usage: null };
  }
  let catalog = located;
  if (catalog.length === 0) catalog = inPlace(await input.loadRows("", category), place);
  if (catalog.length === 0 || !keyReady) {
    return {
      configured: keyReady,
      text: located.length ? catalogText(located) : NO_CATALOG_MATCH,
      rows: located,
      model: keyReady ? CONVERSATION_MODEL : null,
      error: null,
      usage: null,
    };
  }
  const reply = await completeConversation({
    apiKey: input.apiKey,
    message: needle,
    instructions: `${SEARCH_RULES}\nLocalisation demandée : ${place || "non précisée"}\nÉtablissements approuvés :\n${JSON.stringify(catalog)}`,
    ...(input.fetchImpl ? { fetchImpl: input.fetchImpl } : {}),
  });
  const rows = located.length > 0 ? located : mentioned(catalog, reply.text);
  const text = rows.length ? (reply.error ? catalogText(rows) : reply.text || catalogText(rows)) : NO_CATALOG_MATCH;
  return { configured: reply.configured, text, rows, model: reply.model, error: reply.error, usage: reply.usage };
}

export function mentioned(rows: readonly ApprovedEstablishment[], text: string): ApprovedEstablishment[] {
  return rows.filter((row) => row.name.trim().length >= 3 && text.includes(row.name));
}

function inPlace(rows: readonly ApprovedEstablishment[], place: string): ApprovedEstablishment[] {
  const needle = place.trim().toLowerCase();
  if (!needle) return [...rows];
  return rows.filter((row) => `${row.city} ${row.commune}`.toLowerCase().includes(needle));
}

function normalizeCategory(category: string): string {
  const value = category.trim();
  return CATEGORIES.has(value) ? value : "";
}

async function postResponses(fetchImpl: FetchImpl, apiKey: string, body: ReturnType<typeof conversationRequest> | Record<string, unknown>) {
  return fetchImpl(RESPONSES_URL, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${apiKey}`,
    },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(90_000),
  });
}

function parseJson(raw: string): Record<string, unknown> | null {
  try {
    const parsed = JSON.parse(raw) as unknown;
    return parsed && typeof parsed === "object" ? parsed as Record<string, unknown> : null;
  } catch {
    return null;
  }
}

function failedMessage(response: unknown): string {
  if (!response || typeof response !== "object") return "La réponse a échoué";
  const error = (response as Record<string, unknown>)["error"];
  if (typeof error === "string") return error;
  if (error && typeof error === "object") {
    const message = (error as Record<string, unknown>)["message"];
    if (typeof message === "string") return message;
  }
  return "La réponse a échoué";
}

function readUsage(response: unknown): { input_tokens: number; output_tokens: number } | null {
  if (!response || typeof response !== "object") return null;
  const usage = (response as Record<string, unknown>)["usage"];
  if (!usage || typeof usage !== "object") return null;
  const record = usage as Record<string, unknown>;
  const inputTokens = record["input_tokens"];
  const outputTokens = record["output_tokens"];
  if (typeof inputTokens !== "number" || typeof outputTokens !== "number") return null;
  return { input_tokens: inputTokens, output_tokens: outputTokens };
}
