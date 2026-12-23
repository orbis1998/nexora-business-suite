import { AI_WAITING, assistantReadiness, listenHost, requireService, startService, writeJson, type JourneySnapshot, type OfferGroup, type UnifiedCatalogOffer } from "../../../packages/nexora-protocol/src/index.ts";
import { mintRealtimeClientSecret, REALTIME_MODEL, redactSecrets } from "../../../packages/nexora-protocol/src/call.ts";
import { answerEstablishmentSearch, conversationApiKey, fetchApprovedBusinesses, type ApprovedEstablishment } from "../../../packages/nexora-protocol/src/conversation.ts";
import { deploymentRevision, isRailway } from "../../../packages/nexora-protocol/src/health.ts";
import { replyWithAssistant } from "./provider.ts";
import { groundedLiveReply } from "./live-reply.ts";
import { normalizeAudioDataUrl } from "./audio-url.ts";
import { type IncomingMessage, type ServerResponse } from "node:http";

const token = process.env["NEXORA_INTERSERVICE_TOKEN"]?.trim();
const railway = isRailway(process.env);
const port = Number(process.env["PORT"] || (railway ? 8080 : 8788));

startService({
  name: "nexora-ai-engine",
  port,
  host: railway && !process.env["HOST"]?.trim() ? "::" : listenHost(process.env),
  routes(req, res, url) {
    if (req.method === "POST" && url.pathname === "/whatsapp/status") {
      if (!requireService(req, token)) {
        console.warn(`engine:whatsapp-status ${token ? "unauthorized" : "token-missing"}`);
        writeJson(res, 401, { error: "Authentification requise" });
      } else {
        const { supabaseUrl, anonKey } = supabaseRead();
        console.info("engine:whatsapp-status authenticated");
        writeJson(res, 200, {
          revision: deploymentRevision(process.env),
          text: assistantReadiness(conversationApiKey(process.env)).configured,
          voice: Boolean(process.env["OPENAI_API_KEY"]?.trim()),
          catalog: Boolean(supabaseUrl?.trim() && anonKey?.trim()),
          realtime_model: REALTIME_MODEL,
        });
      }
      return true;
    }
    if (req.method === "POST" && url.pathname === "/whatsapp/reply") {
      if (!requireService(req, token)) writeJson(res, 401, { error: "Authentification requise" });
      else void liveReply(req, res);
      return true;
    }
    if (req.method === "POST" && url.pathname === "/whatsapp/voice-note") {
      if (!requireService(req, token)) writeJson(res, 401, { error: "Authentification requise" });
      else void voiceNote(req, res);
      return true;
    }
    if (req.method === "POST" && (url.pathname === "/calls/session" || url.pathname === "/whatsapp/call-secret")) {
      if (!requireService(req, token)) {
        writeJson(res, 401, { error: "Authentification requise" });
        return true;
      }
      void openCall(res, url.pathname === "/whatsapp/call-secret");
      return true;
    }
    if (req.method === "POST" && url.pathname === "/search") {
      if (!requireService(req, token)) {
        writeJson(res, 401, { error: "Authentification requise" });
        return true;
      }
      void search(req, res);
      return true;
    }
    if (req.method !== "POST" || url.pathname !== "/events") return false;
    if (!requireService(req, token)) {
      writeJson(res, 401, { error: "Authentification requise" });
      return true;
    }
    void answer(req, res);
    return true;
  },
});

async function openCall(res: ServerResponse, whatsapp: boolean) {
  const secret = await mintRealtimeClientSecret({
    apiKey: process.env["OPENAI_API_KEY"],
    ...(whatsapp ? { model: REALTIME_MODEL } : {}),
  });
  if (whatsapp) console.info(`engine:whatsapp-call ${"clientSecret" in secret ? "ready" : secret.configured ? "provider-failed" : "key-missing"} model=${REALTIME_MODEL}`);
  if ("clientSecret" in secret) writeJson(res, 200, secret);
  else writeJson(res, secret.configured ? 502 : whatsapp ? 503 : 200, whatsapp ? { error: "Realtime indisponible" } : secret);
}

