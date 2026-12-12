import { assertOneSession } from "./session.ts";

/**
 * Fields read from CreateOptions in @open-wa/wa-automate 5.15.1 (runtime-client.ts).
 * The license value is supplied by the process environment and is not written here.
 */
export type OpenWaCreateOptions = {
  sessionId: string;
  sessionDataPath: string;
  headless: true;
  qrLogSkip: true;
  deleteSessionDataOnLogout: false;
  skipSessionSave: false;
  licenseKey?: string;
  executablePath?: string;
  inDocker?: true;
  useChromium?: true;
  chromiumArgs?: string[];
  browser?: { source: "system"; kind: "chromium"; download: "never" };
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
    qrLogSkip: true,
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
    };
  }
  return options;
}
