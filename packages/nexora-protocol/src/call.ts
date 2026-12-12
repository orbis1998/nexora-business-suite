export const REALTIME_CLIENT_SECRETS_URL = "https://api.openai.com/v1/realtime/client_secrets";

export const realtimeCallSession = {
  type: "realtime",
  audio: {
    input: {
      format: { type: "audio/pcm", rate: 24000 },
      transcription: { model: "gpt-realtime-whisper" },
      noise_reduction: { type: "near_field" },
      turn_detection: {
        type: "server_vad",
        threshold: 0.5,
        prefix_padding_ms: 300,
        silence_duration_ms: 500,
        idle_timeout_ms: null,
      },
    },
    output: {
      format: { type: "audio/pcm", rate: 24000 },
      voice: "cedar",
    },
  },
  output_modalities: ["audio"],
  tools: [],
  max_output_tokens: 4096,
  reasoning: { effort: "medium" },
} as const;

export type CallSecret =
  | { configured: false; error: string }
  | { configured: true; error: string }
  | { configured: true; clientSecret: string; expiresAt: number | null };

export function redactSecrets(text: string) {
  return text.replace(/sk-[A-Za-z0-9_-]+/g, "[clé]");
}

export async function mintRealtimeClientSecret(input: {
  apiKey: string | undefined;
  fetchImpl?: typeof fetch;
  model?: string;
}): Promise<CallSecret> {
  const apiKey = input.apiKey?.trim();
  if (!apiKey) return { configured: false, error: "L'intégration d'appel est en attente de configuration." };
  const fetchImpl = input.fetchImpl ?? fetch;
  let response: Response;
  try {
    response = await fetchImpl(REALTIME_CLIENT_SECRETS_URL, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${apiKey}`,
      },
      // The server-to-server bridge negotiates audio after opening its socket.
      body: JSON.stringify({ session: input.model ? { type: "realtime", model: input.model } : realtimeCallSession }),
      signal: AbortSignal.timeout(30_000),
    });
  } catch (caught) {
    const message = caught instanceof Error ? caught.message : "Appel impossible";
    return { configured: true, error: redactSecrets(message) };
  }
  const raw = await response.text();
  const payload = parseJson(raw);
  if (!response.ok) {
    const detail = payload ? redactSecrets(JSON.stringify(payload["error"] ?? payload)) : "Le secret d'appel n'a pas pu être créé.";
    return { configured: true, error: detail };
  }
  const value = secretValue(payload);
  const expires = payload?.["expires_at"];
  if (!value) return { configured: true, error: "Réponse OpenAI inattendue." };
  return { configured: true, clientSecret: value, expiresAt: typeof expires === "number" ? expires : null };
}

function parseJson(raw: string): Record<string, unknown> | null {
  try {
    const parsed = JSON.parse(raw) as unknown;
    return parsed && typeof parsed === "object" ? parsed as Record<string, unknown> : null;
  } catch {
    return null;
  }
}

function secretValue(payload: Record<string, unknown> | null) {
  const direct = payload?.["value"];
  if (typeof direct === "string" && direct) return direct;
  const nested = payload?.["client_secret"];
  if (!nested || typeof nested !== "object") return "";
  const value = (nested as Record<string, unknown>)["value"];
  return typeof value === "string" ? value : "";
}
