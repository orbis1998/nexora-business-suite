// Counters for OpenWA events, logged once a minute. They answer one question: do events still
// reach this process after WhatsApp Web reloads? No message content, number or id is recorded.
const counts = { message: 0, any: 0, voiceNote: 0, incomingCall: 0, callState: 0 };
let lastBeat = Date.now();
let timer: ReturnType<typeof setInterval> | undefined;

export type DiagKind = keyof typeof counts;

export function countEvent(kind: DiagKind) {
  counts[kind] += 1;
}

type StateClient = {
  getConnectionState?: () => Promise<unknown>;
  onStateChanged?: (cb: (state: unknown) => void) => unknown;
};

function safeState(value: unknown): string {
  if (typeof value === "string" && /^[A-Za-z_]{1,40}$/.test(value)) return value;
  // OpenWA 5.15 may throw or return undefined: WAPI.getConnectionState is often missing.
  return "unavailable";
}

export function startHeartbeat(client: StateClient, every = 60_000) {
  if (timer) return;
  try {
    client.onStateChanged?.((state) => console.info(`openwa:state-changed ${safeState(state)}`));
  } catch { console.warn("openwa:state-listener-unavailable"); }
  timer = setInterval(() => {
    const seconds = Math.round((Date.now() - lastBeat) / 1000);
    lastBeat = Date.now();
    const line = `message=${counts.message} any=${counts.any} voice_note=${counts.voiceNote} ` +
      `incoming_call=${counts.incomingCall} call_state=${counts.callState} window=${seconds}s`;
    for (const key of Object.keys(counts) as DiagKind[]) counts[key] = 0;
    const read = client.getConnectionState?.();
    if (!read) { console.info(`openwa:heartbeat ${line} connection=unsupported`); return; }
    const timeout = new Promise<string>((resolve) => setTimeout(() => resolve("timeout"), 8_000).unref());
    void Promise.race([read.then(safeState), timeout])
      .catch(() => "error")
      .then((state) => console.info(`openwa:heartbeat ${line} connection=${state}`));
  }, every);
  timer.unref();
}

export function stopHeartbeat() {
  if (timer) clearInterval(timer);
  timer = undefined;
}
