import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { PageHeader, Panel, fieldClass } from "@/components/nexora/ui";
import { Button } from "@/components/ui/button";
import { callRpc, fetchBusinessRegister, fetchSubscriptionBoard, type SubscriptionBoard } from "@/lib/nexora/workspace-api";
import { useSession } from "@/lib/supabase/session";

export const Route = createFileRoute("/admin/abonnements")({ component: SubscriptionsPage });

function SubscriptionsPage() {
  const { access } = useSession();
  const [board, setBoard] = useState<SubscriptionBoard | null>(null);
  const [businessId, setBusinessId] = useState("");
  const [plan, setPlan] = useState("starter");
  const [names, setNames] = useState<{ id: string; name: string }[]>([]);
  const [error, setError] = useState<string | null>(null);

  async function reload() {
    const [nextBoard, register] = await Promise.all([fetchSubscriptionBoard(), fetchBusinessRegister("", "", "", "")]);
    setBoard(nextBoard);
    setNames(register.map((row) => ({ id: row.id, name: row.name })));
    setPlan(nextBoard.plans[0]?.code ?? "starter");
  }

  useEffect(() => {
    if (!access?.isAdmin) return;
    void reload().catch((caught: unknown) => setError(caught instanceof Error ? caught.message : "Chargement impossible"));
  }, [access?.isAdmin]);

  if (!access?.isAdmin) return <p className="text-sm text-muted-foreground">Accès réservé à l'administration.</p>;

  return (
    <div className="grid gap-6">
      <PageHeader title="Abonnements" description="Les trois formules existent. Leur prix n'est pas publié. Aucun paiement n'est enregistré." />
      {error ? <p className="text-sm text-destructive">{error}</p> : null}
      <div className="grid gap-4 md:grid-cols-3">
        {(board?.plans ?? []).map((item) => (
          <Panel key={item.code}>
            <h2 className="font-display text-2xl font-medium">{item.name}</h2>
            <p className="mt-2 text-sm text-muted-foreground">{item.summary}</p>
            <p className="mt-4 text-lg font-medium">{item.price_cents == null ? "À définir" : `${item.price_cents} cents`}</p>
          </Panel>
        ))}
      </div>
      <Panel>
        <h2 className="font-semibold">Associer une formule</h2>
        <p className="mt-1 text-sm text-muted-foreground">L'association reste non facturée. Elle n'ouvre pas d'encaissement.</p>
        <form className="mt-4 grid gap-3 md:grid-cols-3" onSubmit={(event) => {
          event.preventDefault();
          void callRpc("admin_set_subscription", { p_business_id: businessId, p_plan_code: plan })
            .then(() => reload())
            .then(() => toast.success("Formule associée"))
            .catch((caught: unknown) => toast.error(caught instanceof Error ? caught.message : "Action impossible"));
        }}>
          <select className={fieldClass} value={businessId} onChange={(event) => setBusinessId(event.target.value)} required aria-label="Établissement">
            <option value="">Choisir un établissement</option>
            {names.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
          </select>
          <select className={fieldClass} value={plan} onChange={(event) => setPlan(event.target.value)} aria-label="Formule">
            {(board?.plans ?? []).map((item) => <option key={item.code} value={item.code}>{item.name}</option>)}
          </select>
          <Button type="submit" disabled={!businessId}>Associer</Button>
        </form>
      </Panel>
      <Panel>
        <h2 className="font-semibold">Établissements associés</h2>
        {(board?.subscriptions.length ?? 0) === 0 ? <p className="mt-3 text-sm text-muted-foreground">Aucune formule n'est encore associée.</p> : (
          <ul className="mt-3 divide-y divide-border text-sm">
            {board?.subscriptions.map((item) => (
              <li key={item.business_id} className="py-3">{item.business_name} · {item.plan_code} · {item.status === "unbilled" ? "Non facturé" : item.status}</li>
            ))}
          </ul>
        )}
      </Panel>
      <Panel>
        <h2 className="font-semibold">Paiements enregistrés</h2>
        {(board?.payments.length ?? 0) === 0 ? <p className="mt-3 text-sm text-muted-foreground">Aucun paiement n'a été confirmé.</p> : null}
      </Panel>
    </div>
  );
}
