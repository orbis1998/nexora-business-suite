import { createRequire } from "node:module";
import { deploymentRevision } from "../../../packages/nexora-protocol/src/health.ts";
import { buildOpenWaCreateOptions } from "../../../packages/nexora-protocol/src/openwa-options.ts";
import { attachLiveAssistant, type AssistantReport } from "./live-assistant.ts";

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
  } catch { /* optional */ }
  return whatsAppSessionLinked(waState, connectionState);
}

export async function bootOpenWa(env: { [key: string]: string | undefined }): Promise<void> {
  const licenseKey = env["OPENWA_LICENSE_KEY"]?.trim();
  const sessionId = env["OPENWA_SESSION_ID"]?.trim();
  const sessionDataPath = env["OPENWA_SESSION_DATA_PATH"]?.trim() || "/data";
  if (!sessionId) { console.warn("openwa:missing OPENWA_SESSION_ID"); return; }
  state.configured = true;
  state.label = "Non connecté";
  const executablePath = env["CHROME_PATH"]?.trim();
  const inDocker = env["OPENWA_IN_DOCKER"] === "true";
  await report(env, sessionId, { status: "starting", qr: null, error: null, connected: false });
  const wa = await import("@open-wa/wa-automate");
  let initialLoad = true;
  wa.setCliOutputSink({
    write(entry) {
      const message = redact(entry.message);
      if (message.length > 300) return;
      console.error(`openwa:${entry.level}:${message}`);
    },
    status(update) {
      console.error(`openwa:${update.phase}`);
      // create() resolves just after this phase. Publish "connected" once, so a
      // duplicate phase update cannot erase the assistant diagnostic below.
      if (update.phase === "client.ready") {
        if (initialLoad) return;
        markConnected();
        void report(env, sessionId, { status: "connected", qr: null, error: null, connected: true });
        return;
      }
      if (update.phase === "auth.qr") state.connected = false;
      if (update.phase === "error" && update.detail) state.error = redact(update.detail).slice(0, 300);
      const note = update.phase === "error" ? state.error : `Phase ${update.phase}`;
      void report(env, sessionId, {
        status: update.phase === "error" ? "error" : update.phase === "auth.qr" ? "qr" : "starting",
        qr: state.qr,
        error: note,
        connected: false,
      });
    },
    async qr(payload) {
      if (payload.sessionId && payload.sessionId !== sessionId) return;
      const image = await qrImage(payload.qr);
      if (!image) return;
      state.qr = image;
      state.connected = false;
      state.label = "Non connecté";
      console.error("openwa:qr");
      await report(env, sessionId, { status: "qr", qr: image, error: null, connected: false });
    },
  });
  try {
    const started = wa.create(buildOpenWaCreateOptions({
      sessionId,
      sessionDataPath,
      ...(licenseKey ? { licenseKey } : {}),
      ...(executablePath ? { executablePath } : {}),
      ...(inDocker ? { inDocker: true } : {}),
    }));
    const client = await started as LinkProbe & Parameters<typeof attachLiveAssistant>[0];
    initialLoad = false;
    try {
      client.onStateChanged?.((waState) => {
        console.error(`openwa:wa-state ${typeof waState === "string" ? waState : "unknown"}`);
        if (waState === "READY") {
          markConnected();
          void report(env, sessionId, { status: "connected", qr: null, error: null, connected: true });
        } else if (waState === "AUTHENTICATING" || waState === "STARTING") {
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
    if (await syncWhatsAppLinkState(client)) {
      markConnected();
      await report(env, sessionId, { status: "connected", qr: null, error: null, connected: true });
    } else {
      state.connected = false;
      state.label = "Non connecté";
      await report(env, sessionId, {
        status: state.qr ? "qr" : "starting",
        qr: state.qr,
        error: state.error,
        connected: false,
      });
    }
  } catch (caught) {
    const message = redact(caught instanceof Error ? caught.message : "La session OpenWA n'a pas démarré").slice(0, 300);
    state.connected = false;
    state.label = "Non connecté";
    state.error = message;
    await report(env, sessionId, { status: "error", qr: null, error: message, connected: false });
  }
}

function markConnected() {
  state.connected = true;
  state.qr = null;
  state.label = "Connecté";
  state.error = null;
}

async function reportAssistant(env: Record<string, string | undefined>, sessionId: string, result: AssistantReport) {
  const url = (env["SUPABASE_URL"] || env["VITE_SUPABASE_URL"])?.trim().replace(/\/+$/, "");
  const key = env["SUPABASE_SERVICE_ROLE_KEY"]?.trim();
  if (!url || !key) return;
  const response = await fetch(`${url}/rest/v1/whatsapp_sessions?session_id=eq.${encodeURIComponent(sessionId)}&status=eq.connected`, {
    method: "PATCH",
    headers: { apikey: key, Authorization: `Bearer ${key}`, "Content-Type": "application/json", Prefer: "return=minimal" },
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

async function report(
  env: { [key: string]: string | undefined },
  sessionId: string,
  patch: { status: string; qr: string | null; error: string | null; connected: boolean },
) {
  const url = (env["SUPABASE_URL"] || env["VITE_SUPABASE_URL"])?.trim().replace(/\/+$/, "");
  const key = env["SUPABASE_SERVICE_ROLE_KEY"]?.trim();
  if (!url || !key) return;
  const headers = {
    apikey: key,
    Authorization: `Bearer ${key}`,
    "Content-Type": "application/json",
    Prefer: "return=minimal",
  };
  const when = patch.connected ? new Date().toISOString() : null;
  const expires = patch.qr ? new Date(Date.now() + 90_000).toISOString() : null;
  await fetch(`${url}/rest/v1/whatsapp_sessions?session_id=eq.${encodeURIComponent(sessionId)}`, {
    method: "PATCH",
    headers,
    signal: AbortSignal.timeout(5_000),
    body: JSON.stringify({
      status: patch.status,
      process_ref: `openwa=${deploymentRevision(env)}`,
      qr_text: patch.qr,
      qr_expires_at: expires,
      last_error: patch.error,
      connected_at: when,
    }),
  }).then((response) => {
    if (!response.ok) console.error(`openwa:session-update ${response.status}`);
  }).catch(() => console.error("openwa:session-update failed"));
  await fetch(`${url}/rest/v1/whatsapp_accounts?session_id=eq.${encodeURIComponent(sessionId)}&scope=eq.central`, {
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

export function redact(text: string) {
  return text
    .replace(/OWA_[A-Z0-9-]+/g, "[licence]")
    .replace(/sk-[A-Za-z0-9_-]+/g, "[clé]");
}
