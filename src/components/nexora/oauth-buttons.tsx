import { useState } from "react";
import { toast } from "sonner";
import { getSupabase } from "@/lib/supabase/client";

type Provider = "google" | "apple";

export function OAuthButtons() {
  const [pending, setPending] = useState<Provider | null>(null);

  async function start(provider: Provider) {
    const supabase = getSupabase();
    if (!supabase) {
      toast.error("La connexion n'est pas configurée.");
      return;
    }
    setPending(provider);
    const { error } = await supabase.auth.signInWithOAuth({
      provider,
      options: { redirectTo: `${window.location.origin}/connexion` },
    });
    if (error) {
      setPending(null);
      toast.error(frenchAuthError(error.message));
    }
  }

  const busy = pending !== null;

  return (
    <div className="grid gap-3">
      <button type="button" disabled={busy} onClick={() => void start("google")} className="inline-flex h-11 items-center justify-center gap-3 rounded-md border border-border bg-background px-4 text-sm font-medium text-foreground transition-colors hover:bg-secondary disabled:opacity-60">
        <GoogleMark />
        {pending === "google" ? "Redirection vers Google…" : "Continuer avec Google"}
      </button>
      <button type="button" disabled={busy} onClick={() => void start("apple")} className="inline-flex h-11 items-center justify-center gap-3 rounded-md bg-navy px-4 text-sm font-medium text-navy-foreground transition-colors hover:bg-navy/90 disabled:opacity-60">
        <AppleMark />
        {pending === "apple" ? "Redirection vers Apple…" : "Continuer avec Apple"}
      </button>
      <p className="text-center text-xs leading-relaxed text-muted-foreground">Le bouton Apple utilise le compte iCloud associé à l'appareil.</p>
    </div>
  );
}

export function AuthDivider({ label }: { label: string }) {
  return (
    <div className="relative text-center">
      <span className="absolute inset-x-0 top-1/2 border-t border-border" />
      <span className="relative bg-background px-3 text-xs text-muted-foreground">{label}</span>
    </div>
  );
}

export function frenchAuthError(message: string) {
  if (/provider is not enabled|unsupported provider/i.test(message)) {
    return "Ce fournisseur n'est pas encore activé dans Supabase.";
  }
  if (/redirect/i.test(message)) {
    return "L'adresse de retour n'est pas autorisée dans Supabase.";
  }
  return message;
}

function GoogleMark() {
  return (
    <svg viewBox="0 0 24 24" className="h-4 w-4" aria-hidden="true">
      <path fill="#4285F4" d="M23.5 12.3c0-.8-.1-1.6-.2-2.3H12v4.4h6.5c-.3 1.5-1.1 2.8-2.4 3.6v3h3.9c2.3-2.1 3.5-5.2 3.5-8.7z" />
      <path fill="#34A853" d="M12 24c3.2 0 5.9-1.1 7.9-2.9l-3.9-3c-1.1.7-2.4 1.2-4 1.2-3.1 0-5.7-2.1-6.6-4.9H1.4v3.1C3.4 21.4 7.4 24 12 24z" />
      <path fill="#FBBC05" d="M5.4 14.4c-.2-.7-.4-1.4-.4-2.4s.1-1.7.4-2.4V6.5H1.4C.5 8.3 0 10.1 0 12s.5 3.7 1.4 5.5l4-3.1z" />
      <path fill="#EA4335" d="M12 4.8c1.7 0 3.3.6 4.5 1.8l3.4-3.4C17.9 1.1 15.2 0 12 0 7.4 0 3.4 2.6 1.4 6.5l4 3.1c.9-2.8 3.5-4.8 6.6-4.8z" />
    </svg>
  );
}

function AppleMark() {
  return (
    <svg viewBox="0 0 24 24" className="h-4 w-4" aria-hidden="true">
      <path fill="currentColor" d="M16.7 12.6c0-2.3 1.9-3.4 2-3.5-1.1-1.6-2.8-1.8-3.4-1.8-1.4-.2-2.8.8-3.5.8s-1.8-.8-3-.8c-1.5 0-3 .9-3.8 2.3-1.6 2.8-.4 7 1.2 9.3.8 1.1 1.7 2.4 2.9 2.3 1.1 0 1.6-.7 3-.7s1.8.7 3 .7 2-1.1 2.8-2.2c.9-1.3 1.2-2.5 1.3-2.6-.1 0-2.5-.9-2.5-3.8zM14.8 6.2c.6-.8 1.1-1.8.9-2.9-1 .1-2.2.7-2.9 1.5-.6.7-1.2 1.8-1 2.8 1.1.1 2.2-.5 3-1.4z" />
    </svg>
  );
}
