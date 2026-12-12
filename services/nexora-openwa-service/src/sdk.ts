import { create, type CreateOptions } from "@open-wa/wa-automate";
import { buildOpenWaCreateOptions } from "../../../packages/nexora-protocol/src/openwa-options.ts";

/** One process, one session. Call this only from the dedicated runner, never at import. */
export function toOpenWaOptions(input: Parameters<typeof buildOpenWaCreateOptions>[0]): CreateOptions {
  return buildOpenWaCreateOptions(input);
}

export function startDedicatedSession(input: Parameters<typeof buildOpenWaCreateOptions>[0]) {
  return create(toOpenWaOptions(input));
}
