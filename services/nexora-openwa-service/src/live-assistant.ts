import { isRailway } from "../../../packages/nexora-protocol/src/health.ts";
import { createHash } from "node:crypto";
import { assertAllowedTool, type ChannelActionPlan } from "../../../packages/nexora-protocol/src/tools.ts";
import { renderInteractive, type InteractiveDocument } from "../../../packages/nexora-protocol/src/interactive.ts";
import type { JourneyPrefill, JourneySnapshot, OfferGroup } from "../../../packages/nexora-protocol/src/journey.ts";
import { engineLink } from "./engine-link.ts";
import { countEvent, startHeartbeat } from "./diagnostics.ts";
import { patchCallReadiness } from "./call-readiness.ts";
import { attachVoiceAssistant, type VoiceClient } from "./voice-assistant.ts";

type Env = Record<string, string | undefined>;
type WhatsAppId = string | { _serialized?: string; fromMe?: boolean };
type Incoming = {
  id: WhatsAppId; from?: WhatsAppId; chatId?: WhatsAppId; fromMe?: boolean; self?: string;
  isGroupMsg?: boolean; isMedia?: boolean; isNotification?: boolean; broadcast?: boolean | undefined;
  type?: string; mimetype?: string | undefined; body?: string | undefined; content?: string | undefined;
  selectedButtonId?: string | undefined; selectedDisplayText?: string | undefined;
  listResponse?: { title?: string; description?: string; singleSelectReply?: { selectedRowId?: string } } | undefined;
  interactiveResponse?: { body?: string; id?: string } | undefined;
  nativeFlowResponseMessage?: { name?: string; paramsJson?: string } | undefined;
};
type InteractiveReplyEvent = {
  type?: string;
  messageId?: string;
  chatId?: string;
  senderId?: string;
  id?: string;
  label?: string;
};
type TextClient = {
  onMessage(cb: (message: Incoming) => void): unknown | Promise<unknown>;
  onAnyMessage?(cb: (message: Incoming) => void): unknown | Promise<unknown>;
  onInteractiveResponse?(cb: (event: InteractiveReplyEvent) => void): unknown | Promise<unknown>;
  onEvent?(cb: (event: { type?: string }) => void): { active: boolean };
  sendText(chat: string, text: string): Promise<string | boolean>;
  decryptMedia?(message: Incoming): Promise<string | Uint8Array | Buffer>;
  sendPtt?(chat: string, file: string): Promise<string | boolean>;
  sendImage?(chat: string, url: string, caption?: string): Promise<string | boolean>;
  sendFile?(chat: string, url: string, filename?: string, caption?: string): Promise<string | boolean>;
  sendInteractive?(chat: string, content: InteractiveDocument): Promise<string | boolean>;
  getConnectionState?: () => Promise<unknown>;
  onStateChanged?: (cb: (state: unknown) => void) => unknown;
};
type EngineStatus = { text: boolean; voice: boolean; catalog: boolean; revision?: string };
export type AssistantReport = { error: string | null; engine?: string };
export type LiveContext = {
  enabled: boolean;
  instructions: string;
  previous_reply: string | null;
  conversation_snippet?: { role: string; body: string }[] | null;
  daily_limit: number | null;
  tokens_used: number;
  actions_enabled?: boolean;
  customer_bookings?: Record<string, unknown>[] | null;
};
export type LiveReply = {
  configured: boolean;
  text: string;
  model: string | null;
  usage: { input_tokens: number; output_tokens: number } | null;
  action?: ChannelActionPlan | null;
  media?: { path: string; media_type: string; caption: string }[];
  form_business_id?: string | null;
  form_category?: string | null;
  selected_offer_id?: string | null;
  offer_group?: OfferGroup;
  prefilled_data?: JourneyPrefill;
  journey?: JourneySnapshot | null;
  businesses?: { id: string; name: string; city: string; commune: string; category: string; cover_path?: string | null }[];
  offers?: {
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
  }[];
  interactive_mode?: "form" | "media_carousel" | "offers_carousel" | "details" | "discover" | "none";
};
export type VoiceNoteReply = LiveReply & { transcript?: string; audio?: string | null };
export type LiveBackend = {
  context(conversation?: string, chat?: string): Promise<LiveContext | null>;
  reply(
    message: string,
    context: LiveContext,
    extra?: { journey?: JourneySnapshot | null; selectedOfferId?: string | null; messageId?: string },
  ): Promise<LiveReply>;
  voiceNote?(
    audio: string,
    context: LiveContext,
    extra?: { journey?: JourneySnapshot | null; messageId?: string },
  ): Promise<VoiceNoteReply>;
  sendVisualJourneyLink?(chat: string, reply: LiveReply): Promise<boolean>;
  callSecret(): Promise<{ clientSecret?: string }>;
  finish(conversation: string | null, id: string | null, reply: LiveReply): Promise<unknown>;
};

export function isDirectChat(value: unknown): value is string {
  return normalizeDirectChat(value) !== null;
}

/** Normalize WhatsApp call/message peers to a chat id SQL and sendText accept. */
export function normalizeDirectChat(value: unknown): string | null {
  const raw = typeof value === "string" ? value.trim()
    : value && typeof value === "object" && typeof (value as { _serialized?: unknown })._serialized === "string"
      ? String((value as { _serialized: string })._serialized).trim()
      : "";
  if (!raw) return null;
  if (/^[0-9]{5,32}@(c\.us|lid|s\.whatsapp\.net)$/.test(raw)) return raw;
  // Device-scoped LID from some call snapshots: 12345:67@lid → 12345@lid for SQL/RPCs.
  const deviceLid = /^([0-9]{5,32}):[0-9]+@lid$/.exec(raw);
  if (deviceLid?.[1]) return `${deviceLid[1]}@lid`;
  const bare = raw.replace(/^\+/, "");
  if (/^[0-9]{8,15}$/.test(bare)) return `${bare}@c.us`;
  return null;
}

export function peerKind(value: unknown): string {
  const raw = typeof value === "string" ? value : "";
  if (!raw) return "empty";
  if (raw.includes("@lid")) return "lid";
  if (raw.includes("@c.us")) return "c.us";
  if (raw.includes("@s.whatsapp.net")) return "s.whatsapp.net";
  if (/^\+?[0-9]{8,15}$/.test(raw)) return "bare";
  return "other";
}

export function audioDataUrl(decrypted: unknown): string {
  if (typeof Buffer !== "undefined" && Buffer.isBuffer(decrypted)) {
    return `data:audio/ogg;base64,${decrypted.toString("base64")}`;
  }
  if (decrypted instanceof Uint8Array) {
    return `data:audio/ogg;base64,${Buffer.from(decrypted).toString("base64")}`;
  }
  if (typeof decrypted !== "string" || !decrypted) return "";
  if (/^data:audio\/[a-z0-9.+-]+(?:;[^,;]*)*;base64,/i.test(decrypted)) return decrypted;
  if (/^data:application\/octet-stream;base64,/i.test(decrypted)) {
    return decrypted.replace(/^data:application\/octet-stream/i, "data:audio/ogg");
  }
  if (/^[A-Za-z0-9+/]+=*$/.test(decrypted.slice(0, 80)) && decrypted.length > 80) {
    return `data:audio/ogg;base64,${decrypted}`;
  }
  return "";
}

