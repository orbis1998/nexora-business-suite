import { describe, expect, it } from "vitest";
import {
  mintRealtimeClientSecret,
  NO_CATALOG_MATCH,
  AI_WAITING,
  assertAllowedTool,
  assertOneSession,
  assertSameBusiness,
  assistantReadiness,
  buildOpenWaCreateOptions,
  catalogText,
  centralLineStatus,
  deliveryOutcome,
  listenHost,
  pendingBookingText,
  pendingWhatsappProvider,
  presentApprovedCatalog,
  publicHealth,
  rememberMessage,
  renderInteractive,
  resolveBusinessTool,
  retryDelayMs,
  tokenMatches,
  transportLabel,
  withinDailyTokenLimit,
  CONVERSATION_MODEL,
  RESPONSES_URL,
  answerEstablishmentSearch,
  collectResponseStream,
  completeConversation,
  conversationRequest,
  mentioned,
} from "@nexora/protocol";

describe("OpenWA session boundary", () => {
  it("keeps a single session in a process", () => {
    expect(assertOneSession(["nx1234567890abcdef"])).toBe("nx1234567890abcdef");
    expect(() => assertOneSession(["nx1234567890abcdef", "nx1234567890abcdee"])).toThrow(/une seule session/);
  });

  it("refuses another establishment", () => {
    expect(() => assertSameBusiness("a", "b")).toThrow(/Accès refusé/);
  });

  it("normalizes call peers and voice-note decrypt payloads", async () => {
    const { normalizeDirectChat, audioDataUrl, peerKind } = await import("../../services/nexora-openwa-service/src/live-assistant.ts");
    const { normalizeAudioDataUrl } = await import("../../services/nexora-ai-engine/src/audio-url.ts");
    expect(normalizeDirectChat("243900000000")).toBe("243900000000@c.us");
    expect(normalizeDirectChat("123456789012345:12@lid")).toBe("123456789012345@lid");
    expect(normalizeDirectChat("123456789@lid")).toBe("123456789@lid");
    expect(peerKind("243900000000")).toBe("bare");
    expect(audioDataUrl(Buffer.from("abc"))).toMatch(/^data:audio\/ogg;base64,/);
    expect(audioDataUrl("data:application/octet-stream;base64,QUJD")).toMatch(/^data:audio\/ogg;base64,/);
    expect(normalizeAudioDataUrl("data:audio/ogg;codecs=opus;base64,QUJD")).toBe("data:audio/ogg;base64,QUJD");
    expect(normalizeAudioDataUrl("data:audio/ogg;base64,QUJD")).toBe("data:audio/ogg;base64,QUJD");
  });

  it("does not treat OpenWA client.ready as a linked WhatsApp session", async () => {
    const { syncWhatsAppLinkState, whatsAppSessionLinked } = await import("../../services/nexora-openwa-service/src/session-runner.ts");
    expect(whatsAppSessionLinked("AUTHENTICATING", undefined)).toBe(false);
    expect(whatsAppSessionLinked("READY", undefined)).toBe(true);
    expect(whatsAppSessionLinked(undefined, "CONNECTED")).toBe(true);
    await expect(syncWhatsAppLinkState({
      getState: () => "AUTHENTICATING",
      getConnectionState: async () => "UNPAIRED",
    })).resolves.toBe(false);
    await expect(syncWhatsAppLinkState({
      getState: () => "READY",
      getConnectionState: async () => "CONNECTED",
    })).resolves.toBe(true);
  });

  it("builds a private create() payload for 5.15.2", () => {
    const options = buildOpenWaCreateOptions({
      sessionId: "nx1234567890abcdef",
      sessionDataPath: "/data",
      licenseKey: "secret-not-for-git",
    });
    expect(options.headless).toBe(true);
    expect(options.qrLogSkip).toBe(false);
    expect(options.licenseKey).toBe("secret-not-for-git");
    const docker = buildOpenWaCreateOptions({
      sessionId: "nx1234567890abcdef",
      sessionDataPath: "/data",
      licenseKey: "secret-not-for-git",
      executablePath: "/usr/bin/google-chrome-stable",
      inDocker: true,
    });
    expect(docker.inDocker).toBe(true);
    expect(docker.useChrome).toBe(true);
    expect(docker.browser?.kind).toBe("chrome");
    expect(docker.chromiumArgs).toContain("--no-sandbox");
    expect(docker.chromiumArgs).toContain("--use-fake-ui-for-media-stream");
    expect(docker.chromiumArgs).toContain("--autoplay-policy=no-user-gesture-required");
    expect(docker.chromiumArgs).not.toContain("--use-fake-device-for-media-stream");
    expect(docker.executablePath).toBe("/usr/bin/google-chrome-stable");
    expect(docker.qrLogSkip).toBe(false);
    expect(docker.ezqr).toBe(false);
    const easy = buildOpenWaCreateOptions({
      sessionId: "nx1234567890abcdef",
      sessionDataPath: "/data",
      licenseKey: "secret-not-for-git",
      executablePath: "/usr/bin/google-chrome-stable",
      inDocker: true,
      host: "0.0.0.0",
      port: 8787,
      apiKey: "test-api-key-ok",
      dashboard: true,
    });
    expect(easy.dashboard).toBe(true);
    expect(easy.port).toBe(8787);
    expect(easy.dashboardPort).toBe(8787);
    expect(easy.apiKey).toBe("test-api-key-ok");
    expect(options.deleteSessionDataOnLogout).toBe(false);
    expect(options.sessionDataPath).toBe("/data");
    const health = publicHealth("nexora-openwa");
    expect(health).not.toHaveProperty("qr");
    expect(JSON.stringify(health)).not.toContain("secret-not-for-git");
  });

  it("listens on loopback unless Railway assigns the host", () => {
    expect(listenHost({})).toBe("127.0.0.1");
    expect(listenHost({ RAILWAY_ENVIRONMENT: "production" })).toBe("0.0.0.0");
  });

  it("compares service tokens without accepting a missing secret", () => {
    expect(tokenMatches("same-token", "same-token")).toBe(true);
    expect(tokenMatches(undefined, "same-token")).toBe(false);
    expect(tokenMatches("same-token", undefined)).toBe(false);
  });
});

