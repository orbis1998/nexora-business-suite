import { mkdir, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";

const MARKER = ".nexora-reset-token";

/**
 * Empties the OpenWA session folder once per token, so a session stuck without a QR starts fresh.
 * Set OPENWA_RESET_SESSION to a new value (for example a date) to trigger it; the same value
 * never wipes twice, so the variable can stay set across restarts.
 */
export async function resetSessionOnce(dir: string, token: string | undefined): Promise<"skipped" | "reset"> {
  const wanted = token?.trim();
  if (!wanted) return "skipped";
  await mkdir(dir, { recursive: true });
  const done = await readFile(join(dir, MARKER), "utf8").catch(() => "");
  if (done.trim() === wanted) return "skipped";
  for (const name of await readdir(dir)) await rm(join(dir, name), { recursive: true, force: true });
  await writeFile(join(dir, MARKER), wanted);
  return "reset";
}