export function safeCode(value: unknown): string {
  return typeof value === "string" && /^[A-Z][A-Z_]{1,63}$/.test(value) ? value : "unknown";
}

function serialized(id: WhatsAppId | undefined) {
  return typeof id === "string" ? id : id?._serialized;
}

export async function attachLiveAssistant(
  client: TextClient & VoiceClient, env: Env, sessionId: string, http: typeof fetch = fetch,
  report: (status: AssistantReport) => void = () => {},
) {
  const supabase = (env["SUPABASE_URL"] || env["VITE_SUPABASE_URL"])?.trim().replace(/\/+$/, "");
  const key = env["SUPABASE_SERVICE_ROLE_KEY"]?.trim();
  const railway = isRailway(env);
  const engine = engineLink(env["NEXORA_AI_ENGINE_URL"], railway, http);
  const token = env["NEXORA_INTERSERVICE_TOKEN"]?.trim();
  if (!supabase || !key) {
    console.warn("openwa:assistant-storage-config-missing");
    report({ error: "Configuration Supabase manquante dans nexora-openwa." });
    return;
  }
  const engineConfigured = Boolean(engine && token);
  if (!engineConfigured) {
    const missing = !token ? "NEXORA_INTERSERVICE_TOKEN" : "NEXORA_AI_ENGINE_URL";
    console.warn(`openwa:assistant-engine-config-missing ${missing}`);
    report({ error: `${missing} absent de nexora-openwa.` });
  }
  async function request<T>(base: string, path: string, headers: Record<string, string>, body: object, timeout: number): Promise<T> {
    let response: Response;
    try {
      response = await http(`${base}${path}`, {
        method: "POST", headers: { "Content-Type": "application/json", ...headers }, body: JSON.stringify(body),
        signal: AbortSignal.timeout(timeout), redirect: "error",
      });
    } catch (error) {
      const cause = error instanceof Error ? error.cause : undefined;
      const code = cause && typeof cause === "object" && "code" in cause ? safeCode(cause.code) : "unknown";
      throw new Error(`${path} ${error instanceof Error && error.name === "TimeoutError" ? "timeout" : `network:${code}`}`);
    }
    if (!response.ok) throw new Error(`${path} HTTP ${response.status}`);
    try {
      const raw = await response.text();
      return (raw ? JSON.parse(raw) : null) as T;
    } catch {
      throw new Error(`${path} invalid-response`);
    }
  }
  const sql = <T>(fn: string, body: object) => request<T>(supabase, `/rest/v1/rpc/${fn}`, { apikey: key, Authorization: `Bearer ${key}` }, { p_session_id: sessionId, ...body }, 10_000);
  const rpcDirect = <T>(fn: string, body: object) => request<T>(supabase, `/rest/v1/rpc/${fn}`, { apikey: key, Authorization: `Bearer ${key}` }, body, 10_000);
  async function signStoragePath(path: string): Promise<string | null> {
    if (!path) return null;
    if (/^https:\/\/.+/i.test(path.trim())) return path.trim();
    if (!supabase || !key) return null;
    try {
      const signed = await http(`${supabase}/storage/v1/object/sign/business-media/${path}`, {
        method: "POST",
        headers: { apikey: key, Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
        body: JSON.stringify({ expiresIn: 3600 }),
        signal: AbortSignal.timeout(10_000),
        redirect: "error",
      });
      if (!signed.ok) return null;
      const payload = await signed.json() as { signedURL?: string; signedUrl?: string };
      const relative = payload.signedURL || payload.signedUrl;
      if (!relative) return null;
      return relative.startsWith("http") ? relative : `${supabase}/storage/v1${relative.startsWith("/") ? "" : "/"}${relative}`;
    } catch {
      return null;
    }
  }
  function phoneFromChat(chat: string) {
    if (!/@(?:c\.us|s\.whatsapp\.net)$/i.test(chat)) return "";
    const local = chat.split("@")[0] ?? "";
    return /^\d{8,15}$/.test(local) ? local : "";
  }
  async function executeAction(action: ChannelActionPlan, messageId: string, chat: string) {
    assertAllowedTool(action.name);
    if (!/^[0-9a-f]{8}-[0-9a-f-]{27}$/i.test(action.business_id)) throw new Error("action-invalid");
    const idempotencyKey = createHash("sha256").update(`${sessionId}\n${chat}\n${messageId}`).digest("hex");
    const response = await http(`${supabase}/rest/v1/rpc/${action.name}`, {
      method: "POST",
      headers: { apikey: key ?? "", Authorization: `Bearer ${key ?? ""}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        p_session_id: sessionId,
        p_business_id: action.business_id,
        p_idempotency_key: idempotencyKey,
        ...action.params,
        p_customer_wa_id: chat,
        p_customer_phone: phoneFromChat(chat),
      }),
      signal: AbortSignal.timeout(10_000),
      redirect: "error",
    });
    if (!response.ok) {
      let reason = "save-failed";
      try {
        const payload = await response.json() as { message?: string };
        if (/déjà réservé|disponibilité|table.*accueille/i.test(payload.message ?? "")) reason = "slot-unavailable";
        else if (/pas disponible|introuvable|inactif|non autorisé/i.test(payload.message ?? "")) reason = "offer-unavailable";
      } catch { /* keep a generic result for the customer */ }
      throw new Error(reason);
    }
    const result = await response.json() as unknown;
    if (typeof result !== "string" || !/^[0-9a-f]{8}-[0-9a-f-]{27}$/i.test(result)) throw new Error("save-unconfirmed");
    return result;
  }
  async function ai<T>(path: string, body: object, timeout: number): Promise<T> {
    if (!engine || !token) throw new Error("Moteur non configuré");
    return request<T>(await engine(), path, { Authorization: `Bearer ${token}` }, body, timeout);
  }
  const backend: LiveBackend = {
    context: (conversation, chat) => sql("central_assistant_context", {
      p_conversation_id: conversation ?? null, p_chat: chat ?? null,
    }),
    reply: (message, ctx, extra) => ai("/whatsapp/reply", {
      message,
      instructions: ctx.instructions,
      previous: ctx.previous_reply ?? "",
      snippet: Array.isArray(ctx.conversation_snippet) ? ctx.conversation_snippet : [],
      allow_actions: ctx.actions_enabled === true,
      customer_bookings: Array.isArray(ctx.customer_bookings) ? ctx.customer_bookings : [],
      journey: extra?.journey ?? null,
      selected_offer_id: extra?.selectedOfferId ?? null,
      message_id: extra?.messageId ?? "",
    }, 205_000),
    callSecret: () => ai("/whatsapp/call-secret", {}, 15_000),
    voiceNote: (audio, ctx, extra) => ai("/whatsapp/voice-note", {
      audio,
      instructions: ctx.instructions,
      previous: ctx.previous_reply ?? "",
      snippet: Array.isArray(ctx.conversation_snippet) ? ctx.conversation_snippet : [],
      customer_bookings: Array.isArray(ctx.customer_bookings) ? ctx.customer_bookings : [],
      journey: extra?.journey ?? null,
      message_id: extra?.messageId ?? "",
    }, 205_000),
    sendVisualJourneyLink: async (chatId, reply) => {
      const appUrl = (
        env["PUBLIC_APP_URL"] || env["VITE_PUBLIC_APP_URL"] || env["APP_URL"] || env["SITE_URL"] || ""
      ).trim().replace(/\/+$/, "");
      if (!reply.form_business_id || !appUrl) return false;
      try {
        const token = await rpcDirect<string | null>("create_booking_form_token", {
          p_business_id: reply.form_business_id,
          p_category: reply.form_category || "restaurant",
          p_customer_wa_id: chatId,
          p_customer_phone: phoneFromChat(chatId),
          p_conversation_id: null,
          p_offer_id: reply.selected_offer_id || null,
          p_offer_group: reply.offer_group || "",
          p_prefilled_data: reply.prefilled_data ?? {},
          p_journey_id: null,
        });
        if (!token) return false;
        const url = `${appUrl}/r/${token}`;
        await client.sendText(chatId, `👉 Voici votre page interactive NEXORA (catalogue & formulaire pré-rempli) : ${url}`);
        return true;
      } catch {
        return false;
      }
    },
    finish: (conversation, id, reply) => sql("central_finish_text", {
      p_conversation_id: conversation, p_message_id: id, p_body: reply.text, p_model: reply.model,
      p_input: reply.usage?.input_tokens ?? 0, p_output: reply.usage?.output_tokens ?? 0,
    }),
  };

  const queue = new Map<string, Promise<void>>();
  const processing = new Set<string>();
  function receive(incoming: Incoming, source: "message" | "any") {
    countEvent(source);
    if (incoming.type === "ptt" || incoming.type === "audio") countEvent("voiceNote");
    const id = serialized(incoming.id);
    const keyFromMe = typeof incoming.id === "object" && incoming.id?.fromMe;
    const mime = typeof incoming.mimetype === "string" ? incoming.mimetype.toLowerCase() : "";
    // Temporary diagnostics: type/flags only — never body, ids, or media bytes.
    console.info(
      `openwa:msg-seen source=${source} type=${safeMsgType(incoming.type)} media=${incoming.isMedia === true} `
      + `notify=${incoming.isNotification === true} fromMe=${incoming.fromMe === true} self=${incoming.self === "in" || incoming.self === "out" ? incoming.self : "unset"} `
      + `mime=${mime.includes("audio") || mime.includes("ogg") || mime.includes("opus") ? "audio" : mime ? "other" : "none"}`,
    );
    const outboundOnAny = Boolean(incoming.fromMe === true || incoming.self === "out" || id?.startsWith("true_"));
    if (incoming.fromMe || keyFromMe || incoming.self === "out" || id?.startsWith("true_")) return;
    const voiceHint = incoming.type === "ptt" || incoming.type === "audio"
      || (incoming.isMedia === true && (mime.includes("ogg") || mime.includes("opus") || mime.startsWith("audio/")));
  // onAnyMessage often omits fromMe on inbound PTT; only drop explicit outbound evidence.
    const inboundOnAny = incoming.fromMe === false || incoming.self === "in" || id?.startsWith("false_");
    if (source === "any" && !inboundOnAny) {
      if (voiceHint && !outboundOnAny) {
        console.info(`openwa:msg-accept-ptt-uncertain source=${source} type=${safeMsgType(incoming.type)}`);
      } else {
        console.info(`openwa:msg-skipped direction-uncertain source=${source} type=${safeMsgType(incoming.type)}`);
        return;
      }
    }
    // OpenWA documents `from` as the reply address. Never rewrite a private LID.
    const chatId = normalizeDirectChat(serialized(incoming.chatId) || incoming.chatId);
    const chat = normalizeDirectChat(serialized(incoming.from) || incoming.from) || chatId;
    if (incoming.isGroupMsg || incoming.broadcast || !chat || (serialized(incoming.chatId) && !chatId)) {
      if (source === "message") console.info(`openwa:text-skipped non-direct peer=${peerKind(serialized(incoming.from) || incoming.from)}`);
      return;
    }
    if (incoming.isNotification) {
      if (source === "message") console.info("openwa:text-skipped non-text-or-missing-id");
      return;
    }
    // OpenWA docs: voice notes arrive as type audio (ogg) or ptt.
    const voiceNote = incoming.type === "ptt" || incoming.type === "audio"
      || (incoming.isMedia === true && (mime.includes("ogg") || mime.includes("opus") || mime.startsWith("audio/")));
    const interactiveReplyType = incoming.type === "buttons_response"
      || incoming.type === "list_response"
      || incoming.type === "template_button_reply"
      || incoming.type === "interactive_response"
      || incoming.type === "interactive";
    const text = extractIncomingText(incoming);
    if (!id || (!voiceNote && (!text || (!interactiveReplyType && incoming.isMedia) ||
      (incoming.type !== undefined && incoming.type !== "chat" && incoming.type !== "text" && !interactiveReplyType)))) {
      if (source === "message") console.info(`openwa:text-skipped non-text-or-missing-id type=${safeMsgType(incoming.type)}`);
      return;
    }
    if (processing.has(id)) return;
    processing.add(id);
    console.info(`openwa:${voiceNote ? "voice-note" : "text"}-received source=${source}`);
    const pending = (queue.get(chat) ?? Promise.resolve()).then(async () => {
      let inboundBody = text;
      let voiceTranscript = "";
      let reply: LiveReply | VoiceNoteReply | null = null;
      const selectedOfferIdFromButton = extractSelectedOfferId(incoming);
      if (voiceNote) {
        if (!engineConfigured || !client.decryptMedia || !backend.voiceNote) {
          console.warn("openwa:voice-note-unavailable");
          try { await client.sendText(chat, "J’ai bien reçu votre note vocale, mais l’audio n’est pas encore disponible sur ce canal. Écrivez-moi en texte."); } catch { /* ignore */ }
          return;
        }
        let decrypted: unknown;
        try {
          decrypted = await client.decryptMedia(incoming);
        } catch (error) {
          console.warn(`openwa:voice-note-decrypt-threw ${safeCode((error as { code?: unknown } | null)?.code)}`);
          try { await client.sendText(chat, "Je n’ai pas pu lire cette note vocale. Réessayez ou écrivez-moi en texte."); } catch { /* ignore */ }
          return;
        }
        const audio = audioDataUrl(decrypted);
        if (!audio || audio.length > 6_000_000) {
          const kind = typeof decrypted === "string" ? (/^data:([a-z]+\/[a-z0-9.+-]+)/i.exec(decrypted)?.[1] ?? "text") : typeof decrypted;
          const size = typeof decrypted === "string" ? decrypted.length
            : decrypted instanceof Uint8Array ? decrypted.byteLength
            : typeof Buffer !== "undefined" && Buffer.isBuffer(decrypted) ? decrypted.length : 0;
          console.warn(`openwa:voice-note-decrypt-failed shape=${kind} size=${size}`);
          try { await client.sendText(chat, "Je n’ai pas pu lire cette note vocale. Réessayez ou écrivez-moi en texte."); } catch { /* ignore */ }
          return;
        }
        const noteCtx = await backend.context(undefined, chat);
        if (!canAnswer(noteCtx)) { console.info(`openwa:voice-note-paused ${assistantPauseReason(noteCtx)}`); return; }
        try {
          const voiceReply = await backend.voiceNote(audio, noteCtx, { messageId: id });
          reply = voiceReply;
          voiceTranscript = voiceReply.transcript ?? "";
        } catch (error) {
          console.warn(`openwa:voice-note-engine-failed ${safeStage(error)}`);
          try { await client.sendText(chat, "J’ai reçu votre note vocale, mais je n’ai pas pu la traiter. Écrivez-moi en texte."); } catch { /* ignore */ }
          return;
        }
        inboundBody = voiceTranscript.trim().slice(0, 4000) || "[note vocale]";
      }
      const conversation = await sql<string | null>("central_receive_text", { p_chat: chat, p_message_id: id, p_body: inboundBody });
      if (!conversation) { console.info("openwa:text-already-seen-or-session-ineligible"); return; }
      if (!engineConfigured) return;
      const ctx = await backend.context(conversation);
      if (!canAnswer(ctx)) { console.info(`openwa:text-paused ${assistantPauseReason(ctx)}`); return; }
      const existingJourney = await rpcDirect<JourneySnapshot | null>("get_conversation_journey", { p_conversation_id: conversation }).catch(() => null);
      if (!voiceNote) {
        reply = await backend.reply(text, ctx, {
          journey: existingJourney,
          selectedOfferId: selectedOfferIdFromButton,
          messageId: id,
        });
      }
      let persistedJourneyId: string | null = existingJourney?.id ?? null;
      if (reply?.journey) {
        persistedJourneyId = await rpcDirect<string | null>("upsert_conversation_journey", {
          p_conversation_id: conversation,
          p_customer_wa_id: chat,
          p_channel: reply.journey.channel || (voiceNote ? "voice_note" : "whatsapp_text"),
          p_state: reply.journey.state,
          p_requested_category: reply.journey.requested_category || "",
          p_requested_operation: reply.journey.requested_operation || "",
          p_business_id: reply.journey.business_id || null,
          p_offer_group: reply.journey.offer_group || "",
          p_selected_offer_id: reply.journey.selected_offer_id || null,
          p_selected_offer_name: reply.journey.selected_offer_name || "",
          p_selected_offer_price_cents: reply.journey.selected_offer_price_cents ?? null,
          p_prefilled_data: reply.journey.prefilled_data ?? {},
          p_last_message_id: id,
        }).catch(() => persistedJourneyId);
      }
      // Web App only: never create bookings/orders via chat RPC tools (they confuse the journey).
      // Force the interactive form path whenever an establishment is known.
      if (reply?.action) {
        console.info(`openwa:channel-action-blocked name=${reply.action.name} — redirecting to Web App`);
        reply = {
          ...reply,
          action: null,
          interactive_mode: reply.form_business_id ? "form" : (reply.interactive_mode ?? "none"),
          text: reply.text?.trim()
            || "Ouvrez le catalogue NEXORA ci-dessous pour voir les offres et finaliser votre demande.",
        };
      }
      if (!reply?.configured || !reply.text?.trim()) { console.warn("openwa:text-empty-reply"); return; }
      let outboundText = reply.text.replace(/\*\*([^*]+)\*\*/g, "*$1*").replace(/^#{1,6}\s+(.+)$/gm, "*$1*");
      const appUrl = (
        env["PUBLIC_APP_URL"] || env["VITE_PUBLIC_APP_URL"] || env["APP_URL"] || env["SITE_URL"] || ""
      ).trim().replace(/\/+$/, "");
      let generatedFormUrl: string | null = null;
      if (reply.form_business_id) {
        try {
          const token = await rpcDirect<string | null>("create_booking_form_token", {
            p_business_id: reply.form_business_id,
            p_category: reply.form_category || "restaurant",
            p_customer_wa_id: chat,
            p_customer_phone: phoneFromChat(chat),
            p_conversation_id: conversation,
            p_offer_id: reply.selected_offer_id || null,
            p_offer_group: reply.offer_group || "",
            p_prefilled_data: reply.prefilled_data ?? {},
            p_journey_id: persistedJourneyId,
          });
          if (token && appUrl) {
            generatedFormUrl = `${appUrl}/r/${token}`;
            console.info(`openwa:webapp-cta-ready url=${generatedFormUrl.slice(0, 80)}`);
          } else if (token && !appUrl) {
            console.error(
              "openwa:PUBLIC_APP_URL-missing — le catalogue Web App ne peut pas s’ouvrir. " +
              "Définissez PUBLIC_APP_URL=https://votre-domaine-nexora sur le service nexora-openwa (Railway).",
            );
          } else if (!token) {
            console.warn("openwa:form-token-empty");
          }
        } catch (error) {
          console.warn(`openwa:form-token-failed ${safeStage(error)}`);
        }
      }
      let sentId: string | null = null;
      try {
        const latest = await backend.context(conversation);
        if (!canAnswer(latest)) { console.info(`openwa:text-paused ${assistantPauseReason(latest)}`); return; }
        try {
          const audioOut = voiceNote && "audio" in reply ? reply.audio : null;
          let result: string | boolean = false;
          let imagesSentInCarousel = false;
          const businesses = Array.isArray(reply.businesses) ? reply.businesses : [];
          const offerItems = Array.isArray(reply.offers) ? reply.offers.slice(0, 6) : [];
          const interactiveMode = reply.interactive_mode ?? (businesses.length > 0 ? "discover" : "none");
          const mediaItems = !voiceNote && Array.isArray(reply.media) ? reply.media.slice(0, 6) : [];
          const convKey = (conversation || "nx").replace(/[^a-zA-Z0-9]/g, "").slice(0, 8) || "nx";

          async function trySendInteractive(doc: ReturnType<typeof renderInteractive>, label: string): Promise<string | boolean> {
            if (!client.sendInteractive || doc.mode !== "interactive") return false;
            try {
              const res = await client.sendInteractive(chat, doc.content);
              if (res) {
                console.info(`openwa:interactive-accepted label=${label} type=${doc.content.type}`);
                return res;
              }
              console.warn(`openwa:interactive-empty label=${label} type=${doc.content.type}`);
              return false;
            } catch (err) {
              const msg = err instanceof Error ? err.message.replace(/\s+/g, " ").slice(0, 180) : "error";
              console.warn(`openwa:interactive-rejected label=${label} type=${doc.content.type} reason=${msg}`);
              return false;
            }
          }

          const wantsOrderIntent = /\b(commander|commande|plat|plats|livraison|emporter|menu|repas)\b/i.test(
            `${reply.text ?? ""}\n${outboundText}`,
          );
          const finalizeCtaLabel = reply.form_category === "restaurant" && (reply.offer_group === "menu" || wantsOrderIntent)
            ? "Commander"
            : reply.form_category === "beauty"
              ? "Prendre RDV"
              : "Réserver";
          const catalogCtaLabel = reply.offer_group === "space"
            ? "Voir les espaces disponibles"
            : reply.form_category === "hotel"
              ? "Voir les chambres disponibles"
              : reply.form_category === "apartment"
                ? "Voir les logements disponibles"
                : reply.form_category === "beauty"
                  ? "Voir les prestations"
                  : wantsOrderIntent
                    ? "Commander"
                    : "Découvrir le menu";

          // For voice notes: send spoken reply first, then deliver native Web App CTA button / link seamlessly!
          if (audioOut && client.sendPtt) {
            result = await client.sendPtt(chat, audioOut);
            if ((interactiveMode === "form" || interactiveMode === "offers_carousel") && generatedFormUrl) {
              const ctaDoc = renderInteractive({
                kind: "buttons",
                conversationId: convKey,
                body: interactiveMode === "form"
                  ? "Votre formulaire pré-rempli est prêt :"
                  : "Découvrez les offres disponibles en images :",
                urlChoices: [{ type: "url", label: interactiveMode === "form" ? finalizeCtaLabel : catalogCtaLabel, url: generatedFormUrl }],
              });
              const ctaSent = await trySendInteractive(ctaDoc, "voice-webapp-cta");
              if (!ctaSent) {
                await client.sendText(chat, `👉 ${interactiveMode === "form" ? finalizeCtaLabel : catalogCtaLabel} : ${generatedFormUrl}`).catch(() => undefined);
              }
            }
          } else if (interactiveMode === "form") {
            if (generatedFormUrl && client.sendInteractive) {
              const coverPath = businesses[0]?.cover_path || "";
              const coverUrl = coverPath ? await signStoragePath(coverPath) : null;
              const placeLabel = businesses[0]
                ? `${businesses[0].name}${businesses[0].commune || businesses[0].city ? ` · ${businesses[0].commune || businesses[0].city}` : ""}`
                : "NEXORA";
              // Prefer a cover image + Finaliser CTA (social-style card). Fallback: buttons only, then image+text.
              if (coverUrl && /^https:\/\/.+/i.test(coverUrl)) {
                const coverCta = renderInteractive({
                  kind: "buttons",
                  conversationId: convKey,
                  body: outboundText.trim().slice(0, 900) || placeLabel,
                  imageUrl: coverUrl,
                  urlChoices: [{ type: "url", label: finalizeCtaLabel, url: generatedFormUrl }],
                });
                result = await trySendInteractive(coverCta, "form-cover-cta");
                if (!result) {
                  const cardDoc = renderInteractive({
                    kind: "carousel",
                    conversationId: convKey,
                    body: outboundText.trim().slice(0, 900) || placeLabel,
                    cards: [{
                      body: placeLabel.slice(0, 200),
                      imageUrl: coverUrl,
                      urlChoices: [{ type: "url", label: finalizeCtaLabel, url: generatedFormUrl }],
                    }],
                  });
                  result = await trySendInteractive(cardDoc, "form-cover-carousel");
                }
                if (!result && client.sendImage) {
                  await client.sendImage(chat, coverUrl, placeLabel.slice(0, 200)).catch(() => undefined);
                }
              }
              if (!result) {
                const ctaDoc = renderInteractive({
                  kind: "buttons",
                  conversationId: convKey,
                  body: outboundText.trim().slice(0, 1000),
                  urlChoices: [{ type: "url", label: finalizeCtaLabel, url: generatedFormUrl }],
                });
                result = await trySendInteractive(ctaDoc, "form-url-cta");
              }
            }
            if (!result) {
              const formBody = generatedFormUrl
                ? `${outboundText.trim()}\n\n👉 Ouvrir le formulaire interactif : ${generatedFormUrl}`
                : outboundText.trim();
              outboundText = formBody;
              result = await client.sendText(chat, formBody.slice(0, 4000));
            }
          } else if (interactiveMode === "offers_carousel") {
            // Web App first — never trap the client in a WhatsApp list that promises a form and then stops.
            if (generatedFormUrl && client.sendInteractive) {
              const webAppCta = renderInteractive({
                kind: "buttons",
                conversationId: convKey,
                body: outboundText.trim().slice(0, 1000),
                urlChoices: [{ type: "url", label: catalogCtaLabel, url: generatedFormUrl }],
              });
              result = await trySendInteractive(webAppCta, "offers-webapp-cta");
            }
            // Optional native carousel ONLY as enrichment when Web App CTA already succeeded and images exist
            if (result && offerItems.length >= 2 && client.sendInteractive && generatedFormUrl) {
              const fallbackCover = businesses[0]?.cover_path || "";
              const signedOffers = (await Promise.all(offerItems.slice(0, 5).map(async (o) => {
                const path = o.image_path || fallbackCover;
                const imageUrl = path ? await signStoragePath(path) : null;
                return { offer: o, imageUrl };
              }))).filter((entry): entry is { offer: typeof offerItems[number]; imageUrl: string } =>
                Boolean(entry.imageUrl && /^https:\/\/.+/i.test(entry.imageUrl)),
              );
              if (signedOffers.length >= 2) {
                const renderedCarousel = renderInteractive({
                  kind: "carousel",
                  conversationId: convKey,
                  body: "Aperçu rapide des offres (ouvrez aussi le catalogue pour réserver) :",
                  cards: signedOffers.map(({ offer: o, imageUrl }) => ({
                    body: `${o.name} — ${o.price_label}`.slice(0, 200),
                    imageUrl,
                    urlChoices: [{ type: "url" as const, label: (o.action_label || "Voir l'offre").slice(0, 24), url: `${generatedFormUrl}?offer=${encodeURIComponent(o.id)}` }],
                  })),
                });
                const carouselOk = await trySendInteractive(renderedCarousel, "offers-carousel-enrichment");
                if (carouselOk) imagesSentInCarousel = true;
              }
            }
            if (!result) {
              outboundText = generatedFormUrl
                ? `${outboundText.trim()}\n\n👉 ${catalogCtaLabel} : ${generatedFormUrl}`
                : `${outboundText.trim()}\n\n${offerItems.slice(0, 6).map((o) => `• *${o.name}* — ${o.price_label}`).join("\n")}\n\n⚠️ Catalogue web indisponible pour le moment. Réessayez ou contactez l’établissement.`;
            }
          } else if (!audioOut && interactiveMode === "media_carousel" && mediaItems.length > 0) {
            if (generatedFormUrl && client.sendInteractive) {
              const ctaDoc = renderInteractive({
                kind: "buttons",
                conversationId: convKey,
                body: outboundText.slice(0, 1000),
                urlChoices: [{ type: "url", label: "Réserver sur NEXORA", url: generatedFormUrl }],
              });
              result = await trySendInteractive(ctaDoc, "media-webapp-cta");
            } else if (businesses[0] && client.sendInteractive) {
              const renderedBtn = renderInteractive({
                kind: "buttons",
                conversationId: convKey,
                body: outboundText.slice(0, 1000),
                choices: [{ key: `bk${businesses[0].id.slice(0, 6)}`, label: "Réserver" }],
              });
              result = await trySendInteractive(renderedBtn, "media-reserve-btn");
            }
          } else if (!audioOut && interactiveMode !== "none" && businesses.length > 0 && client.sendInteractive) {
            if (businesses.length === 1 && businesses[0]) {
              const b = businesses[0];
              // Cover image + Finaliser / catalogue CTA (same visual language as form mode)
              if (generatedFormUrl) {
                const coverUrl = b.cover_path ? await signStoragePath(b.cover_path) : null;
                const placeLabel = `${b.name}${b.commune || b.city ? ` · ${b.commune || b.city}` : ""}`;
                if (coverUrl && /^https:\/\/.+/i.test(coverUrl)) {
                  const coverCta = renderInteractive({
                    kind: "buttons",
                    conversationId: convKey,
                    body: outboundText.slice(0, 900) || placeLabel,
                    imageUrl: coverUrl,
                    urlChoices: [{ type: "url", label: finalizeCtaLabel, url: generatedFormUrl }],
                  });
                  result = await trySendInteractive(coverCta, "single-business-cover-cta");
                  if (!result) {
                    const cardDoc = renderInteractive({
                      kind: "carousel",
                      conversationId: convKey,
                      body: outboundText.slice(0, 900) || placeLabel,
                      cards: [{
                        body: placeLabel.slice(0, 200),
                        imageUrl: coverUrl,
                        urlChoices: [{ type: "url", label: finalizeCtaLabel, url: generatedFormUrl }],
                      }],
                    });
                    result = await trySendInteractive(cardDoc, "single-business-cover-carousel");
                  }
                  if (!result && client.sendImage) {
                    await client.sendImage(chat, coverUrl, placeLabel.slice(0, 200)).catch(() => undefined);
                  }
                }
                if (!result) {
                  const ctaDoc = renderInteractive({
                    kind: "buttons",
                    conversationId: convKey,
                    body: outboundText.slice(0, 1000),
                    urlChoices: [{ type: "url", label: finalizeCtaLabel, url: generatedFormUrl }],
                  });
                  result = await trySendInteractive(ctaDoc, "single-business-webapp-cta");
                }
              }
              if (!result) {
                const choices = interactiveMode === "details"
                  ? [
                      { key: `bk${b.id.slice(0, 6)}`, label: "Réserver" },
                      { key: `md${b.id.slice(0, 6)}`, label: "Voir les photos" },
                    ]
                  : [
                      { key: `bk${b.id.slice(0, 6)}`, label: "Réserver" },
                      { key: `md${b.id.slice(0, 6)}`, label: "Voir les photos" },
                    ];
                const rendered = renderInteractive({
                  kind: "buttons",
                  conversationId: convKey,
                  body: outboundText.slice(0, 1000),
                  choices,
                });
                result = await trySendInteractive(rendered, "single-business-buttons");
              }
              if (!result && generatedFormUrl) {
                outboundText = `${outboundText.trim()}\n\n👉 ${catalogCtaLabel} : ${generatedFormUrl}`;
              }
            } else if (businesses.length > 1) {
              const wantsOrderCta = /\b(commander|commande|plat|plats|livraison|emporter|menu|repas)\b/i.test(
                `${outboundText}\n${reply.text ?? ""}`,
              );
              const ctaForCategory = (category: string) => {
                if (category === "restaurant") return wantsOrderCta ? "Commander" : "Réserver";
                if (category === "beauty") return "Prendre RDV";
                return "Réserver";
              };
              const modeQuery = (category: string) => {
                if (category !== "restaurant") return "";
                return wantsOrderCta ? "?mode=order" : "?mode=table";
              };
              const cardsWithUrls = await Promise.all(businesses.slice(0, 5).map(async (b) => {
                const imageUrl = b.cover_path ? await signStoragePath(b.cover_path) : null;
                let formUrl: string | null = null;
                if (appUrl) {
                  try {
                    const token = await rpcDirect<string | null>("create_booking_form_token", {
                      p_business_id: b.id,
                      p_category: b.category || "restaurant",
                      p_customer_wa_id: chat,
                      p_customer_phone: phoneFromChat(chat),
                      p_conversation_id: conversation,
                      p_offer_id: null,
                      p_offer_group: "",
                      p_prefilled_data: {},
                      p_journey_id: persistedJourneyId,
                    });
                    if (token) formUrl = `${appUrl}/r/${token}${modeQuery(b.category)}`;
                  } catch (error) {
                    console.warn(`openwa:discover-token-failed biz=${b.id.slice(0, 8)} ${safeStage(error)}`);
                  }
                }
                return { business: b, imageUrl, formUrl };
              }));
              const signedCards = cardsWithUrls.filter((entry): entry is {
                business: typeof businesses[number];
                imageUrl: string;
                formUrl: string;
              } => Boolean(entry.imageUrl && entry.formUrl && /^https:\/\/.+/i.test(entry.imageUrl)));
              if (signedCards.length >= 2) {
                const renderedCarousel = renderInteractive({
                  kind: "carousel",
                  conversationId: convKey,
                  body: outboundText.slice(0, 1000),
                  cards: signedCards.map(({ business: b, imageUrl, formUrl }) => ({
                    body: `${b.name}${b.commune || b.city ? ` · ${b.commune || b.city}` : ""}`.slice(0, 200),
                    imageUrl,
                    urlChoices: [{ type: "url" as const, label: ctaForCategory(b.category).slice(0, 24), url: formUrl }],
                  })),
                });
                result = await trySendInteractive(renderedCarousel, "discover-carousel");
              }
              if (!result) {
                const withUrls = cardsWithUrls.filter((entry) => entry.formUrl);
                if (withUrls.length > 0) {
                  const linkLines = withUrls.slice(0, 6).map(({ business: b, formUrl }) =>
                    `• *${b.name}* — ${ctaForCategory(b.category)} : ${formUrl}`,
                  );
                  outboundText = `${outboundText.trim()}\n\n${linkLines.join("\n")}`;
                  result = await client.sendText(chat, outboundText.slice(0, 4000));
                } else {
                  const renderedList = renderInteractive({
                    kind: "list",
                    conversationId: convKey,
                    body: outboundText.slice(0, 1000),
                    buttonLabel: "Voir les établissements",
                    rows: businesses.slice(0, 6).map((b, idx) => ({
                      key: `ls${idx}${b.id.slice(0, 4)}`,
                      title: b.name.slice(0, 24),
                      description: [b.category, b.commune || b.city].filter(Boolean).join(" · ").slice(0, 72),
                    })),
                  });
                  result = await trySendInteractive(renderedList, "discover-list");
                }
              }
            }
          }
          if (!result) {
            result = audioOut && client.sendPtt
              ? await client.sendPtt(chat, audioOut)
              : await client.sendText(chat, outboundText.slice(0, 4000));
          }
          if (typeof result === "string" && result.trim()) {
            sentId = result;
            console.info(audioOut && client.sendPtt ? "openwa:voice-note-accepted" : "openwa:text-accepted");
          } else if (result === true) {
            console.info(audioOut && client.sendPtt ? "openwa:voice-note-accepted" : "openwa:text-accepted");
          } else console.warn("openwa:text-send-not-confirmed");
          const remainingMedia = imagesSentInCarousel
            ? mediaItems.filter((item) => item.media_type === "video")
            : mediaItems;
          if (!voiceNote && remainingMedia.length > 0 && supabase && key) {
            for (const item of remainingMedia) {
              try {
                const url = await signStoragePath(item.path);
                if (!url) continue;
                if (item.media_type === "video") {
                  if (client.sendFile) await client.sendFile(chat, url, "video.mp4", item.caption.slice(0, 200));
                  else await client.sendText(chat, `${item.caption || "Vidéo"} : ${url}`);
                } else if (client.sendImage) {
                  await client.sendImage(chat, url, item.caption.slice(0, 200));
                } else {
                  await client.sendText(chat, `${item.caption || "Photo"} : ${url}`);
                }
                console.info(`openwa:media-sent type=${item.media_type}`);
              } catch {
                console.warn("openwa:media-send-failed");
              }
            }
          }
        } catch (error) {
          const info = error as { code?: unknown; outcome?: string } | null;
          console.warn(`openwa:text-send-failed ${safeCode(info?.code)} ${info?.outcome === "not_sent" ? "not_sent" : "unknown"}`);
        }
      } finally {
        // Never repeat sendText on an uncertain transport result. Only the provider ID counts as accepted.
        await backend.finish(conversation, sentId, { ...reply, text: outboundText });
      }
    }).catch((error: unknown) => console.warn(`openwa:text-workflow-failed ${safeStage(error)}`));
    queue.set(chat, pending);
    void pending.finally(() => {
      processing.delete(id);
      if (queue.get(chat) === pending) queue.delete(chat);
    });
  }
  const calls = env["OPENWA_AI_CALLS_ENABLED"]?.trim().toLowerCase();
  const voiceEnabled = calls === "true" || (!calls && railway);
  if (voiceEnabled) {
    void backend.callSecret().then((secret) => {
      patchCallReadiness({ openaiConfigured: Boolean(secret?.clientSecret) });
    }).catch(() => patchCallReadiness({ openaiConfigured: false }));
    await attachVoiceAssistant(client, backend);
  } else {
    console.info("openwa:voice-disabled");
    patchCallReadiness({ listenersReady: false, lastError: "voice-disabled" });
  }
  const messageHandle = await Promise.resolve(client.onMessage((incoming) => receive(incoming, "message")));
  let anyHandle: { active?: boolean } | undefined;
  try {
    const anyResult = await Promise.resolve(client.onAnyMessage?.((incoming) => receive(incoming, "any")));
    anyHandle = anyResult && typeof anyResult === "object" ? anyResult as { active?: boolean } : undefined;
  } catch { console.warn("openwa:any-listener-unavailable"); }
  try {
    await Promise.resolve(client.onInteractiveResponse?.((event) => {
      if (!event?.messageId || !event.chatId) return;
      const interactivePayload: { id?: string; body?: string } = {};
      if (event.id) interactivePayload.id = event.id;
      if (event.label) interactivePayload.body = event.label;
      receive({
        id: event.messageId,
        from: event.senderId || event.chatId,
        chatId: event.chatId,
        type: "interactive_response",
        body: event.label || event.id || "",
        ...(event.id ? { selectedButtonId: event.id } : {}),
        ...(event.label ? { selectedDisplayText: event.label } : {}),
        interactiveResponse: interactivePayload,
      }, "message");
    }));
    console.info("openwa:interactive-response-listener-ready");
  } catch { console.warn("openwa:interactive-response-listener-unavailable"); }
  const messageActive = messageHandle && typeof messageHandle === "object" && "active" in messageHandle
    ? messageHandle.active !== false : true;
  const anyActive = anyHandle?.active ?? false;
  if (!messageActive && !anyActive) throw new Error("Écoute WhatsApp indisponible");
  try {
    client.onEvent?.((event) => {
      const type = typeof event?.type === "string" ? event.type : "";
      if (/call|ptt|audio|voice/i.test(type)) console.info(`openwa:wa-event type=${type.slice(0, 48)}`);
    });
  } catch { console.warn("openwa:event-listener-unavailable"); }
  console.log("openwa:text-listener-ready sdk=5.15.2");
  startHeartbeat(client);
  async function flushOutbound() {
    try {
      const jobs = await sql<{ id: string; chat: string; body: string; attempts: number }[] | null>(
        "claim_whatsapp_outbound",
        { p_limit: 10 },
      );
      if (!Array.isArray(jobs) || jobs.length === 0) return;
      for (const job of jobs) {
        const chat = normalizeDirectChat(job.chat);
        if (!chat || !job.body?.trim()) {
          await sql("finish_whatsapp_outbound", {
            p_id: job.id, p_ok: false, p_error: "invalid-chat-or-body",
          }).catch(() => undefined);
          continue;
        }
        try {
          const result = await client.sendText(chat, job.body.slice(0, 4000));
          const ok = result === true || (typeof result === "string" && result.trim().length > 0);
          await sql("finish_whatsapp_outbound", {
            p_id: job.id, p_ok: ok, p_error: ok ? null : "send-not-confirmed",
          });
          if (ok) console.info(`openwa:outbound-sent kind-job attempts=${job.attempts}`);
          else console.warn("openwa:outbound-send-not-confirmed");
        } catch (error) {
          await sql("finish_whatsapp_outbound", {
            p_id: job.id,
            p_ok: false,
            p_error: error instanceof Error ? error.message.slice(0, 200) : "send-failed",
          }).catch(() => undefined);
          console.warn(`openwa:outbound-send-failed ${safeCode((error as { code?: unknown } | null)?.code)}`);
        }
      }
    } catch (error) {
      console.warn(`openwa:outbound-claim-failed ${safeStage(error)}`);
    }
  }
  async function flushWebhooks() {
    try {
      const jobs = await sql<{
        id: string; url: string; secret: string; event: string; payload: unknown; attempts: number;
      }[] | null>("claim_webhook_deliveries", { p_limit: 5 });
      if (!Array.isArray(jobs) || jobs.length === 0) return;
      for (const job of jobs) {
        if (!job.url?.startsWith("https://")) {
          await sql("finish_webhook_delivery", {
            p_id: job.id, p_ok: false, p_status_code: null, p_error: "invalid-url",
          }).catch(() => undefined);
          continue;
        }
        try {
          const body = JSON.stringify(job.payload ?? { event: job.event });
          const headers: Record<string, string> = {
            "Content-Type": "application/json",
            "User-Agent": "NEXORA-Webhook/1.0",
            "X-Nexora-Event": job.event || "unknown",
          };
          if (job.secret) {
            const digest = createHash("sha256").update(`${job.secret}.${body}`).digest("hex");
            headers["X-Nexora-Signature"] = `sha256=${digest}`;
          }
          const response = await http(job.url, {
            method: "POST",
            headers,
            body,
            signal: AbortSignal.timeout(12_000),
            redirect: "error",
          });
          const ok = response.ok;
          await sql("finish_webhook_delivery", {
            p_id: job.id,
            p_ok: ok,
            p_status_code: response.status,
            p_error: ok ? null : `HTTP ${response.status}`,
          });
          if (ok) console.info(`openwa:webhook-delivered attempts=${job.attempts}`);
          else console.warn(`openwa:webhook-http-${response.status}`);
        } catch (error) {
          await sql("finish_webhook_delivery", {
            p_id: job.id,
            p_ok: false,
            p_status_code: null,
            p_error: error instanceof Error ? error.message.slice(0, 200) : "delivery-failed",
          }).catch(() => undefined);
          console.warn("openwa:webhook-delivery-failed");
        }
      }
    } catch (error) {
      console.warn(`openwa:webhook-claim-failed ${safeStage(error)}`);
    }
  }
  const outboundTimer = setInterval(() => {
    void flushOutbound();
    void flushWebhooks();
  }, 4_000);
  outboundTimer.unref?.();
  void flushOutbound();
  void flushWebhooks();
  void backend.context().then((ctx) => {
    console.info(`openwa:assistant-context ${canAnswer(ctx) ? "enabled" : assistantPauseReason(ctx)}`);
  }).catch((error: unknown) => console.warn(`openwa:assistant-context-failed ${safeStage(error)}`));
  async function checkEngine(attempt = 0) {
    try {
      const status = await ai<EngineStatus>("/whatsapp/status", {}, 5_000);
      const revision = status?.revision && /^[0-9a-f]{7,8}$/i.test(status.revision) ? status.revision : "unknown";
      console.info(`openwa:engine-status text=${status?.text === true} voice=${status?.voice === true} catalog=${status?.catalog === true} git=${revision}`);
      const missing = [
        !status?.text && "clé OpenAI texte", !status?.catalog && "SUPABASE_URL ou SUPABASE_ANON_KEY",
        voiceEnabled && !status?.voice && "OPENAI_API_KEY pour les appels",
      ].filter(Boolean);
      report({ engine: revision, error: missing.length ? `Configuration manquante dans nexora-ai-engine : ${missing.join(", ")}.` : null });
    } catch (error) {
      const reason = safeStage(error);
      console.warn(`openwa:engine-status-failed ${reason}`);
      if (railway && attempt < 2 && /network:|timeout|HTTP 50[234]/.test(reason)) {
        setTimeout(() => void checkEngine(attempt + 1), attempt === 0 ? 5_000 : 15_000).unref();
        return;
      }
      report({ error: reason.endsWith("HTTP 401") ? "Vérifier NEXORA_INTERSERVICE_TOKEN sur les deux services." : `Moteur IA indisponible : ${reason}.` });
    }
  }
  if (!engineConfigured) return;
  void checkEngine();
}

export function canAnswer(ctx: LiveContext | null): ctx is LiveContext {
  return ctx?.enabled === true && (ctx.daily_limit === null || ctx.tokens_used < ctx.daily_limit);
}

export function assistantPauseReason(ctx: LiveContext | null) {
  return !ctx ? "context-unavailable" : !ctx.enabled ? "disabled-or-human" : "daily-limit";
}

export function safeStage(error: unknown) {
  const message = error instanceof Error ? error.message : "";
  return /^\/(?:rest\/v1\/rpc\/(?:central_[a-z_]+|claim_whatsapp_outbound|finish_whatsapp_outbound|claim_webhook_deliveries|finish_webhook_delivery)|whatsapp\/[a-z-]+) (?:HTTP [0-9]{3}|timeout|invalid-response|network:[A-Z_a-z]+)$/.test(message) ? message : "unknown";
}

function safeMsgType(value: unknown) {
  return typeof value === "string" && /^[a-z0-9_]{1,32}$/i.test(value) ? value : "unset";
}

export function extractSelectedOfferId(incoming: Incoming): string | null {
  const rawIds: unknown[] = [
    incoming.selectedButtonId,
    incoming.listResponse?.singleSelectReply?.selectedRowId,
    incoming.interactiveResponse?.id,
  ];
  if (incoming.nativeFlowResponseMessage?.paramsJson) {
    try {
      const parsed = JSON.parse(incoming.nativeFlowResponseMessage.paramsJson) as { id?: string };
      rawIds.unshift(parsed.id);
    } catch { /* ignore */ }
  }
  for (const raw of rawIds) {
    if (typeof raw !== "string") continue;
    const dashed = raw.match(/offer_([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})/i);
    if (dashed?.[1]) return dashed[1].toLowerCase();
    const compact = raw.match(/offer([0-9a-f]{32})/i);
    if (compact?.[1]) {
      const h = compact[1].toLowerCase();
      return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20, 32)}`;
    }
  }
  return null;
}

export function extractIncomingText(incoming: Incoming): string {
  const candidates: unknown[] = [
    incoming.selectedDisplayText,
    incoming.listResponse?.title,
    incoming.interactiveResponse?.body,
    incoming.body,
    incoming.content,
    incoming.selectedButtonId,
    incoming.listResponse?.singleSelectReply?.selectedRowId,
    incoming.interactiveResponse?.id,
  ];
  if (incoming.nativeFlowResponseMessage?.paramsJson) {
    try {
      const parsed = JSON.parse(incoming.nativeFlowResponseMessage.paramsJson) as {
        display_text?: string; text?: string; title?: string; id?: string;
      };
      candidates.unshift(parsed.display_text, parsed.text, parsed.title, parsed.id);
    } catch { /* ignore invalid json */ }
  }
  for (const candidate of candidates) {
    if (typeof candidate === "string" && candidate.trim()) {
      return candidate.trim().slice(0, 4000);
    }
  }
  return "";
}

function buildCategoryFormQuestions(category: string) {
  if (category === "hotel" || category === "apartment") {
    return [
      {
        key: "stay",
        label: "Durée du séjour",
        select: "singleSelect" as const,
        options: [
          { key: "n1", label: "1 nuit" },
          { key: "n2", label: "2 à 3 nuits" },
          { key: "n4", label: "4 nuits ou plus" },
        ],
      },
      {
        key: "guests",
        label: "Nombre de personnes",
        select: "singleSelect" as const,
        options: [
          { key: "g1", label: "1 personne" },
          { key: "g2", label: "2 personnes" },
          { key: "g3", label: "3 personnes ou plus" },
        ],
      },
    ];
  }
  if (category === "beauty") {
    return [
      {
        key: "slot",
        label: "Créneau souhaité",
        select: "singleSelect" as const,
        options: [
          { key: "am", label: "Matin" },
          { key: "pm", label: "Après-midi" },
          { key: "ev", label: "Fin de journée" },
        ],
      },
    ];
  }
  return [
    {
      key: "service",
      label: "Moment souhaité",
      select: "singleSelect" as const,
      options: [
        { key: "lunch", label: "Déjeuner" },
        { key: "dinner", label: "Dîner" },
        { key: "takeaway", label: "Commande à emporter" },
      ],
    },
    {
      key: "guests",
      label: "Nombre de personnes",
      select: "singleSelect" as const,
      options: [
        { key: "g2", label: "1 à 2 personnes" },
        { key: "g4", label: "3 à 4 personnes" },
        { key: "g6", label: "5 personnes ou plus" },
      ],
    },
  ];
}
