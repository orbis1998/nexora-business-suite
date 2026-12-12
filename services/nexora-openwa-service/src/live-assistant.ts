import { attachVoiceAssistant, type VoiceClient } from "./voice-assistant.ts";

type Env = Record<string, string | undefined>;
type Incoming = { id: string; from?: string; chatId?: string; fromMe?: boolean; isGroupMsg?: boolean; isMedia?: boolean; isNotification?: boolean; type?: string; body?: string | undefined; content?: string | undefined };
type TextClient = {
  onMessage(cb: (message: Incoming) => void): { active: boolean };
  sendText(chat: string, text: string): Promise<string>;
};
export type LiveContext = { enabled: boolean; instructions: string; previous_reply: string | null; daily_limit: number | null; tokens_used: number };
export type LiveReply = { configured: boolean; text: string; model: string | null; usage: { input_tokens: number; output_tokens: number } | null };
export type LiveBackend = {
  context(conversation?: string, chat?: string): Promise<LiveContext | null>;
  reply(message: string, context: LiveContext): Promise<LiveReply>;
  callSecret(): Promise<{ clientSecret?: string }>;
  finish(conversation: string | null, id: string | null, reply: LiveReply): Promise<unknown>;
};

export function isDirectChat(value: unknown): value is string {
  return typeof value === "string" && /^[0-9]{5,32}@(c\.us|lid|s\.whatsapp\.net)$/.test(value);
}

export function safeCode(value: unknown): string {
  return typeof value === "string" && /^[A-Z][A-Z_]{1,63}$/.test(value) ? value : "unknown";
}

export async function attachLiveAssistant(client: TextClient & VoiceClient, env: Env, sessionId: string, http: typeof fetch = fetch) {
  const supabase = (env["SUPABASE_URL"] || env["VITE_SUPABASE_URL"])?.trim().replace(/\/+$/, "");
  const key = env["SUPABASE_SERVICE_ROLE_KEY"]?.trim();
  const engine = env["NEXORA_AI_ENGINE_URL"]?.trim().replace(/\/+$/, "") ||
    (env["RAILWAY_ENVIRONMENT"] ? "http://nexora-ai-engine.railway.internal:8788" : "");
  const token = env["NEXORA_INTERSERVICE_TOKEN"]?.trim();
  if (!supabase || !key) {
    console.warn("openwa:assistant-storage-config-missing");
    return;
  }
  const engineConfigured = Boolean(engine && token);
  if (!engineConfigured) console.warn("openwa:assistant-engine-config-missing");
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
  const ai = <T>(path: string, body: object, timeout: number) => request<T>(engine, path, { Authorization: `Bearer ${token}` }, body, timeout);
  const backend: LiveBackend = {
    context: (conversation, chat) => sql("central_assistant_context", {
      p_conversation_id: conversation ?? null, p_chat: chat ?? null,
    }),
    reply: (message, ctx) => ai("/whatsapp/reply", { message, instructions: ctx.instructions, previous: ctx.previous_reply }, 205_000),
    callSecret: () => ai("/whatsapp/call-secret", {}, 15_000),
    finish: (conversation, id, reply) => sql("central_finish_text", {
      p_conversation_id: conversation, p_message_id: id, p_body: reply.text, p_model: reply.model,
      p_input: reply.usage?.input_tokens ?? 0, p_output: reply.usage?.output_tokens ?? 0,
    }),
  };

  const queue = new Map<string, Promise<void>>();
  const listener = client.onMessage((incoming) => {
    // OpenWA documents `from` as the reply address. Never rewrite a private LID.
    const chat = incoming.from ?? incoming.chatId;
    const text = (incoming.body || incoming.content || "").trim().slice(0, 4000);
    if (!text || !incoming.id || incoming.fromMe || incoming.isGroupMsg || incoming.isMedia || incoming.isNotification ||
      (incoming.type !== undefined && incoming.type !== "chat") || !isDirectChat(chat)) return;
    console.info("openwa:text-received");
    const pending = (queue.get(chat) ?? Promise.resolve()).then(async () => {
      const conversation = await sql<string | null>("central_receive_text", { p_chat: chat, p_message_id: incoming.id, p_body: text });
      if (!conversation) { console.info("openwa:text-already-seen-or-session-ineligible"); return; }
      if (!engineConfigured) return;
      const ctx = await backend.context(conversation);
      if (!canAnswer(ctx)) { console.info(`openwa:text-paused ${assistantPauseReason(ctx)}`); return; }
      const reply = await backend.reply(text, ctx);
      if (!reply?.configured || !reply.text?.trim()) { console.warn("openwa:text-empty-reply"); return; }
      let id: string | null = null;
      try {
        const latest = await backend.context(conversation);
        if (!canAnswer(latest)) { console.info(`openwa:text-paused ${assistantPauseReason(latest)}`); return; }
        try {
          const result = await client.sendText(chat, reply.text.slice(0, 4000));
          if (typeof result === "string" && result.trim()) {
            id = result;
            console.info("openwa:text-accepted");
          } else console.warn("openwa:text-send-not-confirmed");
        } catch (error) {
          const info = error as { code?: unknown; outcome?: string } | null;
          console.warn(`openwa:text-send-failed ${safeCode(info?.code)} ${info?.outcome === "not_sent" ? "not_sent" : "unknown"}`);
        }
      } finally {
        // Never repeat sendText on an uncertain transport result. Only the provider ID counts as accepted.
        await backend.finish(conversation, id, reply);
      }
    }).catch((error: unknown) => console.warn(`openwa:text-workflow-failed ${safeStage(error)}`));
    queue.set(chat, pending);
    void pending.finally(() => { if (queue.get(chat) === pending) queue.delete(chat); });
  });
  if (!listener.active) throw new Error("Écoute WhatsApp indisponible");
  console.log("openwa:text-listener-ready");
  void backend.context().then((ctx) => {
    console.info(`openwa:assistant-context ${canAnswer(ctx) ? "enabled" : assistantPauseReason(ctx)}`);
  }).catch((error: unknown) => console.warn(`openwa:assistant-context-failed ${safeStage(error)}`));
  if (engineConfigured) {
    void ai<{ text: boolean; voice: boolean; catalog: boolean }>("/whatsapp/status", {}, 5_000).then((status) => {
      console.info(`openwa:engine-status text=${status?.text === true} voice=${status?.voice === true} catalog=${status?.catalog === true}`);
    }).catch((error: unknown) => console.warn(`openwa:engine-status-failed ${safeStage(error)}`));
  }
  const calls = env["OPENWA_AI_CALLS_ENABLED"];
  if (engineConfigured && (calls === "true" || (!calls && env["RAILWAY_ENVIRONMENT"]))) await attachVoiceAssistant(client, backend);
  else if (engineConfigured) console.info("openwa:voice-disabled");
}

export function canAnswer(ctx: LiveContext | null): ctx is LiveContext {
  return ctx?.enabled === true && (ctx.daily_limit === null || ctx.tokens_used < ctx.daily_limit);
}

export function assistantPauseReason(ctx: LiveContext | null) {
  return !ctx ? "context-unavailable" : !ctx.enabled ? "disabled-or-human" : "daily-limit";
}

export function safeStage(error: unknown) {
  const message = error instanceof Error ? error.message : "";
  return /^\/(?:rest\/v1\/rpc\/central_[a-z_]+|whatsapp\/[a-z-]+) (?:HTTP [0-9]{3}|timeout|invalid-response|network:[A-Z_a-z]+)$/.test(message) ? message : "unknown";
}
