import { bootOpenWa } from "./session-runner.ts";

/**
 * Easy API (WAServer) owns PORT: /dashboard/, /dashboard/calls, /api-docs/, /health.
 * NEXORA authenticated routes: /session, /qr, /calls/ready (X-API-Key or Bearer).
 * Same OPENWA_SESSION_ID + /data volume — no second WhatsApp session.
 */
void bootOpenWa(process.env).catch((caught: unknown) => {
  const message = caught instanceof Error ? caught.message : "Démarrage impossible";
  console.error(message.replace(/OWA_[A-Z0-9-]+/g, "[licence]").replace(/sk-[A-Za-z0-9_-]+/g, "[clé]"));
  process.exitCode = 1;
});
