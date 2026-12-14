import { resetSessionOnce } from "./session-reset.ts";
import { createRequire } from "node:module";
import { readdirSync, rmSync } from "node:fs";
import { join } from "node:path";
import { deploymentRevision, listenHost } from "../../../packages/nexora-protocol/src/health.ts";
import { tokenMatches } from "../../../packages/nexora-protocol/src/auth.ts";
import { buildOpenWaCreateOptions } from "../../../packages/nexora-protocol/src/openwa-options.ts";
import { attachLiveAssistant, type AssistantReport } from "./live-assistant.ts";
import { getCallReadiness } from "./call-readiness.ts";

const QRCode = createRequire(import.meta.url)("qrcode") as {
  toDataURL: (value: string, options: { margin: number; width: number }) => Promise<string>;
};
type LiveState = {
  configured: boolean;
  connected: boolean;
  label: "Connecté" | "Non connecté" | "En attente de configuration";
  error: string | null;
  qr: string | null;
};

const state: LiveState = {
  configured: false,
  connected: false,
  label: "En attente de configuration",
  error: null,
  qr: null,
};

export function openWaState(): LiveState {
  return { ...state, qr: null };
}

export function openWaQr(): string | null {
  return state.connected ? null : state.qr;
}

type LinkProbe = {
  getState?: () => string;
  getConnectionState?: () => Promise<string>;
  onStateChanged?: (cb: (waState: string) => void | Promise<void>) => unknown;
};

export function whatsAppSessionLinked(waState: string | undefined, connectionState: string | undefined) {
  if (waState === "READY") return true;
  const conn = connectionState?.trim();
  return Boolean(conn && /^(CONNECTED|OPEN|SYNCED)$/i.test(conn));
}

export async function syncWhatsAppLinkState(client: LinkProbe) {
  let waState: string | undefined;
  let connectionState: string | undefined;
  try {
    waState = client.getState?.();
  } catch { /* session not ready */ }
  try {
    connectionState = await client.getConnectionState?.();
  } catch { /* optional / unsupported WAPI */ }
  return whatsAppSessionLinked(waState, connectionState);
}

type QrEvent = { details?: { qr?: string } };

