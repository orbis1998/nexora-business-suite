import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { PageHeader, Panel } from "@/components/nexora/ui";
import { fetchMyBusinesses, type BusinessSummary } from "@/lib/nexora/api";
import { fetchMemberPlan, type MemberPlan } from "@/lib/nexora/workspace-api";
import { useSession } from "@/lib/supabase/session";

export const Route = createFileRoute("/dashboard/abonnement")({ component: PlanPage });

function PlanPage() {
  const { session } = useSession();
  const [businesses, setBusinesses] = useState<BusinessSummary[]>([]);
  const [currentId, setCurrentId] = useState("");
  const [plan, setPlan] = useState<MemberPlan | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!session) return;
    void fetchMyBusinesses().then((rows) => {
      setBusinesses(rows);
      setCurrentId(rows[0]?.id ?? "");
    }).catch((caught: unknown) => setError(caught instanceof Error ? caught.message : "Chargement impossible"));
  }, [session]);

  useEffect(() => {
    if (!currentId) return;
    void fetchMemberPlan(currentId).then(setPlan).catch((caught: unknown) => setError(caught instanceof Error ? caught.message : "Chargement impossible"));
  }, [currentId]);

  const current = plan?.plans.find((item) => item.code === plan.current?.plan_code) ?? null;

  return (
    <div className="grid gap-6">
      <PageHeader title="Abonnement" description="La formule associée à la fiche. Le prix n'est pas publié et aucun paiement n'est affiché s'il n'a pas été enregistré." />
      {error ? <p className="text-sm text-destructive">{error}</p> : null}
      {businesses.length > 1 ? (
        <select className="w-full max-w-sm rounded-md border border-input bg-background px-3 py-2 text-sm" value={currentId} onChange={(event) => setCurrentId(event.target.value)} aria-label="Établissement">
          {businesses.map((business) => <option key={business.id} value={business.id}>{business.name}</option>)}
        </select>
      ) : null}
      <Panel>
        {current ? (
          <>
            <h2 className="font-display text-3xl font-medium">{current.name}</h2>
            <p className="mt-2 text-sm text-muted-foreground">{current.summary}</p>
            <p className="mt-4 text-sm">Statut : {plan?.current?.status === "unbilled" ? "Non facturé" : plan?.current?.status}</p>
            <p className="mt-1 text-sm">Renouvellement : {plan?.current?.renews_at ? new Date(plan.current.renews_at).toLocaleDateString("fr-FR") : "Non fixé"}</p>
          </>
        ) : <p className="text-sm text-muted-foreground">Aucune formule n'est associée à cet établissement.</p>}
      </Panel>
      <Panel>
        <h2 className="font-semibold">Paiements</h2>
        <p className="mt-2 text-sm text-muted-foreground">Aucun paiement confirmé.</p>
      </Panel>
    </div>
  );
}
