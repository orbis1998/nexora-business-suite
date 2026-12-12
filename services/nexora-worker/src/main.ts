import { listenHost, requireService, startService, writeJson } from "../../../packages/nexora-protocol/src/index.ts";

const token = process.env["NEXORA_INTERSERVICE_TOKEN"];
const port = Number(process.env["PORT"] ?? 8789);

startService({
  name: "nexora-worker",
  port,
  host: listenHost(process.env),
  routes(req, res, url) {
    if (req.method !== "POST" || url.pathname !== "/jobs") return false;
    if (!requireService(req, token)) {
      writeJson(res, 401, { error: "Authentification requise" });
      return true;
    }
    writeJson(res, 501, { error: "Redis et BullMQ ne sont pas démarrés." });
    return true;
  },
});
