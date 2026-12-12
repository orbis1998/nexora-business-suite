import { setTimeout as delay } from "node:timers/promises";

const railwayEngine = "http://nexora-ai-engine.railway.internal";
const current = `${railwayEngine}:8080`;
const legacy = `${railwayEngine}:8788`;

// Railway assigns PORT per service. OpenWA's own PORT is not the engine's port.
export function engineLink(configuredUrl: string | undefined, railway: boolean, http: typeof fetch) {
  const configured = configuredUrl?.trim().replace(/\/+$/, "");
  if (!railway || (configured && configured !== railwayEngine && configured !== current && configured !== legacy)) {
    // Never try other origins or ports for a custom deployment.
    return configured ? async () => configured : null;
  }

  let preferred = configured === legacy ? legacy : current;
  let lastReady: string | undefined;
  async function resolve(retrying = false): Promise<string> {
    let transient = false;
    for (const base of [preferred, preferred === current ? legacy : current]) {
      // Only try alternate ports with a credential-free, read-only request. Never
      // repeat a prompt, session creation or WhatsApp send on an uncertain result.
      try {
        const response = await http(`${base}/health`, {
          method: "GET", redirect: "error", signal: AbortSignal.timeout(2_500),
        });
        if (!response.ok) {
          if (response.status >= 500) transient = true;
          await response.body?.cancel();
          continue;
        }
        const health = await response.json() as { ok?: boolean; service?: string };
        if (health?.ok !== true || health.service !== "nexora-ai-engine") continue;
        preferred = base;
        if (lastReady !== base) console.info(`openwa:engine-connected port=${new URL(base).port}`);
        lastReady = base;
        return base;
      } catch {
        transient = true;
      }
    }
    // Give the engine a chance to finish booting before abandoning a live event.
    if (transient && !retrying) {
      await delay(750);
      return resolve(true);
    }
    lastReady = undefined;
    throw new Error("/whatsapp/status network:ENGINE_UNREACHABLE");
  }

  let checking: Promise<string> | undefined;
  return () => checking ??= resolve().finally(() => { checking = undefined; });
}
