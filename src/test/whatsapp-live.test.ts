import { EventEmitter } from "node:events";
import { describe, expect, it, vi } from "vitest";
import { engineLink } from "../../services/nexora-openwa-service/src/engine-link";
import { attachLiveAssistant } from "../../services/nexora-openwa-service/src/live-assistant";
import { attachVoiceAssistant, pcmResampler, type VoiceClient } from "../../services/nexora-openwa-service/src/voice-assistant";
import { groundedLiveReply } from "../../services/nexora-ai-engine/src/live-reply";

describe("central WhatsApp live integration", () => {
  it("only sends on an eligible direct message; deduplicates and records acceptance after sending", async () => {
    const calls: string[] = [];
    const settings = { enabled: true, instructions: "", previous_reply: null, daily_limit: null, tokens_used: 0 };
    const reply = { configured: true, text: "Bonjour", model: "test", usage: { input_tokens: 2, output_tokens: 3 } };
    let receive: Parameters<Parameters<typeof attachLiveAssistant>[0]["onMessage"]>[0] = () => undefined;
    let seen = false;
    const http = vi.fn(async (url: string | URL | Request, init?: RequestInit) => {
      const path = new URL(String(url)).pathname;
      calls.push(path);
      if (path.endsWith("central_receive_text")) {
        expect(JSON.parse(String(init?.body))).toMatchObject({ p_chat: "123456789@lid", p_message_id: "in" });
        const duplicate = seen;
        seen = true;
        return Response.json(duplicate ? null : "conversation");
      }
      if (path.endsWith("central_assistant_context")) return Response.json(settings);
      if (path.endsWith("claim_whatsapp_outbound")) return Response.json([]);
      if (path.endsWith("finish_whatsapp_outbound")) return Response.json(null);
      if (path.endsWith("/whatsapp/reply")) return Response.json(reply);
      if (path.endsWith("/whatsapp/status")) return Response.json({ text: true, voice: true, catalog: true });
      if (path.endsWith("/whatsapp/call-secret")) return Response.json({});
      expect(JSON.parse(String(init?.body))).toMatchObject({ p_message_id: "transport-id", p_input: 2 });
      return Response.json(null);
    });
    const send = vi.fn(async () => { calls.push("sent"); return "transport-id"; });
    await attachLiveAssistant({
      onMessage(cb) { receive = cb; return { active: true }; }, sendText: send,
      onCallState() {}, onIncomingCall() {},
    }, {
      SUPABASE_URL: "https://db.example.test", SUPABASE_SERVICE_ROLE_KEY: "test",
      NEXORA_AI_ENGINE_URL: "http://engine.example.test", NEXORA_INTERSERVICE_TOKEN: "test",
    }, "nx1234567890abcdef", http);
    const message = { id: "in", from: "123456789@lid", fromMe: false, isGroupMsg: false, body: "Bonjour" };
    receive({ ...message, isGroupMsg: true });
    receive({ ...message, fromMe: true });
    receive({ ...message, chatId: "999999999@c.us" });
    await vi.waitFor(() => expect(calls).toContain("/rest/v1/rpc/central_finish_text"));
    receive(message);
    await vi.waitFor(() => expect(calls.filter((path) => path.endsWith("central_receive_text"))).toHaveLength(2));
    expect(send).toHaveBeenCalledExactlyOnceWith(message.from, reply.text);
    expect(calls.indexOf("sent")).toBeLessThan(calls.indexOf("/rest/v1/rpc/central_finish_text"));
  });

  it("uses Railway's current environment variables and sends text and call requests to the identified engine on 8080", async () => {
    type Message = Parameters<Parameters<typeof attachLiveAssistant>[0]["onMessage"]>[0];
    let receive: Message = () => undefined;
    let receiveAny: Message = () => undefined;
    let incomingCall: Parameters<VoiceClient["onIncomingCall"]>[0] = () => undefined;
    const central = "http://nexora-ai-engine.railway.internal";
    const send = vi.fn(async () => "outbound");
    const report = vi.fn();
    const http = vi.fn(async (url: string | URL | Request, init?: RequestInit) => {
      const path = new URL(String(url)).pathname;
      if (path.endsWith("/central_assistant_context")) return Response.json({ enabled: true, daily_limit: null, tokens_used: 0 });
      if (path.endsWith("/central_receive_text")) return Response.json("conversation");
      if (path.endsWith("/central_finish_text")) return Response.json(null);
      if (path.endsWith("/claim_whatsapp_outbound")) return Response.json([]);
      if (path.endsWith("/finish_whatsapp_outbound")) return Response.json(null);
      if (String(url) === `${central}:8788/health`) throw new TypeError("ECONNREFUSED");
      if (path === "/health") return Response.json({ ok: true, service: "nexora-ai-engine" });
      if (path === "/whatsapp/status") return Response.json({ text: true, voice: true, catalog: true, revision: "1234abcd" });
      if (path === "/whatsapp/reply") return Response.json({ configured: true, text: "Bonjour" });
      if (path === "/whatsapp/call-secret") return Response.json({}); // No actual WebSocket.
      throw new Error("Unexpected request");
    });
    await attachLiveAssistant({
      onMessage(cb) { receive = cb; return { active: true }; },
      onAnyMessage(cb) { receiveAny = cb; return { active: true }; },
      onIncomingCall(cb) { incomingCall = cb; }, onCallState() {}, sendText: send,
    }, {
      RAILWAY_ENVIRONMENT_NAME: "production", NEXORA_AI_ENGINE_URL: `${central}:8788`,
      SUPABASE_URL: "https://db.example.test", SUPABASE_SERVICE_ROLE_KEY: "storage",
      NEXORA_INTERSERVICE_TOKEN: "test",
    }, "nx1234567890abcdef", http, report);
    await vi.waitFor(() => expect(report).toHaveBeenCalledWith({ engine: "1234abcd", error: null }));
    const message = { id: "inbound", from: "123456789@lid", fromMe: false, type: "chat", body: "Bonjour" };
    receiveAny({ ...message, id: "out", fromMe: true });
    receiveAny({ ...message, id: "true_out", self: "out" });
    receiveAny({ ...message, id: "group", chatId: "123456789@g.us" });
    receiveAny({ from: message.from, body: message.body, id: "unknown-direction" });
    receiveAny({ ...message, id: { _serialized: "inbound" }, from: { _serialized: message.from } });
    receive(message);
    incomingCall({
      id: "call", generation: "one", direction: "incoming", peer: message.from,
      terminal: false, video: false, accept: vi.fn(), end: vi.fn(),
    });
    await vi.waitFor(() => expect(send).toHaveBeenCalledExactlyOnceWith(message.from, "Bonjour"));
    const urls = http.mock.calls.map(([url]) => String(url));
    expect(urls.filter((url) => url.endsWith("central_receive_text"))).toHaveLength(1);
    const whatsapp = urls.filter((url) => url.includes("/whatsapp/"));
    expect(whatsapp.filter((url) => url.endsWith("/whatsapp/status"))).toEqual([`${central}:8080/whatsapp/status`]);
    expect(whatsapp.filter((url) => url.endsWith("/whatsapp/reply"))).toEqual([`${central}:8080/whatsapp/reply`]);
    // Startup readiness probe + incoming call both hit call-secret.
    expect(whatsapp.filter((url) => url.endsWith("/whatsapp/call-secret")).length).toBeGreaterThanOrEqual(1);
    expect(whatsapp.every((url) => url.startsWith(`${central}:8080/whatsapp/`))).toBe(true);
    for (const [url, init] of http.mock.calls) {
      if (String(url).endsWith("/health")) {
        expect(init?.headers).toBeUndefined();
        expect(init?.body).toBeUndefined();
      }
    }
  });

  it("does not send data to an unrelated health endpoint and follows a port change without a restart", async () => {
    let port = "8788";
    const http = vi.fn(async (url: string | URL | Request) => {
      const valid = new URL(String(url)).port === port;
      return Response.json({ ok: true, service: valid ? "nexora-ai-engine" : "nexora-openwa" });
    });
    const resolve = engineLink(undefined, true, http)!;
    await expect(resolve()).resolves.toBe("http://nexora-ai-engine.railway.internal:8788");
    port = "8080";
    await expect(resolve()).resolves.toBe("http://nexora-ai-engine.railway.internal:8080");
    port = "";
    await expect(resolve()).rejects.toThrow("ENGINE_UNREACHABLE");
    expect(http).toHaveBeenCalledTimes(6);
    await expect(engineLink("http://custom.internal:9000/", true, http)!()).resolves.toBe("http://custom.internal:9000");
    expect(http).toHaveBeenCalledTimes(6);
  });

  it("shares a cold-start retry between simultaneous requests, using only anonymous GETs", async () => {
    let checks = 0;
    const http = vi.fn(async (_url: string | URL | Request, init?: RequestInit) => {
      expect(init?.method).toBe("GET");
      expect(init?.headers).toBeUndefined();
      if (++checks < 3) throw new TypeError("ECONNREFUSED");
      return Response.json({ ok: true, service: "nexora-ai-engine" });
    });
    const resolve = engineLink(undefined, true, http)!;
    const current = "http://nexora-ai-engine.railway.internal:8080";
    await expect(Promise.all([resolve(), resolve()])).resolves.toEqual([current, current]);
    expect(checks).toBe(3);
  });

  it("reports a bad interservice token without retrying or exposing its value", async () => {
    const report = vi.fn();
    const http = vi.fn(async (url: string | URL | Request) => {
      if (String(url).endsWith("central_assistant_context")) return Response.json(null);
      if (String(url).endsWith("/health")) return Response.json({ ok: true, service: "nexora-ai-engine" });
      return Response.json({ error: "private-value" }, { status: 401 });
    });
    await attachLiveAssistant({
      onMessage: () => ({ active: true }), onCallState() {}, onIncomingCall() {}, sendText: vi.fn(),
    }, {
      RAILWAY_ENVIRONMENT_ID: "example", NEXORA_INTERSERVICE_TOKEN: "private-value",
      SUPABASE_URL: "https://db.example.test", SUPABASE_SERVICE_ROLE_KEY: "storage",
    }, "nx1234567890abcdef", http, report);
    await vi.waitFor(() => expect(report).toHaveBeenCalledWith({ error: expect.stringContaining("NEXORA_INTERSERVICE_TOKEN") }));
    expect(JSON.stringify(report.mock.calls)).not.toContain("private-value");
    expect(http.mock.calls.filter(([url]) => String(url).endsWith("/whatsapp/status"))).toHaveLength(1);
  });

  it("listens for calls without capability preflight and checks the caller before opening Realtime", async () => {
    let receive: Parameters<VoiceClient["onIncomingCall"]>[0] = () => undefined;
    const context = vi.fn(async () => null);
    const callSecret = vi.fn(async () => ({}));
    const accept = vi.fn(async () => ({ ok: false }));
    await attachVoiceAssistant({
      onIncomingCall(cb) { receive = cb; }, onCallState() {},
      getLicenseFeatures: async () => ({ status: "metadata_only" }),
    }, { context, callSecret, reply: vi.fn(), finish: vi.fn() });
    receive({
      id: "call", generation: "one", terminal: false, direction: "incoming", video: false,
      peer: "123456789@lid", accept, end: vi.fn(),
    });
    await vi.waitFor(() => expect(context).toHaveBeenCalledWith(undefined, "123456789@lid"));
    expect(callSecret).not.toHaveBeenCalled();
    expect(accept).not.toHaveBeenCalled();
  });

  it("requests the call with media streams, plays Realtime audio and releases them on hangup", async () => {
    let receive: Parameters<VoiceClient["onIncomingCall"]>[0] = () => undefined;
    let state: Parameters<VoiceClient["onCallState"]>[0] = () => undefined;
    const socket = Object.assign(new EventEmitter(), {
      readyState: 1, bufferedAmount: 0, send: vi.fn(), close: vi.fn(), terminate: vi.fn(),
    });
    const context = vi.fn(async () => ({ enabled: true, instructions: "", previous_reply: null, daily_limit: null, tokens_used: 0 }));
    type Media = Parameters<Parameters<typeof receive>[0]["accept"]>[0];
    const accept = vi.fn(async (_media: Media) => ({ ok: true }));
    const end = vi.fn();
    const call = {
      id: "call", generation: "one", terminal: false, direction: "incoming", video: false,
      peer: "123456789@lid", accept, end,
    } as const;
    const connect = vi.fn(() => socket);
    await attachVoiceAssistant({
      onIncomingCall(cb) { receive = cb; }, onCallState(cb) { state = cb; },
    }, { context, callSecret: async () => ({ clientSecret: "temporary" }), reply: vi.fn(), finish: vi.fn() }, connect);

    receive(call);
    try {
      await vi.waitFor(() => expect(connect).toHaveBeenCalledWith("temporary"));
      expect(accept).not.toHaveBeenCalled();
      socket.emit("open");
      socket.emit("message", Buffer.from(JSON.stringify({ type: "session.updated" })));
      await vi.waitFor(() => expect(accept).toHaveBeenCalledOnce());
      const [microphone, speaker] = accept.mock.calls[0] as [ReadableStream<Uint8Array>, WritableStream<Uint8Array>];
      await expect.poll(() => socket.send.mock.calls.some(([body]) => JSON.parse(body).type === "response.create")).toBe(true);

      const reader = microphone.getReader();
      await reader.read(); // Initial silence while the greeting starts.
      socket.emit("message", Buffer.from(JSON.stringify({
        type: "response.output_audio.delta", delta: Buffer.alloc(480, 1).toString("base64"),
      })));
      expect((await reader.read()).value).toHaveLength(320);
      reader.releaseLock();

      const writer = speaker.getWriter();
      await writer.write(new Uint8Array(320));
      expect(JSON.parse(socket.send.mock.calls.at(-1)![0]).type).toBe("input_audio_buffer.append");
      writer.releaseLock();
    } finally {
      state({ id: call.id, generation: call.generation, terminal: true });
    }
    await vi.waitFor(() => expect(socket.terminate).toHaveBeenCalledOnce());
    expect(end).not.toHaveBeenCalled();
  });

  it("keeps the establishment across booking follow-ups and opens the Web App form (no chat channel action)", async () => {
    const loadDetails = vi.fn(async (rpc: string) => {
      if (rpc === "get_public_restaurant_tables") return [{ id: "table-1", name: "T1", capacity: 4 }];
      if (rpc === "get_public_menu") return [];
      if (rpc === "get_public_business_guidance") {
        return [{ tagline: "Cuisine locale", hours_text: "11h-22h", assistant_instructions: "Prioriser les tables de 4.", house_rules: "" }];
      }
      return [];
    });
    const fetchImpl = vi.fn(async (_url: string | URL | Request, init?: RequestInit) => {
      const payload = JSON.parse(String(init?.body)) as { instructions?: string };
      if (payload.instructions?.includes("Classe une demande")) {
        return Response.json({ output_text: JSON.stringify({ intent: "action", ids: [] }) });
      }
      return Response.json({ output_text: "Quelle date ?" });
    });
    const answer = await groundedLiveReply({
      apiKey: "sk-test",
      message: "4",
      previous: "Pour combien de personnes souhaitez-vous réserver chez Restaurant Test ?",
      instructions: "Ton court",
      allowActions: true,
      fetchImpl,
      loadDetails,
      snippet: [
        { role: "client", body: "Je veux réserver une table au Restaurant Test demain à 19h, je m'appelle Amina" },
        { role: "assistant", body: "Pour combien de personnes souhaitez-vous réserver chez Restaurant Test ?" },
      ],
      catalog: [{ id: "approved", name: "Restaurant Test", category: "restaurant", tagline: "", city: "", commune: "", country: "" }],
    });
    // Web App only: no duplicate chat booking action — the engine opens the form instead.
    expect(answer.action).toBeFalsy();
    expect(answer.interactiveMode).toBe("form");
    expect(answer.formBusinessId).toBe("approved");
    expect(answer.formCategory).toBe("restaurant");
    expect(loadDetails).toHaveBeenCalledWith("get_public_business_guidance", "approved");
  });

  it("ignores invented data from the model and loads offers only for the selected approved ID", async () => {
    const loadDetails = vi.fn(async () => [{ name: "Plat réel", price_cents: 500 }]);
    const fetchImpl = vi.fn(async (_url: string | URL | Request, init?: RequestInit) => {
      const payload = JSON.parse(String(init?.body)) as { instructions?: string };
      if (payload.instructions?.includes("Classe une demande")) {
        return Response.json({ output_text: JSON.stringify({ intent: "details", ids: ["approved", "invented"] }) });
      }
      return Response.json({ output_text: "Le Restaurant Test propose le Plat réel à 5,00 $." });
    });
    const answer = await groundedLiveReply({
      apiKey: "sk-test",
      message: "Prix du Restaurant Test ?",
      previous: "",
      instructions: "Répondre brièvement, sans redemander le quartier.",
      fetchImpl,
      loadDetails,
      catalog: [{ id: "approved", name: "Restaurant Test", category: "restaurant", tagline: "", city: "", commune: "", country: "" }],
    });
    expect(loadDetails).toHaveBeenCalledWith("get_public_menu", "approved");
    expect(loadDetails).toHaveBeenCalledWith("get_public_business_guidance", "approved");
    expect(fetchImpl).toHaveBeenCalledTimes(2);
    expect(answer.text).toMatch(/Plat réel|Restaurant Test/);
    expect(answer.text).not.toContain("9000");
  });

  it("answers a voice note with a PTT when the engine returns audio", async () => {
    const calls: string[] = [];
    const settings = { enabled: true, instructions: "", previous_reply: null, daily_limit: null, tokens_used: 0 };
    const audio = "data:audio/ogg; codecs=opus;base64,AAAA";
    let receive: Parameters<Parameters<typeof attachLiveAssistant>[0]["onMessage"]>[0] = () => undefined;
    const http = vi.fn(async (url: string | URL | Request, init?: RequestInit) => {
      const path = new URL(String(url)).pathname;
      calls.push(path);
      if (path.endsWith("central_receive_text")) {
        expect(JSON.parse(String(init?.body))).toMatchObject({ p_body: "Bonjour restaurant" });
        return Response.json("conversation");
      }
      if (path.endsWith("central_assistant_context")) return Response.json(settings);
      if (path.endsWith("/whatsapp/voice-note")) {
        return Response.json({
          configured: true, transcript: "Bonjour restaurant", text: "Voici une adresse",
          model: "test", usage: { input_tokens: 2, output_tokens: 3 }, audio: "data:audio/ogg;codecs=opus;base64,AAAA",
        });
      }
      if (path.endsWith("/whatsapp/status")) return Response.json({ text: true, voice: true, catalog: true });
      if (path.endsWith("central_finish_text")) return Response.json(null);
      throw new Error(`Unexpected ${path}`);
    });
    const sendPtt = vi.fn(async () => "ptt-id");
    const sendText = vi.fn(async () => "text-id");
    await attachLiveAssistant({
      onMessage(cb) { receive = cb; return { active: true }; },
      onCallState() {}, onIncomingCall() {},
      sendText, sendPtt, decryptMedia: async () => audio,
    }, {
      SUPABASE_URL: "https://db.example.test", SUPABASE_SERVICE_ROLE_KEY: "test",
      NEXORA_AI_ENGINE_URL: "http://engine.example.test", NEXORA_INTERSERVICE_TOKEN: "test",
    }, "nx1234567890abcdef", http);
    receive({
      id: "voice-1", from: "123456789@lid", fromMe: false, type: "ptt", isMedia: true, body: undefined,
    });
    await vi.waitFor(() => expect(sendPtt).toHaveBeenCalledExactlyOnceWith("123456789@lid", "data:audio/ogg;codecs=opus;base64,AAAA"));
    expect(sendText).not.toHaveBeenCalled();
    expect(calls).toContain("/whatsapp/voice-note");
    expect(calls).toContain("/rest/v1/rpc/central_finish_text");
  });

  it("accepts inbound PTT on onAnyMessage when fromMe is unset", async () => {
    const settings = { enabled: true, instructions: "", previous_reply: null, daily_limit: null, tokens_used: 0 };
    let receiveAny: Parameters<NonNullable<Parameters<typeof attachLiveAssistant>[0]["onAnyMessage"]>>[0] = () => undefined;
    const http = vi.fn(async (url: string | URL | Request, init?: RequestInit) => {
      const path = new URL(String(url)).pathname;
      if (path.endsWith("central_assistant_context")) return Response.json(settings);
      if (path.endsWith("central_receive_text")) {
        expect(JSON.parse(String(init?.body))).toMatchObject({ p_body: "Salut" });
        return Response.json("conversation");
      }
      if (path.endsWith("/whatsapp/voice-note")) {
        return Response.json({
          configured: true, transcript: "Salut", text: "Réponse", model: "test",
          usage: { input_tokens: 1, output_tokens: 1 }, audio: null,
        });
      }
      if (path.endsWith("/whatsapp/status")) return Response.json({ text: true, voice: true, catalog: true });
      if (path.endsWith("central_finish_text")) return Response.json(null);
      throw new Error(`Unexpected ${path}`);
    });
    const sendText = vi.fn(async () => "text-id");
    await attachLiveAssistant({
      onMessage(cb) { return { active: true }; },
      onAnyMessage(cb) { receiveAny = cb; return { active: true }; },
      onCallState() {}, onIncomingCall() {},
      sendText, decryptMedia: async () => "data:audio/ogg;base64,AAAA",
    }, {
      SUPABASE_URL: "https://db.example.test", SUPABASE_SERVICE_ROLE_KEY: "test",
      NEXORA_AI_ENGINE_URL: "http://engine.example.test", NEXORA_INTERSERVICE_TOKEN: "test",
    }, "nx1234567890abcdef", http);
    receiveAny({
      id: "voice-any", from: "123456789@lid", type: "ptt", isMedia: true, mimetype: "audio/ogg; codecs=opus",
    });
    await vi.waitFor(() => expect(sendText).toHaveBeenCalledWith("123456789@lid", "Réponse"));
  });

  it("treats OpenWA audio+ogg voice notes as PTT even when type is audio", async () => {
    const settings = { enabled: true, instructions: "", previous_reply: null, daily_limit: null, tokens_used: 0 };
    let receive: Parameters<Parameters<typeof attachLiveAssistant>[0]["onMessage"]>[0] = () => undefined;
    const http = vi.fn(async (url: string | URL | Request) => {
      const path = new URL(String(url)).pathname;
      if (path.endsWith("central_receive_text")) return Response.json("conversation");
      if (path.endsWith("central_assistant_context")) return Response.json(settings);
      if (path.endsWith("/whatsapp/voice-note")) {
        return Response.json({
          configured: true, transcript: "Salut", text: "Réponse", model: "test",
          usage: { input_tokens: 1, output_tokens: 1 }, audio: "data:audio/ogg;codecs=opus;base64,AAAA",
        });
      }
      if (path.endsWith("/whatsapp/status")) return Response.json({ text: true, voice: true, catalog: true });
      if (path.endsWith("central_finish_text")) return Response.json(null);
      throw new Error(`Unexpected ${path}`);
    });
    const sendPtt = vi.fn(async () => "ptt-id");
    await attachLiveAssistant({
      onMessage(cb) { receive = cb; return { active: true }; },
      onCallState() {}, onIncomingCall() {},
      sendText: vi.fn(), sendPtt, decryptMedia: async () => "data:audio/ogg;base64,AAAA",
    }, {
      SUPABASE_URL: "https://db.example.test", SUPABASE_SERVICE_ROLE_KEY: "test",
      NEXORA_AI_ENGINE_URL: "http://engine.example.test", NEXORA_INTERSERVICE_TOKEN: "test",
    }, "nx1234567890abcdef", http);
    receive({
      id: "voice-audio", from: "123456789@lid", fromMe: false, type: "audio",
      isMedia: true, mimetype: "audio/ogg; codecs=opus", body: undefined,
    });
    await vi.waitFor(() => expect(sendPtt).toHaveBeenCalledOnce());
  });

  it("preserves complete samples across arbitrary chunk boundaries", () => {
    const input = Buffer.alloc(320);
    for (let i = 0; i < 160; i++) input.writeInt16LE(i * 100, i * 2);
    const one = pcmResampler(16_000, 24_000)(input);
    const stream = pcmResampler(16_000, 24_000);
    expect(one).toHaveLength(480);
    expect(Buffer.concat([stream(input.subarray(0, 61)), stream(input.subarray(61))])).toEqual(one);
    expect(pcmResampler(24_000, 16_000)(one)).toHaveLength(320);
  });
});
