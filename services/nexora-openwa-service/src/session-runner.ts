import { resetSessionOnce } from "./session-reset.ts";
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

type QrEvent = { details?: { qr?: string } };

export async function bootOpenWa(env: { [key: string]: string | undefined }): Promise<void> {
  const licenseKey = env["OPENWA_LICENSE_KEY"]?.trim();
  const sessionId = env["OPENWA_SESSION_ID"]?.trim();
  const sessionDataPath = env["OPENWA_SESSION_DATA_PATH"]?.trim() || "/data";
  if (!sessionId) { console.warn("openwa:missing OPENWA_SESSION_ID"); return; }
  state.configured = true;
  state.label = "Non connecté";
  const executablePath = env["CHROME_PATH"]?.trim();
  const inDocker = env["OPENWA_IN_DOCKER"] === "true";
  try {
    const outcome = await resetSessionOnce(sessionDataPath, env["OPENWA_RESET_SESSION"]);
    if (outcome === "reset") console.warn("openwa:session-data-reset");
  } catch {
    console.warn("openwa:session-data-reset-failed");
  }
  await verifyCentralSessionId(env, sessionId);
  await report(env, sessionId, { status: "starting", error: null, connected: false });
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
        void publishLinkState(env, sessionId, state);
        return;
      }
      if (update.phase === "auth.qr") state.connected = false;
      if (update.phase === "error" && update.detail) state.error = redact(update.detail).slice(0, 300);
      const note = update.phase === "error" ? state.error : `Phase ${update.phase}`;
      void report(env, sessionId, {
        status: update.phase === "error" ? "error" : update.phase === "auth.qr" ? "qr" : "starting",
        error: note,
        connected: false,
        preserveQr: true,
      });
    },
    async qr(payload) {
      if (payload.sessionId && payload.sessionId !== sessionId) return;
      await ingestQrPayload(env, sessionId, payload.qr);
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
    const client = await started as LinkProbe & Parameters<typeof attachLiveAssistant>[0] & {
      events?: { on: (name: string, cb: (event: QrEvent) => void) => void };
    };
    initialLoad = false;
    try {
      client.events?.on("launch.auth.qr.generated", (event) => {
        const raw = event?.details?.qr;
        if (typeof raw === "string" && raw.trim()) void ingestQrPayload(env, sessionId, raw);
      });
      client.events?.on("launch.auth.linkCode.generated", (event) => {
        const code = (event as { details?: { linkCode?: string } })?.details?.linkCode;
        if (typeof code === "string" && code.trim()) {
          state.error = `Code de liaison WhatsApp : ${code.trim()} (sur le téléphone : Appareils liés → Lier avec un code)`;
          void report(env, sessionId, { status: "qr", error: state.error, connected: false, preserveQr: true });
        }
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
    const message = redact(caught instanceof Error ? caught.message : "La session OpenWA n'a pas démarré").slice(0, 300);
    state.connected = false;
    state.label = "Non connecté";
    state.error = message;
    await report(env, sessionId, { status: "error", error: message, connected: false });
  }
}

async function ingestQrPayload(env: Record<string, string | undefined>, sessionId: string, raw: string) {
  const image = await qrImage(raw);
  if (!image) { console.warn("openwa:qr-decode-failed"); return; }
  state.qr = image;
  state.connected = false;
  state.label = "Non connecté";
  state.error = null;
  console.error("openwa:qr");
  await report(env, sessionId, { status: "qr", qr: image, error: null, connected: false });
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

async function verifyCentralSessionId(env: Record<string, string | undefined>, sessionId: string) {
  const url = supabaseUrl(env);
  const key = supabaseKey(env);
  if (!url || !key) {
    console.warn("openwa:session-verify-skipped missing-supabase");
    return;
  }
  const response = await fetch(
    `${url}/rest/v1/whatsapp_accounts?scope=eq.central&select=session_id,phone`,
    { headers: restHeaders(key), signal: AbortSignal.timeout(8_000) },
  );
  if (!response.ok) { console.warn(`openwa:session-verify-failed HTTP ${response.status}`); return; }
  const rows = await response.json() as { session_id?: string; phone?: string }[];
  const row = rows[0];
  if (!row?.session_id) { console.warn("openwa:session-verify-no-central-account"); return; }
  if (row.session_id !== sessionId) {
    console.error(`openwa:session-id-mismatch railway=${sessionId} admin=${row.session_id}`);
    state.error = "OPENWA_SESSION_ID ne correspond pas à l'identifiant affiché dans Admin → WhatsApp central.";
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
  if (!url || !key) return;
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
  } else if (patch.preserveQr) {
    // Keep existing qr_text in Supabase.
  } else {
    body.qr_text = null;
    body.qr_expires_at = null;
  }
  const sessionFilter = await centralSessionFilter(url, key, sessionId);
  await fetch(`${url}/rest/v1/whatsapp_sessions?${sessionFilter}`, {
    method: "PATCH",
    headers,
    signal: AbortSignal.timeout(8_000),
    body: JSON.stringify(body),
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
