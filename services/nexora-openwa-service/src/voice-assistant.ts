import { createRequire } from "node:module";
import { canAnswer, type LiveBackend } from "./live-assistant.ts";

type Snapshot = { id: string; generation: string; terminal: boolean };
type IncomingCall = Snapshot & {
  direction: "incoming" | "outgoing"; video: boolean; peer: string;
  accept(media: { microphone: ReadableStream<Uint8Array>; speaker: WritableStream<Uint8Array>; camera: null; onMediaFailure: "end" }): Promise<{ ok: boolean }>;
  end(): Promise<unknown>;
};
export type VoiceClient = {
  getCallCapabilities(): Promise<{ control: boolean; audio: boolean }>;
  onIncomingCall(cb: (call: IncomingCall) => void): unknown;
  onCallState(cb: (call: Snapshot) => void): unknown;
};
type Socket = {
  readyState: number; bufferedAmount: number;
  send(body: string): void; close(): void; terminate(): void;
  on(name: "open" | "close" | "error", fn: () => void): void;
  on(name: "message", fn: (data: Buffer) => void): void;
};
const WebSocketClient = createRequire(import.meta.url)("ws") as new (
  url: string, options: { headers: Record<string, string>; handshakeTimeout: number; maxPayload: number },
) => Socket;
const model = "gpt-realtime";

// OpenWA 5.15.1 embedded streams are mono PCM16LE at 16 kHz; OpenAI uses 24 kHz.
export function pcmResampler(from: number, to: number) {
  let phase = 0;
  let prev = 0;
  let low: number | undefined;
  return (bytes: Uint8Array) => {
    const data = Buffer.alloc(Math.ceil((bytes.length + 2) * to / from) + 2);
    let size = 0;
    for (const byte of bytes) {
      if (low === undefined) { low = byte; continue; }
      const sample = ((byte << 8 | low) << 16) >> 16;
      low = undefined;
      for (let at = from - phase; at <= to; at += from) {
        data.writeInt16LE(Math.round(prev + (sample - prev) * at / to), size);
        size += 2;
      }
      phase = (phase + to) % from;
      prev = sample;
    }
    return data.subarray(0, size);
  };
}

export async function attachVoiceAssistant(client: VoiceClient, backend: LiveBackend) {
  const capabilities = await client.getCallCapabilities();
  if (!capabilities.control || !capabilities.audio) {
    console.warn("openwa:voice-capability-unavailable");
    return;
  }
  let active: { call: IncomingCall; stop: () => void } | undefined;
  client.onCallState((state) => {
    if (state.terminal && active && state.id === active.call.id && state.generation === active.call.generation) active.stop();
  });
  client.onIncomingCall((call) => {
    if (active || call.direction !== "incoming" || call.video || call.terminal ||
      !/^[0-9]{5,32}@(c\.us|lid|s\.whatsapp\.net)$/.test(call.peer)) return;
    const lifecycle = new AbortController();
    active = { call, stop: () => lifecycle.abort() };
    void runVoice(call, backend, lifecycle.signal)
      .catch(() => console.warn("openwa:voice-workflow-failed"))
      .finally(() => { active = undefined; });
  });
  console.log("openwa:voice-listener-ready");
}

