import { describe, expect, it, vi } from "vitest";
import { attachLiveAssistant } from "../../services/nexora-openwa-service/src/live-assistant";
import { pcmResampler } from "../../services/nexora-openwa-service/src/voice-assistant";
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
        const duplicate = seen;
        seen = true;
        return Response.json(duplicate ? null : "conversation");
      }
      if (path.endsWith("central_assistant_context")) return Response.json(settings);
      if (path.endsWith("/whatsapp/reply")) return Response.json(reply);
      expect(JSON.parse(String(init?.body))).toMatchObject({ p_message_id: "transport-id", p_input: 2 });
      return Response.json(null);
    });
    const send = vi.fn(async () => { calls.push("sent"); return "transport-id"; });
    await attachLiveAssistant({
      onMessage(cb) { receive = cb; return { active: true }; }, sendText: send,
      getCallCapabilities: async () => ({ control: false, audio: false }), onCallState() {}, onIncomingCall() {},
    }, {
      SUPABASE_URL: "https://db.example.test", SUPABASE_SERVICE_ROLE_KEY: "test",
      NEXORA_AI_ENGINE_URL: "http://engine.example.test", NEXORA_INTERSERVICE_TOKEN: "test",
    }, "nx1234567890abcdef", http);
    const message = { id: "in", chatId: "123456789@c.us", fromMe: false, isGroupMsg: false, isMedia: false, isNotification: false, type: "chat", body: "Bonjour" };
    receive({ ...message, isGroupMsg: true });
    receive({ ...message, fromMe: true });
    receive(message);
    receive(message);
    await vi.waitFor(() => expect(calls.filter((path) => path.endsWith("central_receive_text"))).toHaveLength(2));
    expect(send).toHaveBeenCalledExactlyOnceWith(message.chatId, reply.text);
    expect(calls.indexOf("sent")).toBeLessThan(calls.indexOf("/rest/v1/rpc/central_finish_text"));
  });

  it("ignores invented data from the model and loads offers only for the selected approved ID", async () => {
    const loadDetails = vi.fn(async () => [{ name: "Plat réel", price_cents: 500 }]);
    const fetchImpl = vi.fn(async () => Response.json({
      output_text: JSON.stringify({ intent: "details", ids: ["approved", "invented"], text: "Prix inventé : 9000" }),
    }));
    const answer = await groundedLiveReply({
      apiKey: "sk-test", message: "Prix du Restaurant Test ?", previous: "", instructions: "", fetchImpl, loadDetails,
      catalog: [{ id: "approved", name: "Restaurant Test", category: "restaurant", tagline: "", city: "", commune: "", country: "" }],
    });
    expect(loadDetails).toHaveBeenCalledExactlyOnceWith("get_public_menu", "approved");
    expect(answer.text).toContain("Plat réel");
    expect(answer.text).not.toContain("9000");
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
