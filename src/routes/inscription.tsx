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

export const Route = createFileRoute("/inscription")({
  head: () => ({ meta: [{ title: "Créer un compte — NEXORA" }] }),
  component: SignUp,
});

function SignUp() {
  const { ready, configured, session } = useSession();
  const navigate = useNavigate();
  const [pending, setPending] = useState(false);

  useEffect(() => {
    if (ready && session) void navigate({ to: "/espace", replace: true });
  }, [ready, session, navigate]);

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const supabase = getSupabase();
    if (!supabase) return;
    const form = new FormData(event.currentTarget);
    setPending(true);
    const { data, error } = await supabase.auth.signUp({
      email: String(form.get("email") ?? ""),
      password: String(form.get("password") ?? ""),
      options: { data: { full_name: String(form.get("fullName") ?? "") } },
    });
    setPending(false);
    if (error) {
      toast.error(frenchAuthError(error.message));
      return;
    }
    if (data.session) {
      toast.success("Compte créé");
      void navigate({ to: "/espace" });
      return;
    }
    toast.success("Compte créé. Confirmez l'email, puis connectez-vous.");
    void navigate({ to: "/connexion" });
  }

  return (
    <AuthFrame
      title="Créer un compte"
      description="Google, Apple ou un email. L'établissement reste invisible des clients jusqu'à la validation NEXORA."
      alternate={<>Déjà inscrit ? <Link to="/connexion" className="font-medium text-primary">Se connecter</Link></>}
    >
      {!configured ? <SetupHelp /> : session ? (
        <p className="text-sm text-muted-foreground">Ouverture de votre espace…</p>
      ) : (
        <div className="grid gap-5">
          <OAuthButtons />
          <AuthDivider label="ou créer avec un email" />
          <form className="grid gap-4" onSubmit={onSubmit}>
            <label className="grid gap-1.5 text-sm font-medium">Nom
              <input name="fullName" required autoComplete="name" className={fieldClass} />
            </label>
            <label className="grid gap-1.5 text-sm font-medium">Email
              <input name="email" type="email" required autoComplete="email" className={fieldClass} />
            </label>
            <label className="grid gap-1.5 text-sm font-medium">Mot de passe
              <input name="password" type="password" required minLength={8} autoComplete="new-password" className={fieldClass} />
            </label>
            <Button type="submit" disabled={pending || !ready}>{pending ? "Création…" : "Créer le compte"}</Button>
          </form>
        </div>
      )}
    </AuthFrame>
  );
}
