/** Webhooks are a hint. The database unique key is the receipt. */

export const MAX_DELIVERY_ATTEMPTS = 5;

export function retryDelayMs(attempt: number): number {
  if (!Number.isInteger(attempt) || attempt < 1) {
    throw new Error("Tentative invalide");
  }
  return Math.min(60_000, 1_000 * 2 ** (attempt - 1));
}

export function deliveryOutcome(attempt: number, failed: boolean): "done" | "retry" | "dead" {
  if (!failed) return "done";
  if (attempt >= MAX_DELIVERY_ATTEMPTS) return "dead";
  return "retry";
}

export function rememberMessage(seen: ReadonlySet<string>, messageId: string): { accept: boolean; seen: Set<string> } {
  const next = new Set(seen);
  const id = messageId.trim();
  if (!id || next.has(id)) return { accept: false, seen: next };
  next.add(id);
  return { accept: true, seen: next };
}
