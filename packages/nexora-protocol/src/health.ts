const PRIVATE_HEALTH_KEYS = new Set(["qr", "qrCode", "license", "licenseKey", "apiKey", "sessionData", "token"]);

export function publicHealth(service: "nexora-openwa" | "nexora-ai-engine" | "nexora-worker") {
  const body = {
    ok: true as const,
    service,
    openwa: service === "nexora-openwa" ? "5.15.1" : undefined,
  };
  assertPublicHealth(body);
  return body;
}

export function assertPublicHealth(body: object): void {
  for (const key of Object.keys(body)) {
    if (PRIVATE_HEALTH_KEYS.has(key)) {
      throw new Error("La santé publique ne peut pas exposer un secret ou un QR");
    }
  }
}

type ServiceEnv = Record<string, string | undefined>;

export function isRailway(env: ServiceEnv): boolean {
  return Boolean(env["RAILWAY_ENVIRONMENT_ID"] || env["RAILWAY_ENVIRONMENT_NAME"] ||
    env["RAILWAY_PROJECT_ID"] || env["RAILWAY_SERVICE_ID"] || env["RAILWAY_ENVIRONMENT"]);
}

export function deploymentRevision(env: ServiceEnv): string {
  const sha = env["RAILWAY_GIT_COMMIT_SHA"]?.trim();
  return sha && /^[0-9a-f]{7,40}$/i.test(sha) ? sha.slice(0, 8) : "unknown";
}

export function listenHost(env: ServiceEnv): string {
  const host = env["HOST"]?.trim();
  if (host) return host;
  if (isRailway(env)) return "0.0.0.0";
  return "127.0.0.1";
}
