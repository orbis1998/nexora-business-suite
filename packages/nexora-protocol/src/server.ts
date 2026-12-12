import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { bearerToken, tokenMatches } from "./auth.ts";
import { deploymentRevision, publicHealth } from "./health.ts";

export function writeJson(res: ServerResponse, status: number, body: unknown): void {
  res.writeHead(status, { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" });
  res.end(JSON.stringify(body));
}

export function requireService(req: IncomingMessage, expected: string | undefined): boolean {
  return tokenMatches(bearerToken(req.headers.authorization), expected);
}

export function startService(options: {
  name: "nexora-openwa" | "nexora-ai-engine" | "nexora-worker";
  port: number;
  host: string;
  routes?: (req: IncomingMessage, res: ServerResponse, url: URL) => boolean;
}): void {
  const server = createServer((req, res) => {
    const url = new URL(req.url ?? "/", "http://127.0.0.1");
    if (req.method === "GET" && url.pathname === "/health") {
      const body = publicHealth(options.name);
      const encoded = JSON.stringify(body);
      if (encoded.includes("qr") || encoded.toLowerCase().includes("license")) {
        writeJson(res, 500, { ok: false });
        return;
      }
      writeJson(res, 200, body);
      return;
    }
    if (options.routes?.(req, res, url)) return;
    writeJson(res, 404, { error: "Introuvable" });
  });
  server.listen(options.port, options.host, () => {
    const address = server.address();
    const port = address && typeof address !== "string" ? address.port : options.port;
    console.log(`${options.name} host=${options.host} port=${port} git=${deploymentRevision(process.env)}`);
  });
}
