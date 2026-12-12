import { attachVoiceAssistant, type VoiceClient } from "./voice-assistant.ts";

type Env = Record<string, string | undefined>;
type Incoming = { id: string; chatId: string; fromMe: boolean; isGroupMsg: boolean; isMedia: boolean; isNotification: boolean; type: string; body?: string | undefined; content?: string | undefined };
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

export async function attachLiveAssistant(client: TextClient & VoiceClient, env: Env, sessionId: string, http: typeof fetch = fetch) {
  const supabase = (env["SUPABASE_URL"] || env["VITE_SUPABASE_URL"])?.trim().replace(/\/+$/, "");
  const key = env["SUPABASE_SERVICE_ROLE_KEY"]?.trim();
  const engine = env["NEXORA_AI_ENGINE_URL"]?.trim().replace(/\/+$/, "") ||
    (env["RAILWAY_ENVIRONMENT"] ? "http://nexora-ai-engine.railway.internal:8788" : "");
  const token = env["NEXORA_INTERSERVICE_TOKEN"]?.trim();
  if (!supabase || !key || !engine || !token) {
    console.warn("openwa:assistant-config-missing");
    return;
  }
  async function post<T>(base: string, path: string, headers: Record<string, string>, body: object, timeout: number): Promise<T> {
    const res = await http(`${base}${path}`, {
      method: "POST", headers: { "Content-Type": "application/json", ...headers }, body: JSON.stringify(body),
      signal: AbortSignal.timeout(timeout), redirect: "error",
    });
    if (!res.ok) throw new Error(`${path} ${res.status}`);
    const raw = await res.text();
    return (raw ? JSON.parse(raw) : null) as T;
  }
  const sql = <T>(fn: string, body: object) => post<T>(supabase, `/rest/v1/rpc/${fn}`, { apikey: key, Authorization: `Bearer ${key}` }, { p_session_id: sessionId, ...body }, 10_000);
  const ai = <T>(path: string, body: object, timeout: number) => post<T>(engine, path, { Authorization: `Bearer ${token}` }, body, timeout);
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
    const chat = incoming.chatId;
    const text = (incoming.body || incoming.content || "").trim().slice(0, 4000);
    if (!text || !incoming.id || incoming.fromMe || incoming.isGroupMsg || incoming.isMedia || incoming.isNotification ||
      incoming.type !== "chat" || !/^[0-9]{5,32}@(c\.us|lid|s\.whatsapp\.net)$/.test(chat)) return;
    const pending = (queue.get(chat) ?? Promise.resolve()).then(async () => {
      const conversation = await sql<string | null>("central_receive_text", { p_chat: chat, p_message_id: incoming.id, p_body: text });
      if (!conversation) return;
      const ctx = await backend.context(conversation);
      if (!canAnswer(ctx)) return;
      const reply = await backend.reply(text, ctx);
      if (!reply.configured || !reply.text.trim()) return;
      let id: string | null = null;
      try {
        if (canAnswer(await backend.context(conversation))) {
          const result = await client.sendText(chat, reply.text.slice(0, 4000));
          if (typeof result === "string" && result.trim()) id = result;
          else console.warn("openwa:text-send-not-confirmed");
        }
      } finally {
        // Never repeat sendText on an uncertain transport result. Only the provider ID counts as accepted.
        await backend.finish(conversation, id, reply);
      }
    }).catch(() => console.warn("openwa:text-workflow-failed"));
    queue.set(chat, pending);
    void pending.finally(() => { if (queue.get(chat) === pending) queue.delete(chat); });
  });
  if (!listener.active) throw new Error("Écoute WhatsApp indisponible");
  console.log("openwa:text-listener-ready");
  const calls = env["OPENWA_AI_CALLS_ENABLED"];
  if (calls === "true" || (!calls && env["RAILWAY_ENVIRONMENT"])) await attachVoiceAssistant(client, backend);
}

export function canAnswer(ctx: LiveContext | null): ctx is LiveContext {
  return ctx?.enabled === true && (ctx.daily_limit === null || ctx.tokens_used < ctx.daily_limit);
}