async function answer(req: IncomingMessage, res: ServerResponse) {
  const apiKey = conversationApiKey(process.env);
  const ready = assistantReadiness(apiKey);
  if (!ready.configured) {
    writeJson(res, 200, { configured: false, text: AI_WAITING, usage: null });
    return;
  }
  try {
    const body = await readJson(req);
    const message = typeof body["message"] === "string" ? body["message"] : "";
    const instructions = typeof body["instructions"] === "string" ? body["instructions"] : "";
    const used = typeof body["tokens_used"] === "number" ? body["tokens_used"] : 0;
    const limit = typeof body["daily_limit"] === "number" ? body["daily_limit"] : null;
    const catalog = await loadCatalog(message);
    const reply = await replyWithAssistant({
      apiKey,
      instructions,
      message,
      tokensUsedToday: used,
      dailyLimit: limit,
      catalog,
    });
    writeJson(res, reply.error ? 502 : 200, reply);
  } catch (caught) {
    writeJson(res, 502, { configured: true, error: redactError(caught) });
  }
}

async function search(req: IncomingMessage, res: ServerResponse) {
  try {
    const body = await readJson(req);
    const query = typeof body["query"] === "string" ? body["query"] : "";
    const category = typeof body["category"] === "string" ? body["category"] : "";
    const place = typeof body["place"] === "string" ? body["place"] : "";
    const reply = await answerEstablishmentSearch({
      apiKey: conversationApiKey(process.env),
      query,
      category,
      place,
      loadRows: (needle, kind) => fetchApprovedBusinesses({ ...supabaseRead(), query: needle, category: kind }),
    });
    writeJson(res, reply.error ? 502 : 200, reply);
  } catch (caught) {
    writeJson(res, 502, { configured: true, error: redactError(caught) });
  }
}

function supabaseRead() {
  return {
    supabaseUrl: process.env["VITE_SUPABASE_URL"]?.trim() || process.env["SUPABASE_URL"]?.trim(),
    anonKey: process.env["VITE_SUPABASE_ANON_KEY"]?.trim() || process.env["SUPABASE_ANON_KEY"]?.trim(),
  };
}

function buildCatalogLoaders(env: { supabaseUrl?: string; anonKey?: string }) {
  return {
    async loadDetails(rpc: string, id: string) {
      if (!env.supabaseUrl || !env.anonKey) throw new Error("Registre indisponible");
      const response = await fetch(`${env.supabaseUrl.replace(/\/$/, "")}/rest/v1/rpc/${rpc}`, {
        method: "POST",
        headers: { apikey: env.anonKey, Authorization: `Bearer ${env.anonKey}`, "Content-Type": "application/json" },
        body: JSON.stringify({ p_business_id: id }),
        signal: AbortSignal.timeout(10_000),
      });
      if (!response.ok) throw new Error("Offres indisponibles");
      const payload = await response.json() as unknown;
      return Array.isArray(payload) ? payload as Record<string, unknown>[] : [];
    },
    async loadCatalogOffers(businessId: string, offerGroup: OfferGroup): Promise<UnifiedCatalogOffer[]> {
      if (!env.supabaseUrl || !env.anonKey) return [];
      const response = await fetch(`${env.supabaseUrl.replace(/\/$/, "")}/rest/v1/rpc/get_public_business_catalog`, {
        method: "POST",
        headers: { apikey: env.anonKey, Authorization: `Bearer ${env.anonKey}`, "Content-Type": "application/json" },
        body: JSON.stringify({ p_business_id: businessId, p_offer_group: offerGroup || null }),
        signal: AbortSignal.timeout(10_000),
      });
      if (!response.ok) return [];
      const payload = await response.json() as unknown;
      return Array.isArray(payload) ? payload as UnifiedCatalogOffer[] : [];
    },
    async loadKnowledge(businessId?: string, category?: string) {
      if (!env.supabaseUrl || !env.anonKey) return [];
      const response = await fetch(`${env.supabaseUrl.replace(/\/$/, "")}/rest/v1/rpc/get_published_knowledge`, {
        method: "POST",
        headers: { apikey: env.anonKey, Authorization: `Bearer ${env.anonKey}`, "Content-Type": "application/json" },
        body: JSON.stringify({ p_business_id: businessId ?? null, p_category: category ?? null }),
        signal: AbortSignal.timeout(10_000),
      });
      if (!response.ok) return [];
      const payload = await response.json() as unknown;
      return Array.isArray(payload) ? payload as Record<string, unknown>[] : [];
    },
    async searchOffers(query: string) {
      if (!env.supabaseUrl || !env.anonKey) return [];
      const needle = query.trim().slice(0, 80);
      if (needle.length < 3) return [];
      const response = await fetch(`${env.supabaseUrl.replace(/\/$/, "")}/rest/v1/rpc/search_public_offers`, {
        method: "POST",
        headers: { apikey: env.anonKey, Authorization: `Bearer ${env.anonKey}`, "Content-Type": "application/json" },
        body: JSON.stringify({ p_query: needle }),
        signal: AbortSignal.timeout(10_000),
      });
      if (!response.ok) return [];
      const payload = await response.json() as unknown;
      return Array.isArray(payload) ? payload as Record<string, unknown>[] : [];
    },
  };
}