export async function bootOpenWa(env: { [key: string]: string | undefined }): Promise<void> {
  const licenseKey = env["OPENWA_LICENSE_KEY"]?.trim();
  const sessionId = env["OPENWA_SESSION_ID"]?.trim();
  const sessionDataPath = env["OPENWA_SESSION_DATA_PATH"]?.trim() || "/data";
  if (!sessionId) { console.warn("openwa:missing OPENWA_SESSION_ID"); return; }
  state.configured = true;
  state.connected = false;
  state.label = "Non connecté";
  state.qr = null;
  const executablePath = env["CHROME_PATH"]?.trim();
  const inDocker = env["OPENWA_IN_DOCKER"] === "true";
  const port = Number(env["PORT"] ?? 8787);
  const host = listenHost(env);
  const apiKey = (env["OPENWA_API_KEY"] || env["WA_API_KEY"] || env["NEXORA_INTERSERVICE_TOKEN"] || "").trim();
  try {
    const outcome = await resetSessionOnce(sessionDataPath, env["OPENWA_RESET_SESSION"]);
    if (outcome === "reset") console.warn("openwa:session-data-reset");
  } catch {
    console.warn("openwa:session-data-reset-failed");
  }
  await verifyCentralSessionId(env, sessionId);
  if (env["OPENWA_RESET_SESSION"]?.trim().toLowerCase() === "true") {
    wipeSessionFiles(sessionDataPath, sessionId);
    state.error = "Session locale effacée (OPENWA_RESET_SESSION). Attente d'un nouveau QR.";
  } else {
    state.error = "Démarrage OpenWA…";
  }
  await report(env, sessionId, {
    status: "starting",
    error: state.error,
    connected: false,
    preserveQr: false,
  });
  const wa = await import("@open-wa/wa-automate");
  const { resolveConfig } = await import("@open-wa/config");
  let initialLoad = true;
  let createSettled = false;
  const bootStarted = Date.now();
  const progress = setInterval(() => {
    if (createSettled || state.connected) return;
    const seconds = Math.round((Date.now() - bootStarted) / 1000);
    if (state.qr) {
      state.error = `QR prêt depuis ${seconds}s — scannez-le dans WhatsApp (Appareils liés).`;
      void report(env, sessionId, { status: "qr", qr: state.qr, error: state.error, connected: false });
      return;
    }
    state.error = `OpenWA démarre depuis ${seconds}s sans QR. Chrome / volume / licence en cours.`;
    void report(env, sessionId, { status: "starting", error: state.error, connected: false, preserveQr: true });
  }, 15_000);
  progress.unref?.();
  wa.setCliOutputSink({
    write(entry) {
      const message = redact(entry.message);
      if (message.length > 300) return;
      console.error(`openwa:${entry.level}:${message}`);
      const link = /link code[^:]*:\s*([A-Z0-9-]{4,32})/i.exec(message);
      if (link?.[1]) {
        state.error = `Code de liaison WhatsApp : ${link[1]} (Appareils liés → Lier avec un numéro de téléphone)`;
        void report(env, sessionId, { status: "qr", error: state.error, connected: false, preserveQr: true });
      }
    },
    status(update) {
      console.error(`openwa:${update.phase}`);
      if (update.phase === "client.ready") {
        if (initialLoad) return;
        void publishLinkState(env, sessionId, state);
        return;
      }
      if (update.phase === "auth.qr") state.connected = false;
      if (update.phase === "error" && update.detail) state.error = redact(update.detail).slice(0, 300);
      else state.error = `Phase ${update.phase}`;
      void report(env, sessionId, {
        status: update.phase === "error" ? "error" : update.phase === "auth.qr" ? "qr" : "starting",
        error: state.error,
        connected: false,
        preserveQr: true,
      });
    },
    async qr(payload) {
      if (payload.sessionId && payload.sessionId !== sessionId) {
        console.warn("openwa:qr-ignored session-mismatch");
        return;
      }
      await ingestQrPayload(env, sessionId, payload.qr);
    },
  });
  try {
    const createOptions = buildOpenWaCreateOptions({
      sessionId,
      sessionDataPath,
      ...(licenseKey ? { licenseKey } : {}),
      ...(executablePath ? { executablePath } : {}),
      ...(inDocker ? { inDocker: true } : {}),
      host,
      port,
      ...(apiKey.length >= 8 ? { apiKey } : {}),
      dashboard: true,
    });
    if (apiKey.length < 8) {
      console.warn("openwa:easy-api-key-weak set OPENWA_API_KEY (>=8) to protect /dashboard and /api");
    }
    const { config } = await resolveConfig({
      programmaticOverrides: createOptions,
      skipConfigFile: true,
      skipEnv: true,
    });
    const server = new wa.WAServer(config);
    mountNexoraRoutes(server.getApp(), env, apiKey);
    console.error(`openwa:easy-api-start host=${host} port=${port} dashboard=true dashboardPort=${port}`);
    await server.start();
    console.error("openwa:easy-api-ready paths=/dashboard/ /dashboard/calls /api-docs/");
    console.error(
      `openwa:neo-hint open https://<railway-domain>/dashboard/ then enter OPENWA_API_KEY (dark login screen is normal)`,
    );

    const browserPath = executablePath || "(openwa-default)";
    console.error(`openwa:create-begin docker=${inDocker} browser=${browserPath}`);
    const client = await wa.create(createOptions) as LinkProbe & Parameters<typeof attachLiveAssistant>[0] & {
      events?: { on: (name: string, cb: (event: QrEvent) => void) => void };
      getState?: () => string;
      getLicenseFeatures?: () => Promise<{ status: string; features?: Record<string, boolean> }>;
      getCallCapabilities?: () => Promise<{ control: boolean; audio: boolean }>;
      getActiveCall?: () => Promise<unknown>;
    };
    createSettled = true;
    clearInterval(progress);
    console.error("openwa:create-ready");
    initialLoad = false;
    server.setClient(client as never);
    server.setReadinessProvider(() => ({
      state: state.connected ? "READY" : "AUTHENTICATING",
      status: state.connected ? "ready" : "pending",
      ready: state.connected,
      exposureSafe: state.connected,
      pending: state.connected ? [] : ["whatsapp_link"],
      blockers: [],
    }));
    try {
      client.events?.on("launch.auth.qr.generated", (event) => {
        const raw = event?.details?.qr;
        if (typeof raw === "string" && raw.trim()) void ingestQrPayload(env, sessionId, raw);
      });
    } catch {
      console.warn("openwa:qr-event-listener-unavailable");
    }
    try {
      client.onStateChanged?.((waState) => {
        console.error(`openwa:wa-state ${typeof waState === "string" ? waState : "unknown"}`);
        if (waState === "READY") void publishLinkState(env, sessionId, state, true);
        else if (waState === "AUTHENTICATING" || waState === "STARTING") {
          state.connected = false;
          state.label = "Non connecté";
        }
      });
    } catch {
      console.warn("openwa:state-listener-unavailable");
    }
    const diagnostic = (result: AssistantReport) => {
      void reportAssistant(env, sessionId, result).catch(() => console.warn("openwa:assistant-report-failed"));
    };
    await attachLiveAssistant(client, env, sessionId, fetch, diagnostic).catch(() => {
      console.warn("openwa:assistant-listener-failed");
      diagnostic({ error: "Échec de l’écoute des événements OpenWA." });
    });
    await publishLinkState(env, sessionId, state, await syncWhatsAppLinkState(client));
  } catch (caught) {
    createSettled = true;
    clearInterval(progress);
    const message = redact(caught instanceof Error ? caught.message : "La session OpenWA n'a pas démarré").slice(0, 300);
    state.connected = false;
    state.label = "Non connecté";
    state.error = message;
    console.error(`openwa:create-failed ${message}`);
    await report(env, sessionId, {
      status: "error",
      error: message,
      connected: false,
      preserveQr: Boolean(state.qr),
      qr: state.qr ?? undefined,
    });
  }
}

