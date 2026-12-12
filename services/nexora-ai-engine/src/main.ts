import { type IncomingMessage, type ServerResponse } from "node:http";
import { AI_WAITING, assistantReadiness, listenHost, requireService, startService, writeJson } from "../../../packages/nexora-protocol/src/index.ts";
import { deploymentRevision, isRailway } from "../../../packages/nexora-protocol/src/health.ts";
import { mintRealtimeClientSecret } from "../../../packages/nexora-protocol/src/call.ts";
import { answerEstablishmentSearch, conversationApiKey, fetchApprovedBusinesses, type ApprovedEstablishment } from "../../../packages/nexora-protocol/src/conversation.ts";
import { replyWithAssistant } from "./provider.ts";
import { groundedLiveReply } from "./live-reply.ts";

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
      }
      else {
        const { supabaseUrl, anonKey } = supabaseRead();
        console.info("engine:whatsapp-status authenticated");
        writeJson(res, 200, {
          revision: deploymentRevision(process.env),
          text: assistantReadiness(conversationApiKey(process.env)).configured,
          voice: Boolean(process.env["OPENAI_API_KEY"]?.trim()),
          catalog: Boolean(supabaseUrl?.trim() && anonKey?.trim()),
        });
      }
      return true;
    }
    if (req.method === "POST" && url.pathname === "/whatsapp/reply") {
      if (!requireService(req, token)) writeJson(res, 401, { error: "Authentification requise" });
      else void liveReply(req, res);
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
    apiKey: process.env["OPENAI_API_KEY"], ...(whatsapp ? { model: "gpt-realtime" } : {}),
  });
  if (whatsapp) console.info(`engine:whatsapp-call ${"clientSecret" in secret ? "ready" : secret.configured ? "provider-failed" : "key-missing"}`);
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
    const reply = await groundedLiveReply({
      apiKey,
      message,
      previous: typeof body["previous"] === "string" ? body["previous"] : "",
      instructions: typeof body["instructions"] === "string" ? body["instructions"] : "",
      catalog,
      async loadDetails(rpc, id) {
        stage = "offers";
        if (!env.supabaseUrl || !env.anonKey) throw new Error("Registre indisponible");
        const response = await fetch(`${env.supabaseUrl.replace(/\/$/, "")}/rest/v1/rpc/${rpc}`, {
          method: "POST",
          headers: { apikey: env.anonKey, Authorization: `Bearer ${env.anonKey}`, "Content-Type": "application/json" },
          body: JSON.stringify({ p_business_id: id }),
          signal: AbortSignal.timeout(10_000),
        });
        if (!response.ok) throw new Error("Offres indisponibles");
        return await response.json() as Record<string, unknown>[];
      },
    });
    console.info(`engine:whatsapp-text ${reply.error ? "provider-failed" : "ready"}`);
    if (reply.error) console.warn(`engine:whatsapp-text provider-error model=${reply.model} ${reply.error.replace(/\s+/g, " ").slice(0, 300)}`);
    writeJson(res, reply.error ? 502 : 200, { configured: reply.configured, text: reply.text, model: reply.model, usage: reply.usage });
  } catch {
    console.warn(`engine:whatsapp-text ${stage}-failed`);
    writeJson(res, 502, { error: "Réponse NEXORA indisponible" });
  }
}

async function loadCatalog(query: string, category = ""): Promise<ApprovedEstablishment[]> {
  const env = supabaseRead();
  const keyword = await fetchApprovedBusinesses({ ...env, query, category });
  if (keyword.length > 0 || query.trim() === "") return keyword;
  return fetchApprovedBusinesses({ ...env, query: "", category });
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
      if (size > 16_000) {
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
