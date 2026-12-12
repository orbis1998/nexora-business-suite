/** Version stored with each future model call. The browser never sees the API key. */

export const ASSISTANT_INSTRUCTION_VERSION = "nexora-assistant-2026-12-10";

export const AI_WAITING = "L'intégration IA est en attente de configuration.";

export function assistantReadiness(apiKey: string | undefined): { configured: boolean; message: string } {
  if (!apiKey?.trim()) return { configured: false, message: AI_WAITING };
  return { configured: true, message: "Clé présente. Cette vérification n'appelle pas OpenAI." };
}

export function withinDailyTokenLimit(used: number, limit: number | null): boolean {
  if (limit == null) return true;
  return used >= 0 && used < limit;
}