describe("interactive rendering", () => {
  const conversationId = "11111111-1111-1111-1111-111111111111";

  it("turns a catalog without photos into a list", () => {
    const rendered = presentApprovedCatalog(conversationId, [
      { id: "biz1", name: "Table du Fleuve", city: "Kinshasa", category: "restaurant" },
    ]);
    expect(rendered.mode).toBe("interactive");
    if (rendered.mode !== "interactive") return;
    expect(rendered.content.type).toBe("list");
    expect(JSON.stringify(rendered)).not.toContain("unsplash");
    expect(JSON.stringify(rendered)).toContain("Table du Fleuve");
  });

  it("does not invent an establishment when the catalog is empty", () => {
    const rendered = presentApprovedCatalog(conversationId, []);
    expect(rendered).toEqual({ mode: "text", body: NO_CATALOG_MATCH });
    expect(catalogText([])).toBe(NO_CATALOG_MATCH);
  });

  it("uses a carousel only with an HTTPS image", () => {
    const rendered = presentApprovedCatalog(conversationId, [
      { id: "biz1", name: "Table du Fleuve", city: "Kinshasa", category: "restaurant", imageUrl: "https://cdn.example/table.jpg" },
    ]);
    expect(rendered.mode).toBe("interactive");
    if (rendered.mode !== "interactive") return;
    expect(rendered.content.type).toBe("carousel");
    expect(() =>
      renderInteractive({
        kind: "carousel",
        conversationId,
        body: "Choix",
        cards: [{ body: "Carte", imageUrl: "/tmp/session.data.json", choices: [{ key: "a", label: "Voir" }] }],
      }),
    ).toThrow(/HTTPS/);
  });

  it("keeps form answers that OpenWA cannot collect in a conversational follow-up", () => {
    const rendered = renderInteractive({
      kind: "form",
      conversationId,
      body: "Choisis un service",
      questions: [
        {
          key: "service",
          label: "Service",
          select: "singleSelect",
          options: [{ key: "cut", label: "Coupe" }],
        },
      ],
      textFields: ["Indique ton nom dans le message suivant."],
    });
    expect(rendered.mode).toBe("interactive");
    if (rendered.mode !== "interactive") return;
    expect(rendered.content.type).toBe("form");
    expect(rendered.followUp).toContain("nom");
  });

  it("does not call a reservation confirmed", () => {
    expect(pendingBookingText("8d1c")).toContain("attente");
    expect(pendingBookingText("8d1c")).not.toContain("confirmée");
    expect(pendingBookingText(null)).toContain("pas enregistrée");
  });
});