async function liveReply(req: IncomingMessage, res: ServerResponse) {
  const apiKey = conversationApiKey(process.env);
  if (!assistantReadiness(apiKey).configured || !apiKey) {
    console.warn("engine:whatsapp-text key-missing");
    writeJson(res, 503, { configured: false });
    return;
  }
  let stage = "request";
  try {
    const body = await readJson(req);
    const message = typeof body["message"] === "string" ? body["message"].trim().slice(0, 900) : "";
    if (!message) return writeJson(res, 400, { error: "Message vide" });
    const env = supabaseRead();
    stage = "catalog";
    const catalog = await loadCatalog(message);
    stage = "provider";
    const customerBookings = Array.isArray(body["customer_bookings"])
      ? body["customer_bookings"].filter((row): row is Record<string, unknown> => Boolean(row) && typeof row === "object")
      : [];
    const journey = body["journey"] && typeof body["journey"] === "object" ? body["journey"] as JourneySnapshot : null;
    const selectedOfferId = typeof body["selected_offer_id"] === "string" ? body["selected_offer_id"] : null;
    const loaders = buildCatalogLoaders(env);
    const reply = await groundedLiveReply({
      apiKey,
      message,
      previous: typeof body["previous"] === "string" ? body["previous"] : "",
      instructions: typeof body["instructions"] === "string" ? body["instructions"] : "",
      snippet: readSnippet(body["snippet"]),
      catalog,
      allowActions: body["allow_actions"] === true,
      customerBookings,
      journey,
      channel: "whatsapp_text",
      selectedOfferId,
      messageId: typeof body["message_id"] === "string" ? body["message_id"] : undefined,
      publicAppUrl: process.env["PUBLIC_APP_URL"]?.trim() || process.env["VITE_PUBLIC_APP_URL"]?.trim(),
      ...loaders,
    });
    console.info(`engine:whatsapp-text ${reply.error ? "provider-failed" : "ready"} state=${reply.journey?.state ?? "unknown"}`);
    if (reply.error) console.warn(`engine:whatsapp-text provider-error model=${reply.model} ${reply.error.replace(/\s+/g, " ").slice(0, 300)}`);
    writeJson(res, reply.error ? 502 : 200, {
      configured: reply.configured,
      text: reply.text,
      model: reply.model,
      usage: reply.usage,
      action: reply.action ?? null,
      media: reply.media ?? [],
      form_business_id: reply.formBusinessId ?? null,
      form_category: reply.formCategory ?? null,
      selected_offer_id: reply.selectedOfferId ?? null,
      offer_group: reply.offerGroup ?? "",
      prefilled_data: reply.prefilledData ?? {},
      journey: reply.journey ?? null,
      businesses: reply.businesses ?? [],
      offers: reply.offers ?? [],
      interactive_mode: reply.interactiveMode ?? "none",
    });
  } catch {
    console.warn(`engine:whatsapp-text ${stage}-failed`);
    writeJson(res, 502, { error: "Réponse NEXORA indisponible" });
  }
}

