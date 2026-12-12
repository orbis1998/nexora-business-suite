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

export function listenHost(env: { HOST?: string | undefined; RAILWAY_ENVIRONMENT?: string | undefined }): string {
  const host = env.HOST?.trim();
  if (host) return host;
  if (env.RAILWAY_ENVIRONMENT) return "0.0.0.0";
  return "127.0.0.1";
}