describe("delivery and tools", () => {
  it("accepts a message id once", () => {
    const first = rememberMessage(new Set(), "wamid.1");
    expect(first.accept).toBe(true);
    expect(rememberMessage(first.seen, "wamid.1").accept).toBe(false);
  });

  it("retries then dead-letters", () => {
    expect(retryDelayMs(1)).toBe(1000);
    expect(retryDelayMs(2)).toBe(2000);
    expect(deliveryOutcome(4, true)).toBe("retry");
    expect(deliveryOutcome(5, true)).toBe("dead");
    expect(deliveryOutcome(1, false)).toBe("done");
  });

  it("blocks tools outside the NEXORA functions", () => {
    expect(() => assertAllowedTool("search_approved_businesses")).not.toThrow();
    expect(() => assertAllowedTool("create_table_reservation_channel")).not.toThrow();
    expect(() => assertAllowedTool("admin_list_businesses")).toThrow(/non autorisée/);
  });

  it("keeps the central line disconnected until OpenWA reports a session", () => {
    expect(centralLineStatus(false).connected).toBe(false);
    expect(centralLineStatus(true).label).toBe("Non connecté");
    expect(transportLabel(null)).toBe("Non transmis");
  });

  it("maps assistant tools only onto existing SQL functions", () => {
    expect(resolveBusinessTool("search_restaurants")).toEqual({
      rpc: "search_approved_businesses",
      category: "restaurant",
      writes: false,
    });
    expect(() => resolveBusinessTool("check_table_availability")).toThrow(/non disponible/);
  });

  it("waits for an API key and refuses a WhatsApp send until OpenWA is started", () => {
    expect(assistantReadiness(undefined)).toEqual({ configured: false, message: AI_WAITING });
    expect(assistantReadiness("  ").configured).toBe(false);
    expect(withinDailyTokenLimit(10, 10)).toBe(false);
    expect(withinDailyTokenLimit(0, null)).toBe(true);
    const provider = pendingWhatsappProvider(false);
    expect(provider.health()).toEqual({
      engine: "openwa-5.15.2",
      connected: false,
      label: "En attente de configuration",
      qr: null,
    });
    expect(provider.sendText("243900000000", "bonjour").delivered).toBe(false);
    expect(provider.acceptInbound({ messageId: "m1", from: "243900000000", body: "bonjour" }).accepted).toBe(false);
  });

  it("creates a realtime call secret without exposing the server key", async () => {
    expect((await mintRealtimeClientSecret({ apiKey: " " })).configured).toBe(false);
    let body = "";
    const created = await mintRealtimeClientSecret({
      apiKey: "sk-test-secret",
      fetchImpl: async (_url, init) => {
        body = String(init?.body ?? "");
        return new Response(JSON.stringify({ value: "ek_test", expires_at: 10 }), { status: 200 });
      },
    });
    expect(JSON.parse(body).session.audio.output.voice).toBe("cedar");
    expect(created).toEqual({ configured: true, clientSecret: "ek_test", expiresAt: 10 });
    expect(JSON.stringify(created)).not.toContain("sk-test");
    const refused = await mintRealtimeClientSecret({
      apiKey: "sk-test-secret",
      fetchImpl: async () => new Response(JSON.stringify({ error: { message: "bad sk-test-secret" } }), { status: 401 }),
    });
    expect("error" in refused && refused.error.includes("sk-")).toBe(false);
  });

  it("streams a conversation with the luna model and no web search tool", async () => {
    const body = conversationRequest("bonjour", "consigne");
    expect(body.model).toBe(CONVERSATION_MODEL);
    expect(body.tools).toEqual([]);
    expect(body.stream).toBe(true);
    expect(body.reasoning.effort).toBe("medium");
    expect(body.text.verbosity).toBe("medium");
    const sse = [
      "event: response.output_text.delta",
      'data: {"type":"response.output_text.delta","delta":"Deux "}',
      "",
      "event: response.output_text.delta",
      'data: {"type":"response.output_text.delta","delta":"tables."}',
      "",
      "event: response.completed",
      'data: {"type":"response.completed","response":{"usage":{"input_tokens":3,"output_tokens":2}}}',
      "",
    ].join("\n");
    expect(collectResponseStream(sse)).toEqual({
      text: "Deux tables.",
      error: null,
      usage: { input_tokens: 3, output_tokens: 2 },
    });
    let sent = "";
    const created = await completeConversation({
      apiKey: "sk-test-secret",
      message: "bonjour",
      instructions: "consigne",
      fetchImpl: async (url, init) => {
        sent = String(init?.body ?? "");
        expect(String(url)).toBe(RESPONSES_URL);
        return new Response(sse, { status: 200 });
      },
    });
    const parsed = JSON.parse(sent) as { model: string; tools: unknown[]; audio?: unknown };
    expect(parsed.model).toBe("gpt-5.6-luna");
    expect(parsed.tools).toEqual([]);
    expect(parsed.audio).toBeUndefined();
    expect(created.text).toBe("Deux tables.");
    expect(JSON.stringify(created)).not.toContain("sk-test");
    const leaked = await completeConversation({
      apiKey: "sk-test-secret",
      message: "bonjour",
      instructions: "consigne",
      fetchImpl: async () => new Response(JSON.stringify({ error: { message: "bad sk-test-secret" } }), { status: 401 }),
    });
    expect(leaked.error).not.toContain("sk-");
    const rows = [
      { id: "1", name: "Table Gombe", category: "restaurant", tagline: "", commune: "Gombe", city: "Kinshasa", country: "CD" },
      { id: "2", name: "Salon Lumière", category: "beauty", tagline: "", commune: "Limete", city: "Kinshasa", country: "CD" },
    ];
    expect(mentioned(rows, "Table Gombe a une table.").map((row) => row.name)).toEqual(["Table Gombe"]);
    const found = await answerEstablishmentSearch({
      apiKey: " ",
      query: "gombe",
      category: "restaurant",
      place: "",
      loadRows: async () => [],
    });
    expect(found.rows).toEqual([]);
    expect(found.text).toBe(NO_CATALOG_MATCH);
    expect(found.configured).toBe(false);
    const grounded = await answerEstablishmentSearch({
      apiKey: "sk-test-secret",
      query: "cuisine à Gombe",
      category: "",
      place: "Gombe",
      loadRows: async (query) => (query ? [] : rows),
      fetchImpl: async () => new Response([
        "event: response.output_text.delta",
        'data: {"type":"response.output_text.delta","delta":"Table Gombe."}',
        "",
      ].join("\n"), { status: 200 }),
    });
    expect(grounded.rows.map((row) => row.name)).toEqual(["Table Gombe"]);
    expect(grounded.model).toBe("gpt-5.6-luna");
    expect(JSON.stringify(grounded)).not.toContain("Salon Lumière");
  });
});