async function voiceNote(req: IncomingMessage, res: ServerResponse) {
  const apiKey = process.env["OPENAI_API_KEY"]?.trim() || conversationApiKey(process.env);
  if (!assistantReadiness(apiKey).configured || !apiKey) {
    console.warn("engine:whatsapp-voice-note key-missing");
    writeJson(res, 503, { configured: false });
    return;
  }
  let stage = "request";
  try {
    const body = await readJson(req);
    const audio = normalizeAudioDataUrl(typeof body["audio"] === "string" ? body["audio"].trim() : "");
    if (!audio || audio.length > 6_000_000) {
      console.warn("engine:whatsapp-voice-note invalid-audio");
      writeJson(res, 400, { error: "Audio invalide" });
      return;
    }
    stage = "transcribe";
    const transcript = await transcribeAudio(apiKey, audio);
    if (!transcript) {
      console.warn("engine:whatsapp-voice-note empty-transcript");
      writeJson(res, 502, { configured: true, error: "Transcription vide" });
      return;
    }
    stage = "reply";
    const env = supabaseRead();
    const customerBookings = Array.isArray(body["customer_bookings"])
      ? body["customer_bookings"].filter((row): row is Record<string, unknown> => Boolean(row) && typeof row === "object")
      : [];
    const journey = body["journey"] && typeof body["journey"] === "object" ? body["journey"] as JourneySnapshot : null;
    const loaders = buildCatalogLoaders(env);
    // Unified journey engine: voice notes feed the EXACT same state machine, carousels & prefilled form!
    const reply = await groundedLiveReply({
      apiKey: conversationApiKey(process.env) || apiKey,
      message: transcript.slice(0, 900),
      previous: typeof body["previous"] === "string" ? body["previous"] : "",
      instructions: typeof body["instructions"] === "string" ? body["instructions"] : "",
      snippet: readSnippet(body["snippet"]),
      catalog: await loadCatalog(transcript),
      allowActions: true,
      customerBookings,
      journey,
      channel: "voice_note",
      messageId: typeof body["message_id"] === "string" ? body["message_id"] : undefined,
      publicAppUrl: process.env["PUBLIC_APP_URL"]?.trim() || process.env["VITE_PUBLIC_APP_URL"]?.trim(),
      ...loaders,
    });
    if (reply.error || !reply.text?.trim()) {
      console.warn("engine:whatsapp-voice-note provider-failed");
      writeJson(res, 502, { configured: true, error: "Réponse NEXORA indisponible" });
      return;
    }
    stage = "speech";
    const spoken = await synthesizeSpeech(apiKey, reply.text.slice(0, 900));
    console.info(`engine:whatsapp-voice-note ready audio=${Boolean(spoken)} state=${reply.journey?.state ?? "unknown"}`);
    writeJson(res, 200, {
      configured: true,
      transcript,
      text: reply.text,
      model: reply.model,
      usage: reply.usage,
      audio: spoken,
      form_business_id: reply.formBusinessId ?? null,
      form_category: reply.formCategory ?? null,
      selected_offer_id: reply.selectedOfferId ?? null,
      offer_group: reply.offerGroup ?? "",
      prefilled_data: reply.prefilledData ?? {},
      journey: reply.journey ?? null,
      businesses: reply.businesses ?? [],
      offers: reply.offers ?? [],
      interactive_mode: reply.interactiveMode ?? "none",
    });
  } catch {
    console.warn(`engine:whatsapp-voice-note ${stage}-failed`);
    writeJson(res, 502, { error: "Note vocale indisponible" });
  }
}