async function runVoice(call: IncomingCall, backend: LiveBackend, stopped: AbortSignal) {
  if (!canAnswer(await backend.context(undefined, call.peer)) || stopped.aborted) return;
  const secret = (await backend.callSecret()).clientSecret;
  if (!secret || stopped.aborted) return;
  let accepted = false;
  let closed = false;
  let ready = false;
  let busy = false;
  let playback: ReadableStreamDefaultController<Uint8Array>;
  let previous: string | null = null;
  let inputTokens = 0;
  let outputTokens = 0;
  const toAi = pcmResampler(16_000, 24_000);
  const toCall = pcmResampler(24_000, 16_000);
  const socket = new WebSocketClient(`wss://api.openai.com/v1/realtime?model=${model}`, {
    headers: { Authorization: `Bearer ${secret}` }, handshakeTimeout: 8_000, maxPayload: 512_000,
  });
  const microphone = new ReadableStream<Uint8Array>({
    start(controller) { playback = controller; controller.enqueue(new Uint8Array(2560)); },
  }, { highWaterMark: 480_000, size: (chunk) => chunk.byteLength });
  const send = (payload: object) => { if (!closed && socket.readyState === 1) socket.send(JSON.stringify(payload)); };
  const speaker = new WritableStream<Uint8Array>({
    write(pcm) {
      if (!ready || !accepted || socket.bufferedAmount > 192_000) return;
      const audio = toAi(pcm);
      if (audio.length) send({ type: "input_audio_buffer.append", audio: audio.toString("base64") });
    },
  });
  const finish = Promise.withResolvers<void>();
  const configured = Promise.withResolvers<void>();
  const stop = () => {
    if (closed) return;
    closed = true;
    configured.resolve();
    finish.resolve();
  };
  const setupTimeout = setTimeout(stop, 12_000);
  const duration = setTimeout(stop, 5 * 60_000);
  stopped.addEventListener("abort", stop, { once: true });
  socket.on("close", stop);
  socket.on("error", stop);
  socket.on("open", () => send({
    type: "session.update",
    session: {
      type: "realtime", output_modalities: ["audio"], tools: [], max_output_tokens: 1200,
      audio: {
        input: {
          format: { type: "audio/pcm", rate: 24000 },
          transcription: { model: "gpt-realtime-whisper" },
          turn_detection: { type: "server_vad", create_response: false, interrupt_response: false },
        },
        output: { format: { type: "audio/pcm", rate: 24000 }, voice: "cedar" },
      },
    },
  }));
  const say = (text: string) => send({
    type: "response.create",
    response: {
      conversation: "none", input: [], output_modalities: ["audio"],
      instructions: `Lis ce texte en français, sans rien ajouter ni modifier. Ne lis pas les URL.\n${text.replace(/https:\/\/\S+/g, "").slice(0, 1000)}`,
    },
  });
  socket.on("message", (chunk) => {
    if (closed) return;
    try {
      const event = JSON.parse(String(chunk));
      if (event.type === "session.updated") { ready = true; configured.resolve(); }
      if (event.type === "error") { console.warn("openwa:voice-realtime-error"); stop(); }
      if (accepted && event.type === "response.output_audio.delta" && typeof event.delta === "string" && (playback.desiredSize ?? 0) > 0) {
        const pcm = toCall(Buffer.from(event.delta, "base64"));
        if (pcm.length) playback.enqueue(pcm);
      }
      if (event.type === "response.done") {
        inputTokens += tokenCount(event.response?.usage?.input_tokens);
        outputTokens += tokenCount(event.response?.usage?.output_tokens);
        busy = false;
      }
      if (accepted && !busy && event.type === "conversation.item.input_audio_transcription.completed" &&
        typeof event.transcript === "string" && event.transcript.trim()) {
        busy = true;
        const transcript = event.transcript.slice(0, 900);
        void backend.context(undefined, call.peer).then(async (context) => {
          if (!canAnswer(context)) { stop(); return; }
          const answer = await backend.reply(transcript, { ...context, previous_reply: previous });
          inputTokens += answer.usage?.input_tokens ?? 0;
          outputTokens += answer.usage?.output_tokens ?? 0;
          if (!closed) {
            previous = answer.text || null;
            say(answer.configured && answer.text ? answer.text : "Je ne peux pas répondre à cette demande pour le moment.");
          }
        }).catch(() => { if (!closed) say("Je ne peux pas répondre à cette demande pour le moment."); });
      }
    } catch { stop(); }
  });
  try {
    await configured.promise;
    if (!ready || closed || stopped.aborted) return;
    clearTimeout(setupTimeout);
    const result = await call.accept({ microphone, speaker, camera: null, onMediaFailure: "end" });
    accepted = result.ok;
    if (!accepted) { console.warn("openwa:voice-accept-unavailable"); return; }
    busy = true;
    say("Bonjour, ici l’assistant vocal NEXORA. Que recherchez-vous ?");
    await finish.promise;
  } finally {
    stop();
    clearTimeout(setupTimeout);
    clearTimeout(duration);
    stopped.removeEventListener("abort", stop);
    try { playback!.close(); } catch { /* SDK already released the stream */ }
    socket.terminate();
    if (accepted && !stopped.aborted) await call.end().catch(() => undefined);
    if (inputTokens || outputTokens) await backend.finish(null, null, {
      configured: true, text: "", model, usage: { input_tokens: inputTokens, output_tokens: outputTokens },
    }).catch(() => console.warn("openwa:voice-usage-write-failed"));
  }
}

function tokenCount(value: unknown): number {
  return typeof value === "number" && Number.isSafeInteger(value) && value > 0 ? value : 0;
}
