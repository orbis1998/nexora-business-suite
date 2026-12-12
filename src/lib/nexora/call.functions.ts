import { createServerFn } from "@tanstack/react-start";
import { mintRealtimeClientSecret } from "@nexora/protocol";

async function signedIn(accessToken: string) {
  const url = process.env["VITE_SUPABASE_URL"]?.replace(/\/$/, "");
  const anon = process.env["VITE_SUPABASE_ANON_KEY"];
  if (!url || !anon || !accessToken) return false;
  const response = await fetch(`${url}/auth/v1/user`, {
    headers: { apikey: anon, Authorization: `Bearer ${accessToken}` },
  });
  return response.ok;
}

export const createCallClientSecret = createServerFn({ method: "POST" })
  .validator((data: { accessToken: string }) => {
    if (!data || typeof data.accessToken !== "string") throw new Error("Session requise");
    return { accessToken: data.accessToken };
  })
  .handler(async ({ data }) => {
    if (!(await signedIn(data.accessToken))) {
      return { configured: false, error: "Session requise pour ouvrir un appel." };
    }
    return mintRealtimeClientSecret({ apiKey: process.env["OPENAI_API_KEY"] });
  });