type HonoLike = {
  get: (path: string, handler: (c: {
    req: { header: (name: string) => string | undefined };
    json: (body: unknown, status?: number) => unknown;
  }) => unknown) => unknown;
};

function mountNexoraRoutes(app: HonoLike, env: Record<string, string | undefined>, apiKey: string) {
  const interservice = env["NEXORA_INTERSERVICE_TOKEN"]?.trim();
  const authorize = (c: { req: { header: (name: string) => string | undefined } }) => {
    const presented = c.req.header("x-api-key")?.trim()
      || c.req.header("authorization")?.replace(/^Bearer\s+/i, "").trim();
    if (apiKey.length >= 8 && tokenMatches(presented, apiKey)) return true;
    if (interservice && tokenMatches(presented, interservice)) return true;
    return false;
  };
  const sessionHandler = (c: { req: { header: (name: string) => string | undefined }; json: (body: unknown, status?: number) => unknown }) => {
    if (!authorize(c)) return c.json({ error: "Authentification requise" }, 401);
    if (!state.configured) {
      return c.json({ engine: "openwa-5.15.2", connected: false, label: "En attente de configuration", error: null, qr: null });
    }
    return c.json({
      engine: "openwa-5.15.2",
      mode: "easy-api+sdk",
      connected: state.connected,
      label: state.label,
      error: state.error,
      qr: null,
      dashboard: "/dashboard/",
      callsDashboard: "/dashboard/calls",
      apiDocs: "/api-docs/",
    });
  };
  const qrHandler = (c: { req: { header: (name: string) => string | undefined }; json: (body: unknown, status?: number) => unknown }) => {
    if (!authorize(c)) return c.json({ error: "Authentification requise" }, 401);
    const qr = openWaQr();
    if (!qr) return c.json({ error: "QR non disponible" }, 404);
    return c.json({ qr });
  };
  const callsReadyHandler = (c: { req: { header: (name: string) => string | undefined }; json: (body: unknown, status?: number) => unknown }) => {
    if (!authorize(c)) return c.json({ error: "Authentification requise" }, 401);
    const calls = getCallReadiness();
    return c.json({
      ok: true,
      engine: "openwa-5.15.2",
      whatsapp: {
        configured: state.configured,
        connected: state.connected,
        label: state.label,
        error: state.error,
      },
      easyApi: {
        dashboard: "/dashboard/",
        calls: "/dashboard/calls",
        apiDocs: "/api-docs/",
      },
      calling: calls,
    });
  };
  app.get("/session", sessionHandler);
  app.get("/qr", qrHandler);
  app.get("/nexora/session", sessionHandler);
  app.get("/nexora/qr", qrHandler);
  app.get("/nexora/calls/ready", callsReadyHandler);
  app.get("/calls/ready", callsReadyHandler);
}

