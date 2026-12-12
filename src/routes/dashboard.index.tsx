import { createFileRoute, Link } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { BusinessWorkspace } from "@/components/nexora/operations";
import { EmptyState, PageHeader, Panel, StatusPill } from "@/components/nexora/ui";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { fetchMyBusinesses, type BusinessSummary } from "@/lib/nexora/api";
import { approvalLabels, categoryLabels, labelOf } from "@/lib/nexora/labels";
import { isListedForCustomers } from "@/lib/nexora/visibility";
import { useSession } from "@/lib/supabase/session";

export const Route = createFileRoute("/dashboard/")({ component: Overview });

function Overview() {
  const { session } = useSession();
  const [businesses, setBusinesses] = useState<BusinessSummary[]>([]);
  const [currentId, setCurrentId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (!session) return;
    let active = true;
    void fetchMyBusinesses()
      .then((rows) => {
        if (!active) return;
        setBusinesses(rows);
        setCurrentId((current) => (current && rows.some((row) => row.id === current) ? current : rows[0]?.id ?? null));
        setError(null);
      })
      .catch((caught: unknown) => {
        if (!active) return;
        setError(caught instanceof Error ? caught.message : "Chargement impossible");
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [session]);

  const current = businesses.find((business) => business.id === currentId) ?? null;

  return (
    <div>
      <PageHeader
        title="Espace établissement"
        description="Seuls les établissements actifs et approuvés apparaissent dans le registre public."
        actions={<Button asChild><Link to="/dashboard/onboarding">Nouvel établissement</Link></Button>}
      />
      {loading ? <Skeleton className="h-28 w-full" /> : null}
      {error ? <p className="mb-4 text-sm text-destructive" role="alert">{error}</p> : null}
      {!loading && businesses.length === 0 ? (
        <EmptyState title="Aucun établissement">
          <p>Créez la fiche de votre établissement. Elle reste invisible des clients jusqu'à l'approbation NEXORA.</p>
          <Button asChild className="mt-4"><Link to="/dashboard/onboarding">Créer la fiche</Link></Button>
        </EmptyState>
      ) : null}
      {current ? (
        <div className="grid gap-6">
          <Panel>
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <label className="grid gap-1 text-sm">Établissement
                  <select value={current.id} onChange={(event) => setCurrentId(event.target.value)} className="rounded-md border border-input bg-background px-2 py-1.5">
                    {businesses.map((business) => <option key={business.id} value={business.id}>{business.name}</option>)}
                  </select>
                </label>
                <p className="mt-3 text-sm text-muted-foreground">{categoryLabels[current.category]} · {current.city} {current.commune ? `· ${current.commune}` : ""}</p>
              </div>
              <StatusPill value={labelOf(approvalLabels, current.status)} />
            </div>
            {!isListedForCustomers(current) ? (
              <p className="mt-4 text-sm text-muted-foreground">Cet établissement n'est pas visible par les clients. L'assistant ne peut ni le citer, ni inventer une alternative.</p>
            ) : (
              <p className="mt-4 text-sm text-muted-foreground">Cet établissement est visible dans le registre public.</p>
            )}
            <Button asChild variant="outline" className="mt-4"><Link to="/dashboard/onboarding" search={{ id: current.id }}>Modifier le profil</Link></Button>
          </Panel>
          <BusinessWorkspace businessId={current.id} category={current.category} timezone={current.timezone} />
        </div>
      ) : null}
    </div>
  );
}
