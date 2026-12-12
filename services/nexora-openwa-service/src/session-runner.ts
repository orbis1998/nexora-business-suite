import { createRequire } from "node:module";
import { buildOpenWaCreateOptions } from "../../../packages/nexora-protocol/src/openwa-options.ts";
import { attachLiveAssistant } from "./live-assistant.ts";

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

export async function bootOpenWa(env: { [key: string]: string | undefined }): Promise<void> {
  const licenseKey = env["OPENWA_LICENSE_KEY"]?.trim();
  const sessionId = env["OPENWA_SESSION_ID"]?.trim();
  const sessionDataPath = env["OPENWA_SESSION_DATA_PATH"]?.trim() || "/data";
  if (!sessionId) return;
  state.configured = true;
  state.label = "Non connecté";
  const executablePath = env["CHROME_PATH"]?.trim();
  const inDocker = env["OPENWA_IN_DOCKER"] === "true";
  await report(env, sessionId, { status: "starting", qr: null, error: null, connected: false });
  const wa = await import("@open-wa/wa-automate");
  wa.setCliOutputSink({
    write(entry) {
      const message = redact(entry.message);
      if (message.length > 300) return;
      console.error(`openwa:${entry.level}:${message}`);
    },
    status(update) {
      console.error(`openwa:${update.phase}`);
      if (update.phase === "client.ready") markConnected();
      if (update.phase === "auth.qr") state.connected = false;
      if (update.phase === "error" && update.detail) state.error = redact(update.detail).slice(0, 300);
      const note = update.phase === "error" ? state.error : `Phase ${update.phase}`;
      void report(env, sessionId, {
        status: update.phase === "client.ready" ? "connected" : update.phase === "error" ? "error" : update.phase === "auth.qr" ? "qr" : "starting",
        qr: state.qr,
        error: note,
        connected: update.phase === "client.ready",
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
    const client = await started;
    markConnected();
    await Promise.all([
      report(env, sessionId, { status: "connected", qr: null, error: null, connected: true }),
      attachLiveAssistant(client, env, sessionId).catch(() => console.warn("openwa:assistant-listener-failed")),
    ]);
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
  const url = (env["SUPABASE_URL"] || env["VITE_SUPABASE_URL"])?.replace(/\/$/, "");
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