async function ingestQrPayload(env: Record<string, string | undefined>, sessionId: string, raw: string) {
  const image = await qrImage(raw);
  if (!image) {
    console.warn(`openwa:qr-decode-failed kind=${raw.startsWith("data:") ? "data-url" : "text"} len=${raw.length}`);
    state.error = "QR reçu d'OpenWA mais non convertible en image.";
    await report(env, sessionId, { status: "qr", error: state.error, connected: false, preserveQr: true });
    return;
  }
  state.qr = image;
  state.connected = false;
  state.label = "Non connecté";
  state.error = "QR prêt — scannez-le dans WhatsApp (Appareils liés).";
  console.error(`openwa:qr bytes=${image.length}`);
  await report(env, sessionId, { status: "qr", qr: image, error: state.error, connected: false });
}

async function publishLinkState(
  env: Record<string, string | undefined>,
  sessionId: string,
  live: LiveState,
  linked?: boolean,
) {
  if (linked) {
    markConnected();
    await report(env, sessionId, { status: "connected", error: null, connected: true, clearQr: true });
    return;
  }
  live.connected = false;
  live.label = "Non connecté";
  await report(env, sessionId, {
    status: live.qr ? "qr" : "starting",
    qr: live.qr ?? undefined,
    error: live.error,
    connected: false,
    preserveQr: !live.qr,
  });
}

function wipeSessionFiles(sessionDataPath: string, sessionId: string) {
  try {
    const names = readdirSync(sessionDataPath);
    for (const name of names) {
      if (!name.includes(sessionId) && !name.endsWith(".data.json") && name !== "Default" && !name.startsWith("session")) {
        continue;
      }
      rmSync(join(sessionDataPath, name), { recursive: true, force: true });
      console.error(`openwa:session-reset removed=${name}`);
    }
  } catch (error) {
    console.warn(`openwa:session-reset-failed ${error instanceof Error ? error.message : "unknown"}`);
  }
}

async function verifyCentralSessionId(env: Record<string, string | undefined>, sessionId: string) {
  const url = supabaseUrl(env);
  const key = supabaseKey(env);
  if (!url || !key) {
    console.warn("openwa:session-verify-skipped missing-supabase");
    return;
  }
  const response = await fetch(
    `${url}/rest/v1/whatsapp_accounts?scope=eq.central&select=id,session_id,phone`,
    { headers: restHeaders(key), signal: AbortSignal.timeout(8_000) },
  );
  if (!response.ok) { console.warn(`openwa:session-verify-failed HTTP ${response.status}`); return; }
  const rows = await response.json() as { id?: string; session_id?: string; phone?: string }[];
  const row = rows[0];
  if (!row?.session_id) { console.warn("openwa:session-verify-no-central-account"); return; }
  if (row.session_id !== sessionId) {
    console.error(`openwa:session-id-mismatch railway=${sessionId} admin=${row.session_id}`);
    state.error = "OPENWA_SESSION_ID Railway ≠ identifiant Admin. Alignez-les puis redéployez.";
  } else {
    console.error(`openwa:session-id-ok ${sessionId}`);
  }
}

function markConnected() {
  state.connected = true;
  state.qr = null;
  state.label = "Connecté";
  state.error = null;
}

async function reportAssistant(env: Record<string, string | undefined>, sessionId: string, result: AssistantReport) {
  const url = supabaseUrl(env);
  const key = supabaseKey(env);
  if (!url || !key) return;
  const filter = await centralSessionFilter(url, key, sessionId);
  const response = await fetch(`${url}/rest/v1/whatsapp_sessions?${filter}`, {
    method: "PATCH",
    headers: restHeaders(key),
    signal: AbortSignal.timeout(5_000),
    body: JSON.stringify({
      process_ref: `openwa=${deploymentRevision(env)} engine=${result.engine ?? "unavailable"}`,
      last_error: result.error,
    }),
  });
  if (!response.ok) console.warn(`openwa:assistant-report-failed HTTP ${response.status}`);
}

async function qrImage(value: string): Promise<string | null> {
  const raw = value.trim();
  if (!raw) return null;
  if (raw.startsWith("data:image/")) return raw;
  try {
    return await QRCode.toDataURL(raw, { margin: 1, width: 280 });
  } catch {
    return null;
  }
}

