import { listenHost, pendingWhatsappProvider, requireService, startService, writeJson } from "../../../packages/nexora-protocol/src/index.ts";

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
      const provider = pendingWhatsappProvider(Boolean(process.env["OPENWA_LICENSE_KEY"]?.trim()));
      writeJson(res, 200, provider.health());
      return true;
    }
    if (req.method !== "GET" || url.pathname !== "/qr") return false;
    if (!requireService(req, token)) {
      writeJson(res, 401, { error: "Authentification requise" });
      return true;
    }
    writeJson(res, 404, { error: "QR non disponible" });
    return true;
  },
});
