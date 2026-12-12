import { type IncomingMessage, type ServerResponse } from "node:http";
import { AI_WAITING, assistantReadiness, listenHost, requireService, startService, writeJson } from "../../../packages/nexora-protocol/src/index.ts";
import { mintRealtimeClientSecret } from "../../../packages/nexora-protocol/src/call.ts";
import { answerEstablishmentSearch, conversationApiKey, fetchApprovedBusinesses, type ApprovedEstablishment } from "../../../packages/nexora-protocol/src/conversation.ts";
import { replyWithAssistant } from "./provider.ts";

const token = process.env["NEXORA_INTERSERVICE_TOKEN"];
const port = Number(process.env["PORT"] ?? 8788);

startService({
  name: "nexora-ai-engine",
  port,
  host: listenHost(process.env),
  routes(req, res, url) {
    if (req.method === "POST" && url.pathname === "/calls/session") {
      if (!requireService(req, token)) {
        writeJson(res, 401, { error: "Authentification requise" });
        return true;
      }
      void openCall(res);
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

async function openCall(res: ServerResponse) {
  const secret = await mintRealtimeClientSecret({ apiKey: process.env["OPENAI_API_KEY"] });
  writeJson(res, secret.configured && "clientSecret" in secret ? 200 : secret.configured ? 502 : 200, secret);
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
    supabaseUrl: process.env["VITE_SUPABASE_URL"] || process.env["SUPABASE_URL"],
    anonKey: process.env["VITE_SUPABASE_ANON_KEY"] || process.env["SUPABASE_ANON_KEY"],
  };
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
