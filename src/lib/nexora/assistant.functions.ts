import { createServerFn } from "@tanstack/react-start";
import {
  AI_WAITING,
  CONVERSATION_RULES,
  answerEstablishmentSearch,
  completeConversation,
  conversationApiKey,
  fetchApprovedBusinesses,
  type ApprovedEstablishment,
} from "@nexora/protocol";
import { groundedLiveReply } from "../../../services/nexora-ai-engine/src/live-reply";

async function signedIn(accessToken: string) {
  const url = process.env["VITE_SUPABASE_URL"]?.replace(/\/$/, "");
  const anon = process.env["VITE_SUPABASE_ANON_KEY"];
  if (!url || !anon || !accessToken) return false;
  const response = await fetch(`${url}/auth/v1/user`, {
    headers: { apikey: anon, Authorization: `Bearer ${accessToken}` },
  });
  return response.ok;
}

function registryEnv() {
  return {
    supabaseUrl: process.env["VITE_SUPABASE_URL"],
    anonKey: process.env["VITE_SUPABASE_ANON_KEY"],
  };
}

async function loadRows(query: string, category: string): Promise<ApprovedEstablishment[]> {
  return fetchApprovedBusinesses({ ...registryEnv(), query, category });
}

export const searchEstablishments = createServerFn({ method: "POST" })
  .validator((data: { query?: string; category?: string; place?: string }) => {
    if (!data || typeof data !== "object") throw new Error("Recherche invalide");
    return {
      query: typeof data.query === "string" ? data.query : "",
      category: typeof data.category === "string" ? data.category : "",
      place: typeof data.place === "string" ? data.place : "",
    };
  })
  .handler(async ({ data }) => {
    try {
      return await answerEstablishmentSearch({
        apiKey: conversationApiKey(process.env),
        query: data.query,
        category: data.category,
        place: data.place,
        loadRows,
      });
    } catch (caught) {
      const message = caught instanceof Error ? caught.message : "La recherche n'a pas abouti.";
      return { configured: false, text: message, rows: [], model: null, error: message, usage: null };
    }
  });

export const composeCustomerReply = createServerFn({ method: "POST" })
  .validator((data: { accessToken?: string; message?: string; instructions?: string }) => {
    if (!data || typeof data.message !== "string") throw new Error("Message requis");
    return {
      accessToken: typeof data.accessToken === "string" ? data.accessToken : "",
      message: data.message,
      instructions: typeof data.instructions === "string" ? data.instructions : "",
    };
  })
  .handler(async ({ data }) => {
    if (!(await signedIn(data.accessToken))) {
      return { configured: false, text: "Session requise pour répondre.", model: null, error: "Session requise pour répondre.", usage: null };
    }
    const apiKey = conversationApiKey(process.env);
    try {
      const keyword = await loadRows(data.message, "");
      const catalog = keyword.length > 0 ? keyword : await loadRows("", "");
      const reply = await completeConversation({
        apiKey,
        message: data.message,
        instructions: `${CONVERSATION_RULES}\n${data.instructions}\nÉtablissements approuvés :\n${JSON.stringify(catalog)}`,
      });
      if (!reply.configured) return { ...reply, text: AI_WAITING };
      return reply;
    } catch (caught) {
      const message = caught instanceof Error ? caught.message : "Appel impossible";
      return { configured: true, text: "", model: null, error: message, usage: null };
    }
  });

export const simulateWhatsAppReply = createServerFn({ method: "POST" })
  .validator((data: { accessToken?: string; message?: string; previous?: string }) => {
    if (!data || typeof data.message !== "string") throw new Error("Message requis");
    return {
      accessToken: typeof data.accessToken === "string" ? data.accessToken : "",
      message: data.message,
      previous: typeof data.previous === "string" ? data.previous : "",
    };
  })
  .handler(async ({ data }) => {
    if (!(await signedIn(data.accessToken))) {
      return { configured: false, text: "Session requise.", error: "Session requise.", businesses: [], media: [], formBusinessId: null, formCategory: null };
    }
    const env = registryEnv();
    const apiKey = conversationApiKey(process.env);
    if (!apiKey) {
      return { configured: false, text: AI_WAITING, error: null, businesses: [], media: [], formBusinessId: null, formCategory: null };
    }
    try {
      const catalog = await loadRows("", "");
      const supabase = env.supabaseUrl?.replace(/\/$/, "") ?? "";
      const anon = env.anonKey ?? "";
      const reply = await groundedLiveReply({
        apiKey,
        message: data.message,
        previous: data.previous,
        instructions: "",
        catalog,
        allowActions: true,
        async loadDetails(rpc, id) {
          if (!supabase || !anon) return [];
          const res = await fetch(`${supabase}/rest/v1/rpc/${rpc}`, {
            method: "POST",
            headers: { apikey: anon, Authorization: `Bearer ${anon}`, "Content-Type": "application/json" },
            body: JSON.stringify({ p_business_id: id }),
          });
          if (!res.ok) return [];
          const payload = (await res.json()) as unknown;
          return Array.isArray(payload) ? (payload as Record<string, unknown>[]) : [];
        },
        async loadKnowledge(businessId, category) {
          if (!supabase || !anon) return [];
          const res = await fetch(`${supabase}/rest/v1/rpc/get_published_knowledge`, {
            method: "POST",
            headers: { apikey: anon, Authorization: `Bearer ${anon}`, "Content-Type": "application/json" },
            body: JSON.stringify({ p_business_id: businessId ?? null, p_category: category ?? null }),
          });
          if (!res.ok) return [];
          const payload = (await res.json()) as unknown;
          return Array.isArray(payload) ? (payload as Record<string, unknown>[]) : [];
        },
      });
      return {
        configured: reply.configured,
        text: reply.text,
        error: reply.error,
        businesses: reply.businesses ?? [],
        media: (reply.media ?? []).map((m) => ({
          ...m,
          url: supabase ? `${supabase}/storage/v1/object/public/business-media/${m.path}` : "",
        })),
        formBusinessId: reply.formBusinessId ?? null,
        formCategory: reply.formCategory ?? null,
      };
    } catch (caught) {
      const message = caught instanceof Error ? caught.message : "Test impossible";
      return { configured: true, text: "", error: message, businesses: [], media: [], formBusinessId: null, formCategory: null };
    }
  });