async function transcribeAudio(apiKey: string, dataUrl: string) {
  const match = /^data:(audio\/[a-z0-9.+-]+);base64,(.+)$/i.exec(dataUrl);
  if (!match?.[1] || !match[2]) return "";
  const bytes = Buffer.from(match[2], "base64");
  if (bytes.length < 64 || bytes.length > 4_500_000) return "";
  const form = new FormData();
  form.append("model", "gpt-4o-mini-transcribe");
  form.append("file", new Blob([bytes], { type: match[1] }), "note.ogg");
  form.append("language", "fr");
  const response = await fetch("https://api.openai.com/v1/audio/transcriptions", {
    method: "POST",
    headers: { Authorization: `Bearer ${apiKey}` },
    body: form,
    signal: AbortSignal.timeout(60_000),
  });
  const raw = await response.text();
  if (!response.ok) throw new Error(redactSecrets(raw).slice(0, 200));
  const payload = JSON.parse(raw) as { text?: string };
  return typeof payload.text === "string" ? payload.text.trim() : "";
}

async function synthesizeSpeech(apiKey: string, text: string) {
  const response = await fetch("https://api.openai.com/v1/audio/speech", {
    method: "POST",
    headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      model: "gpt-4o-mini-tts",
      voice: "coral",
      input: text.replace(/https:\/\/\S+/g, "").slice(0, 900),
      response_format: "opus",
    }),
    signal: AbortSignal.timeout(60_000),
  });
  if (!response.ok) return null;
  const bytes = Buffer.from(await response.arrayBuffer());
  if (bytes.length < 64 || bytes.length > 4_500_000) return null;
  return `data:audio/ogg;codecs=opus;base64,${bytes.toString("base64")}`;
}

async function loadCatalog(query: string, category = ""): Promise<ApprovedEstablishment[]> {
  const env = supabaseRead();
  // Live booking follow-ups are often "4", "19h", "Aroman" — never shrink the catalog to those tokens.
  const compact = query.trim();
  const followUpOnly = compact.length > 0 && compact.length <= 48
    && !/\b(?:restaurant|hotel|appartement|salon|coiff|exotic|lounge|kinshasa|gombe|limete|commander|commande|pizza|sushi|burger|plat|menu|brochette|reserver|reservation)\b/i.test(compact)
    && (
      /^\d{1,2}([h:./-]\d{0,4})?$/i.test(compact)
      || /^(aujourd.?hui|demain|oui|non|ok|merci)$/i.test(compact)
      || /^\d{1,2}\s+\p{L}+/u.test(compact)
    );
  const keyword = followUpOnly
    ? []
    : await fetchApprovedBusinesses({ ...env, query, category });
  if (keyword.length > 0 || compact === "") return keyword;
  return fetchApprovedBusinesses({ ...env, query: "", category });
}

function readSnippet(value: unknown): { role: string; body: string }[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((row) => {
    if (!row || typeof row !== "object") return [];
    const role = (row as Record<string, unknown>)["role"];
    const body = (row as Record<string, unknown>)["body"];
    if (typeof role !== "string" || typeof body !== "string" || !body.trim()) return [];
    return [{ role: role === "client" ? "client" : "assistant", body: body.slice(0, 600) }];
  }).slice(-10);
}

function redactError(caught: unknown) {
  const message = caught instanceof Error ? caught.message : "Appel impossible";
  return message.replace(/sk-[A-Za-z0-9_-]+/g, "[clé]");
}

async function readJson(req: IncomingMessage): Promise<Record<string, unknown>> {
  const raw = await readBody(req);
  if (!raw) return {};
  const body = JSON.parse(raw) as unknown;
  return body && typeof body === "object" ? body as Record<string, unknown> : {};
}

function readBody(req: IncomingMessage): Promise<string> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let size = 0;
    req.on("data", (chunk: Buffer) => {
      size += chunk.length;
      if (size > 6_500_000) {
        reject(new Error("Message trop long"));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on("end", () => resolve(Buffer.concat(chunks).toString("utf8")));
    req.on("error", reject);
  });
}
