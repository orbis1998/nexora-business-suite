import { assertOneSession } from "./session.ts";

/**
 * Fields read from CreateOptions in @open-wa/wa-automate 5.15.2 (runtime-client.ts).
 * The license value is supplied by the process environment and is not written here.
 * Calling needs licenseKey only; streams are attached at accept() time (docs/guides/calls).
 * 5.15.2 restores portable session checkpoints after WhatsApp identity API changes.
 *
 * Docker uses Google Chrome (not Debian Chromium): OpenWA docs say Chrome carries the
 * media codecs calling needs; Chromium often strips them. Extra chromiumArgs only append
 * to OpenWA defaults — they cannot undo --disable-3d-apis, but fake-ui/autoplay unlock
 * getUserMedia so WhatsApp Web can surface linked-device call offers.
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
  return options;
}
