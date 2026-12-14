import { assertOneSession } from "./session.ts";

/**
 * Fields for @open-wa/wa-automate 5.15.2 create() + Easy API (WAServer).
 * Calling needs licenseKey; streams attach at accept() (docs/guides/calls).
 * Easy API fields (host/port/apiKey/dashboard) enable Neo at /dashboard/ and /dashboard/calls.
 */
export type OpenWaCreateOptions = {
  sessionId: string;
  sessionDataPath: string;
  headless: true;
  qrLogSkip: false;
  deleteSessionDataOnLogout: false;
  skipSessionSave: false;
  licenseKey?: string;
  executablePath?: string;
  inDocker?: true;
  useChrome?: true;
  useChromium?: true;
  chromiumArgs?: string[];
  browser?: { source: "system"; kind: "chrome" | "chromium"; download: "never" };
  calling?: { preparationTimeoutMs: number };
  host?: string;
  port?: number;
  /** Same as API port on Railway — Neo is served under /dashboard/ on that port, not a sidecar. */
  dashboardPort?: number;
  apiKey?: string;
  dashboard?: boolean;
  ezqr?: boolean;
};

/** Extra flags appended after OpenWA defaults — required for headless WhatsApp calling. */
export const OPENWA_CALLING_BROWSER_ARGS = [
  "--no-sandbox",
  "--disable-dev-shm-usage",
  "--disable-gpu",
  "--autoplay-policy=no-user-gesture-required",
  // Bypass mic permission prompts. Do not add --use-fake-device-for-media-stream:
  // that replaces real WebRTC capture and can stop WhatsApp from offering linked-device calls.
  "--use-fake-ui-for-media-stream",
] as const;

export function buildOpenWaCreateOptions(input: {
  sessionId: string;
  sessionDataPath: string;
  licenseKey?: string;
  executablePath?: string;
  inDocker?: boolean;
  host?: string;
  port?: number;
  apiKey?: string;
  dashboard?: boolean;
}): OpenWaCreateOptions {
  const sessionId = assertOneSession([input.sessionId]);
  const sessionDataPath = input.sessionDataPath.trim();
  if (!sessionDataPath) throw new Error("Le dossier de session est requis");
  let options: OpenWaCreateOptions = {
    sessionId,
    sessionDataPath,
    headless: true,
    // OpenWA 5.15.1 drops the QR callback when this flag is true. The sink keeps the image out of the logs.
    qrLogSkip: false,
    deleteSessionDataOnLogout: false,
    skipSessionSave: false,
    // QR only via authenticated NEXORA /qr — not public Easy API ezqr.
    ezqr: false,
  };
  const licenseKey = input.licenseKey?.trim();
  if (licenseKey) options = { ...options, licenseKey };
  const executablePath = input.executablePath?.trim();
  if (executablePath) options = { ...options, executablePath };
  if (input.inDocker) {
    options = {
      ...options,
      inDocker: true,
      // Chrome (not Chromium): proprietary + full media stack for WhatsApp WebRTC calling.
      useChrome: true,
      chromiumArgs: [...OPENWA_CALLING_BROWSER_ARGS],
      browser: { source: "system", kind: "chrome", download: "never" },
      calling: { preparationTimeoutMs: 45_000 },
    };
  }
  if (!options.calling) options = { ...options, calling: { preparationTimeoutMs: 45_000 } };
  const host = input.host?.trim();
  if (host) options = { ...options, host };
  if (typeof input.port === "number" && Number.isFinite(input.port) && input.port > 0) {
    const port = Math.trunc(input.port);
    // Keep Neo on the public Railway port (not default sidecar 3000).
    options = { ...options, port, dashboardPort: port };
  }
  const apiKey = input.apiKey?.trim();
  if (apiKey && apiKey.length >= 8) options = { ...options, apiKey };
  if (input.dashboard === true) options = { ...options, dashboard: true };
  return options;
}
