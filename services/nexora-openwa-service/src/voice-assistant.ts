import { createRequire } from "node:module";
import { REALTIME_MODEL, realtimeCallSession } from "../../../packages/nexora-protocol/src/call.ts";
import { countEvent, setCallHealthProbe } from "./diagnostics.ts";
import { patchCallReadiness } from "./call-readiness.ts";
import {
  assistantPauseReason, canAnswer, normalizeDirectChat, peerKind, safeCode, safeStage, type LiveBackend,
} from "./live-assistant.ts";

type Snapshot = {
  id: string; generation: string; terminal: boolean; state?: string;
  endReason?: { code: string } | undefined; media?: { state: string } | undefined;
};
type IncomingCall = Snapshot & {
  direction: "incoming" | "outgoing"; video: boolean; peer: string | { _serialized?: string };
  accept(
    microphone: ReadableStream<Uint8Array> | Record<string, unknown>,
    speaker?: WritableStream<Uint8Array> | null,
    camera?: null,
  ): Promise<{ ok: boolean; reason?: { code: string } }>;
  end(): Promise<unknown>;
};
export type VoiceClient = {
  getCallCapabilities?: () => Promise<{ control: boolean; audio: boolean; video?: boolean }>;
  getLicenseFeatures?: () => Promise<{ status: string; features?: Record<string, boolean> }>;
  getActiveCall?: () => Promise<{ id?: string; state?: string; direction?: string } | null>;
  evaluate?: <Arg, Ret>(fn: (arg: Arg) => Ret | Promise<Ret>, arg: Arg) => Promise<Ret>;
  onIncomingCall(cb: (call: IncomingCall) => void): unknown | Promise<unknown>;
  onCallState(cb: (call: Snapshot) => void): unknown | Promise<unknown>;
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
const model = REALTIME_MODEL;
const connectRealtime = (secret: string): Socket => new WebSocketClient(`wss://api.openai.com/v1/realtime?model=${model}`, {
  headers: { Authorization: `Bearer ${secret}` }, handshakeTimeout: 8_000, maxPayload: 512_000,
});

function peerId(peer: IncomingCall["peer"]): string | undefined {
  return typeof peer === "string" ? peer : peer?._serialized;
}

// OpenWA 5.15.x embedded streams are mono PCM16LE at 16 kHz; OpenAI uses 24 kHz.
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

export async function attachVoiceAssistant(client: VoiceClient, backend: LiveBackend, connect = connectRealtime) {
  let active: { call: IncomingCall; stop: () => void } | undefined;
  // Docs await listener registration so the licensed call bridge is attached before READY traffic.
  await Promise.resolve(client.onCallState((state) => {
    countEvent("callState");
    const label = typeof state.state === "string" && /^[a-z_]{1,32}$/i.test(state.state) ? state.state : "unset";
    // Temporary diagnostics: state only — never peer ids.
    console.info(`openwa:voice-state-seen state=${label} terminal=${state.terminal === true} tracked=${Boolean(active)}`);
    if (!active) {
      if (state.state === "ringing" || state.state === "active" || state.state === "connecting") console.info(`openwa:voice-state-untracked ${state.state}`);
      return;
    }
    if (state.id !== active.call.id || state.generation !== active.call.generation) return;
    if (state.state === "active") console.info("openwa:voice-active");
    if (state.terminal || state.media?.state === "ended") {
      console.info(`openwa:voice-ended ${safeCode(state.endReason?.code)}`);
      active.stop();
    }
  }));
  await Promise.resolve(client.onIncomingCall((call) => {
    countEvent("incomingCall");
    // Temporary diagnostics: confirm the SDK emits the event even when we skip it.
    console.info(`openwa:voice-call-seen direction=${call.direction} video=${call.video === true} terminal=${call.terminal === true} peer=${peerKind(call.peer)}`);
    patchCallReadiness({ lastError: null, activeCall: true });
    if (call.direction !== "incoming" || call.terminal) return;
    console.info(`openwa:voice-incoming video=${call.video === true}`);
    const peer = normalizeDirectChat(peerId(call.peer) || call.peer);
    // Docs: incoming video offers can be answered with audio.
    if (active || !peer) {
      const reason = active ? "busy" : "unsupported-peer";
      console.info(`openwa:voice-skipped ${reason} peer=${peerKind(call.peer)}`);
      patchCallReadiness({ lastError: reason });
      return;
    }
    const lifecycle = new AbortController();
    active = { call, stop: () => lifecycle.abort() };
    void runVoice(call, peer, backend, lifecycle.signal, connect)
      .catch((error: unknown) => console.warn(`openwa:voice-workflow-failed ${safeStage(error)}`))
      .finally(() => { active = undefined; });
  }));
  console.log("openwa:voice-listener-ready");
  patchCallReadiness({ listenersReady: true, lastError: null });
  void client.getCallCapabilities?.().then((caps) => {
    console.info(`openwa:call-capabilities control=${caps.control === true} audio=${caps.audio === true}`);
    patchCallReadiness({ capsControl: caps.control === true, capsAudio: caps.audio === true });
  }).catch(() => {
    console.warn("openwa:call-capabilities-unavailable");
    patchCallReadiness({ capsControl: false, capsAudio: false, lastError: "call-capabilities-unavailable" });
  });
  void client.getLicenseFeatures?.().then((license) => {
    const known = ["valid", "missing", "invalid", "expired", "metadata_only"].includes(license.status);
    console.info(`openwa:license-status ${known ? license.status : "unknown"}`);
    const features = license.features ?? {};
    const featureKeys = Object.keys(features).filter((key) => /^[a-z0-9_]{1,32}$/i.test(key)).slice(0, 24).sort().join(",") || "none";
    const calls = features["audio"] === true || features["calls"] === true || features["calling"] === true;
    console.info(`openwa:license-calls ${calls} features=${featureKeys}`);
    patchCallReadiness({ licenseStatus: known ? license.status : "unknown", licenseCalls: calls });
  }).catch(() => {
    console.warn("openwa:license-status-unavailable");
    patchCallReadiness({ licenseStatus: "unavailable", licenseCalls: false });
  });
  void probeCallMedia(client).then((line) => {
    if (line) console.info(`openwa:call-media-probe ${line}`);
  });
  setCallHealthProbe(async () => {
    const caps = await client.getCallCapabilities?.().catch(() => null);
    const page = await probeCallMedia(client);
    const control = caps?.control === true;
    const audio = caps?.audio === true;
    patchCallReadiness({
      capsControl: control,
      capsAudio: audio,
      activeCall: Boolean(active),
    });
    return `caps=${control && audio ? "ok" : `control=${control}:audio=${audio}`} ${page ?? "page=unavailable"}`;
  });
  // Poll native active call — catches offers if listeners miss a reload race.
  const poll = setInterval(() => {
    void client.getActiveCall?.().then((call) => {
      if (!call) {
        patchCallReadiness({ activeCall: Boolean(active) });
        return;
      }
      const state = typeof call.state === "string" && /^[a-z_]{1,32}$/i.test(call.state) ? call.state : "unset";
      const direction = call.direction === "incoming" || call.direction === "outgoing" ? call.direction : "unknown";
      console.info(`openwa:voice-active-poll state=${state} direction=${direction} tracked=${Boolean(active)}`);
      patchCallReadiness({ activeCall: true });
      if (!active && call.direction === "incoming" && (state === "ringing" || state === "connecting")) {
        console.warn("openwa:voice-active-poll-untracked");
        patchCallReadiness({ lastError: "incoming-call-untracked" });
      }
    }).catch(() => undefined);
  }, 15_000);
  poll.unref?.();
}

/** Page-side calling bridge + WebRTC. Returns a compact log fragment (no PII). */
async function probeCallMedia(client: VoiceClient): Promise<string | null> {
  if (!client.evaluate) {
    console.warn("openwa:call-media-probe-unavailable");
    return null;
  }
  try {
    const probe = await client.evaluate((_unused: undefined) => {
      const rtc = typeof RTCPeerConnection === "function";
      const media = typeof navigator !== "undefined" && !!navigator.mediaDevices?.getUserMedia;
      const host = typeof (globalThis as { __openwaCallsHost?: unknown }).__openwaCallsHost === "function";
      const provider = (globalThis as { __OPENWA_CALLS__?: Record<string, unknown> }).__OPENWA_CALLS__;
      const methods = provider && typeof provider === "object"
        ? Object.keys(provider).filter((key) => typeof provider[key] === "function").slice(0, 12).sort().join(",")
        : "";
      return { rtc, media, host, provider: Boolean(provider), methods };
    }, undefined);
    patchCallReadiness({
      rtc: probe.rtc === true,
      getUserMedia: probe.media === true,
      pageHost: probe.host === true,
      pageProvider: probe.provider === true,
    });
    return `rtc=${probe.rtc === true} gUM=${probe.media === true} host=${probe.host === true} ` +
      `provider=${probe.provider === true} methods=${probe.methods || "none"}`;
  } catch {
    console.warn("openwa:call-media-probe-failed");
    patchCallReadiness({ lastError: "call-media-probe-failed" });
    return null;
  }
}

async function runVoice(
  call: IncomingCall, peer: string, backend: LiveBackend, stopped: AbortSignal, connect: typeof connectRealtime,
) {
  const context = await backend.context(undefined, peer);
  if (!canAnswer(context)) { console.info(`openwa:voice-paused ${assistantPauseReason(context)}`); return; }
  if (stopped.aborted) return;
  const secret = (await backend.callSecret())?.clientSecret;
  if (stopped.aborted) return;
  if (!secret) { console.warn("openwa:voice-secret-missing"); return; }
  let accepted = false;
  let closed = false;
  let ready = false;
  let busy = false;
  let playback: ReadableStreamDefaultController<Uint8Array>;
  let previous: string | null = null;
  let activeJourney: import("../../../packages/nexora-protocol/src/journey.ts").JourneySnapshot | null = null;
  let inputTokens = 0;
  let outputTokens = 0;
  const toAi = pcmResampler(16_000, 24_000);
  const toCall = pcmResampler(24_000, 16_000);
  const socket = connect(secret);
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
  const setupTimeout = setTimeout(stop, 45_000);
  const duration = setTimeout(stop, 5 * 60_000);
  stopped.addEventListener("abort", stop, { once: true });
  socket.on("close", stop);
  socket.on("error", stop);
  socket.on("open", () => send({
    type: "session.update",
    session: {
      ...realtimeCallSession,
      model,
      max_output_tokens: 1200,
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
      if (event.type === "session.updated") {
        ready = true;
        configured.resolve();
        console.info("openwa:voice-realtime-ready");
      }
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
        void backend.context(undefined, peer).then(async (context) => {
          if (!canAnswer(context)) { stop(); return; }
          const answer = await backend.reply(transcript, { ...context, previous_reply: previous }, { journey: activeJourney });
          if (answer.journey) activeJourney = { ...answer.journey, channel: "voice_call" };
          inputTokens += answer.usage?.input_tokens ?? 0;
          outputTokens += answer.usage?.output_tokens ?? 0;
          let sentLink = false;
          if ((answer.interactive_mode === "offers_carousel" || answer.interactive_mode === "form") && backend.sendVisualJourneyLink) {
            sentLink = await backend.sendVisualJourneyLink(peer, answer).catch(() => false);
          }
          if (!closed) {
            previous = answer.text || null;
            const spokenText = answer.configured && answer.text
              ? `${answer.text}${sentLink ? " Je viens de vous envoyer la sélection interactive sur votre conversation WhatsApp." : ""}`
              : "Je ne peux pas répondre à cette demande pour le moment.";
            say(spokenText);
          }
        }).catch(() => { if (!closed) say("Je ne peux pas répondre à cette demande pour le moment."); });
      }
    } catch { stop(); }
  });
  try {
    await configured.promise;
    if (!ready || closed || stopped.aborted) {
      if (!stopped.aborted) console.warn("openwa:voice-realtime-not-ready");
      return;
    }
    clearTimeout(setupTimeout);
    // Positional streams: microphone out, speaker in. Options object is also accepted by normalizeCallMedia.
    const result = await call.accept(microphone, speaker, null).catch(() => {
      console.warn("openwa:voice-accept-failed");
      patchCallReadiness({ lastError: "accept-failed", activeCall: false });
      return null;
    });
    if (!result) return;
    accepted = result.ok;
    if (!accepted) {
      const code = safeCode(result.reason?.code);
      console.warn(`openwa:voice-accept-unavailable ${code}`);
      patchCallReadiness({ lastError: `accept-${code}`, activeCall: false });
      return;
    }
    console.info("openwa:voice-answer-requested");
    patchCallReadiness({ lastError: null, activeCall: true });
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

