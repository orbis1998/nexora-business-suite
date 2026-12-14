import { assertOneSession } from "./session.ts";

/**
 * Fields read from CreateOptions in @open-wa/wa-automate 5.15.2 (runtime-client.ts).
 * The license value is supplied by the process environment and is not written here.
 * Calling needs licenseKey only; streams are attached at accept() time (docs/guides/calls).
 * 5.15.2 restores portable session checkpoints after WhatsApp identity API changes.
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
  useChromium?: true;
  chromiumArgs?: string[];
  browser?: { source: "system"; kind: "chromium"; download: "never" };
  calling?: { preparationTimeoutMs: number };
};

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
      useChromium: true,
      chromiumArgs: ["--no-sandbox", "--disable-dev-shm-usage", "--disable-gpu"],
      browser: { source: "system", kind: "chromium", download: "never" },
      calling: { preparationTimeoutMs: 45_000 },
    };
  }
  if (!options.calling) options = { ...options, calling: { preparationTimeoutMs: 45_000 } };
  return options;
}
