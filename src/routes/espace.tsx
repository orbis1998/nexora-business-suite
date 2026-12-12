import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useEffect } from "react";
import { AppShell } from "@/components/nexora/app-shell";
import { workspaceHome } from "@/lib/nexora/access";
import { useSession } from "@/lib/supabase/session";

export const Route = createFileRoute("/espace")({
  head: () => ({ meta: [{ title: "Tableau de bord — NEXORA" }] }),
  component: Entry,
});

function Entry() {
  const { ready, configured, session, access } = useSession();
  const navigate = useNavigate();

  useEffect(() => {
    if (!ready || !configured) return;
    if (!session) {
      void navigate({ to: "/connexion", replace: true });
      return;
    }
    if (!access) return;
    void navigate({ to: workspaceHome(access), replace: true });
  }, [ready, configured, session, access, navigate]);

  return (
    <AppShell>
      <p className="text-sm text-muted-foreground">Ouverture du tableau de bord…</p>
    </AppShell>
  );
}
