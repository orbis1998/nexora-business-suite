import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { PageHeader, Panel, fieldClass } from "@/components/nexora/ui";
import { Button } from "@/components/ui/button";
import { callRpc, fetchOperators } from "@/lib/nexora/workspace-api";
import { useSession } from "@/lib/supabase/session";

export const Route = createFileRoute("/admin/operateurs")({ component: OperatorsPage });

function OperatorsPage() {
  const { access } = useSession();
  const [rows, setRows] = useState<{ user_id: string; email: string; full_name: string; created_at: string }[]>([]);
  const [email, setEmail] = useState("");
  const [error, setError] = useState<string | null>(null);

  async function reload() {
    setRows(await fetchOperators());
  }

  useEffect(() => {
    if (!access?.isAdmin) return;
    void reload().catch((caught: unknown) => setError(caught instanceof Error ? caught.message : "Chargement impossible"));
  }, [access?.isAdmin]);

  if (!access?.isAdmin) return <p className="text-sm text-muted-foreground">Accès réservé à l'administration.</p>;

  return (
    <div className="grid gap-6">
      <PageHeader title="Opérateurs" description="Un administrateur est un compte NEXORA déjà inscrit. Aucune invitation email n'est envoyée." />
      {error ? <p className="text-sm text-destructive">{error}</p> : null}
      <Panel>
        <form className="flex flex-wrap gap-3" onSubmit={(event) => {
          event.preventDefault();
          void callRpc("admin_grant_operator", { p_email: email })
            .then(() => reload())
            .then(() => { setEmail(""); toast.success("Accès administrateur ouvert"); })
            .catch((caught: unknown) => toast.error(caught instanceof Error ? caught.message : "Action impossible"));
        }}>
          <input className={fieldClass} type="email" required value={email} onChange={(event) => setEmail(event.target.value)} placeholder="Email d'un compte existant" aria-label="Email" />
          <Button type="submit">Donner l'accès</Button>
        </form>
      </Panel>
      <Panel>
        {rows.length === 0 ? <p className="text-sm text-muted-foreground">Aucun administrateur.</p> : (
          <ul className="divide-y divide-border text-sm">
            {rows.map((row) => (
              <li key={row.user_id} className="flex flex-wrap items-center justify-between gap-3 py-3">
                <span>{row.full_name || row.email} · {row.email}</span>
                <button type="button" className="text-xs font-medium text-destructive underline" onClick={() => void callRpc("admin_revoke_operator", { p_user_id: row.user_id }).then(() => reload()).then(() => toast.success("Accès retiré")).catch((caught: unknown) => toast.error(caught instanceof Error ? caught.message : "Action impossible"))}>Retirer</button>
              </li>
            ))}
          </ul>
        )}
      </Panel>
    </div>
  );
}
