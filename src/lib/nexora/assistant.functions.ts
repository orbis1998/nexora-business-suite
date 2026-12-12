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
