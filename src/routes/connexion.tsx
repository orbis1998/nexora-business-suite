import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useEffect, useState, type FormEvent } from "react";
import { toast } from "sonner";
import { AuthFrame } from "@/components/nexora/auth-frame";
import { AuthDivider, OAuthButtons, frenchAuthError } from "@/components/nexora/oauth-buttons";
import { fieldClass } from "@/components/nexora/ui";
import { SetupHelp } from "@/components/nexora/setup-help";
import { Button } from "@/components/ui/button";
import { getSupabase } from "@/lib/supabase/client";
import { useSession } from "@/lib/supabase/session";

export const Route = createFileRoute("/connexion")({
  head: () => ({ meta: [{ title: "Connexion — NEXORA" }] }),
  component: SignIn,
});

function SignIn() {
  const { ready, configured, session } = useSession();
  const navigate = useNavigate();
  const [pending, setPending] = useState(false);

  useEffect(() => {
    if (ready && session) void navigate({ to: "/espace", replace: true });
  }, [ready, session, navigate]);

  useEffect(() => {
    const description = new URLSearchParams(window.location.search).get("error_description");
    if (description) toast.error(frenchAuthError(description));
  }, []);

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const supabase = getSupabase();
    if (!supabase) return;
    const form = new FormData(event.currentTarget);
    setPending(true);
    const { error } = await supabase.auth.signInWithPassword({
      email: String(form.get("email") ?? ""),
      password: String(form.get("password") ?? ""),
    });
    setPending(false);
    if (error) {
      toast.error(frenchAuthError(error.message));
      return;
    }
    void navigate({ to: "/espace" });
  }

  return (
    <AuthFrame
      title="Connexion"
      description="Reprenez votre espace avec Google, Apple ou l'email du compte NEXORA."
      alternate={<>Pas encore de compte ? <Link to="/inscription" className="font-medium text-primary">Créer un compte</Link></>}
    >
      {!configured ? <SetupHelp /> : session ? (
        <p className="text-sm text-muted-foreground">Ouverture de votre espace…</p>
      ) : (
        <div className="grid gap-5">
          <OAuthButtons />
          <AuthDivider label="ou avec votre email" />
          <form className="grid gap-4" onSubmit={onSubmit}>
            <label className="grid gap-1.5 text-sm font-medium">Email
              <input name="email" type="email" required autoComplete="email" className={fieldClass} />
            </label>
            <label className="grid gap-1.5 text-sm font-medium">Mot de passe
              <input name="password" type="password" required minLength={8} autoComplete="current-password" className={fieldClass} />
            </label>
            <Button type="submit" disabled={pending || !ready}>{pending ? "Connexion…" : "Se connecter"}</Button>
          </form>
        </div>
      )}
    </AuthFrame>
  );
}
