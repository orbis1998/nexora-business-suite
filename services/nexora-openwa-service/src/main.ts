import { listenHost, pendingWhatsappProvider, requireService, startService, writeJson } from "../../../packages/nexora-protocol/src/index.ts";
import { bootOpenWa, openWaQr, openWaState } from "./session-runner.ts";

const token = process.env["NEXORA_INTERSERVICE_TOKEN"];
const port = Number(process.env["PORT"] ?? 8787);

startService({
  name: "nexora-openwa",
  port,
  host: listenHost(process.env),
  routes(req, res, url) {
    if (req.method === "GET" && url.pathname === "/session") {
      if (!requireService(req, token)) {
        writeJson(res, 401, { error: "Authentification requise" });
        return true;
      }
      const live = openWaState();
      if (!live.configured) {
        writeJson(res, 200, pendingWhatsappProvider(false).health());
        return true;
      }
      writeJson(res, 200, {
        engine: "openwa-5.15.1",
        connected: live.connected,
        label: live.label,
        error: live.error,
        qr: null,
      });
      return true;
    }
    if (req.method !== "GET" || url.pathname !== "/qr") return false;
    if (!requireService(req, token)) {
      writeJson(res, 401, { error: "Authentification requise" });
      return true;
    }
    const qr = openWaQr();
    if (!qr) {
      writeJson(res, 404, { error: "QR non disponible" });
      return true;
    }
    writeJson(res, 200, { qr });
    return true;
  },
});

void bootOpenWa(process.env).catch((caught: unknown) => {
  const message = caught instanceof Error ? caught.message : "Démarrage impossible";
  console.error(message.replace(/OWA_[A-Z0-9-]+/g, "[licence]").replace(/sk-[A-Za-z0-9_-]+/g, "[clé]"));
});
