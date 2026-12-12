import { assertOneSession } from "./session.ts";

/**
 * Fields read from CreateOptions in @open-wa/wa-automate 5.15.1 (runtime-client.ts).
 * The license value is supplied by the process environment and is not written here.
 */
export function buildOpenWaCreateOptions(input: {
  sessionId: string;
  sessionDataPath: string;
  licenseKey?: string;
}): {
  sessionId: string;
  sessionDataPath: string;
  headless: true;
  qrLogSkip: true;
  deleteSessionDataOnLogout: false;
  skipSessionSave: false;
  licenseKey?: string;
} {
  const sessionId = assertOneSession([input.sessionId]);
  const sessionDataPath = input.sessionDataPath.trim();
  if (!sessionDataPath) throw new Error("Le dossier de session est requis");
  const options = {
    sessionId,
    sessionDataPath,
    headless: true as const,
    qrLogSkip: true as const,
    deleteSessionDataOnLogout: false as const,
    skipSessionSave: false as const,
  };
  if (!input.licenseKey) return options;
  return { ...options, licenseKey: input.licenseKey };
}