function supabaseUrl(env: Record<string, string | undefined>) {
  return (env["SUPABASE_URL"] || env["VITE_SUPABASE_URL"])?.trim().replace(/\/+$/, "");
}

function supabaseKey(env: Record<string, string | undefined>) {
  return env["SUPABASE_SERVICE_ROLE_KEY"]?.trim();
}

function restHeaders(key: string) {
  return {
    apikey: key,
    Authorization: `Bearer ${key}`,
    "Content-Type": "application/json",
    Prefer: "return=minimal",
  };
}

async function report(
  env: { [key: string]: string | undefined },
  sessionId: string,
  patch: {
    status: string;
    qr?: string | null;
    error: string | null;
    connected: boolean;
    preserveQr?: boolean;
    clearQr?: boolean;
  },
) {
  const url = supabaseUrl(env);
  const key = supabaseKey(env);
  if (!url || !key) {
    console.warn("openwa:session-report-skipped missing-supabase");
    return;
  }
  const headers = restHeaders(key);
  const when = patch.connected ? new Date().toISOString() : null;
  const body: Record<string, string | null> = {
    status: patch.status,
    process_ref: `openwa=${deploymentRevision(env)}`,
    last_error: patch.error,
    connected_at: when,
  };
  if (patch.connected || patch.clearQr) {
    body.qr_text = null;
    body.qr_expires_at = null;
  } else if (patch.qr) {
    body.qr_text = patch.qr;
    body.qr_expires_at = new Date(Date.now() + 300_000).toISOString();
  } else if (!patch.preserveQr) {
    body.qr_text = null;
    body.qr_expires_at = null;
  }
  const sessionFilter = await centralSessionFilter(url, key, sessionId);
  const sessionRes = await fetch(`${url}/rest/v1/whatsapp_sessions?${sessionFilter}`, {
    method: "PATCH",
    headers,
    signal: AbortSignal.timeout(8_000),
    body: JSON.stringify(body),
  }).catch(() => null);
  if (!sessionRes) console.error("openwa:session-update failed");
  else if (!sessionRes.ok) console.error(`openwa:session-update ${sessionRes.status}`);
  else console.error(`openwa:session-update ok status=${patch.status} qr=${Boolean(patch.qr)} preserve=${Boolean(patch.preserveQr)}`);

  const account = await fetch(
    `${url}/rest/v1/whatsapp_accounts?scope=eq.central&select=id`,
    { headers, signal: AbortSignal.timeout(5_000) },
  ).catch(() => null);
  let accountFilter = `session_id=eq.${encodeURIComponent(sessionId)}&scope=eq.central`;
  if (account?.ok) {
    const rows = await account.json() as { id?: string }[];
    if (rows[0]?.id) accountFilter = `id=eq.${encodeURIComponent(rows[0].id)}`;
  }
  await fetch(`${url}/rest/v1/whatsapp_accounts?${accountFilter}`, {
    method: "PATCH",
    headers,
    signal: AbortSignal.timeout(5_000),
    body: JSON.stringify({
      status: patch.connected ? "connected" : patch.status === "error" ? "error" : "disconnected",
      connected_at: when,
    }),
  }).then((response) => {
    if (!response.ok) console.error(`openwa:account-update ${response.status}`);
  }).catch(() => console.error("openwa:account-update failed"));
}

async function centralSessionFilter(url: string, key: string, sessionId: string) {
  const response = await fetch(
    `${url}/rest/v1/whatsapp_accounts?scope=eq.central&select=id,session_id`,
    { headers: restHeaders(key), signal: AbortSignal.timeout(8_000) },
  );
  if (response.ok) {
    const rows = await response.json() as { id?: string; session_id?: string }[];
    const central = rows[0];
    if (central?.id) {
      if (central.session_id && central.session_id !== sessionId) {
        console.error(`openwa:session-patch-via-account admin=${central.session_id} railway=${sessionId}`);
      }
      return `account_id=eq.${encodeURIComponent(central.id)}`;
    }
  }
  return `session_id=eq.${encodeURIComponent(sessionId)}`;
}

export function redact(text: string) {
  return text
    .replace(/OWA_[A-Z0-9-]+/g, "[licence]")
    .replace(/sk-[A-Za-z0-9_-]+/g, "[clé]");
}
