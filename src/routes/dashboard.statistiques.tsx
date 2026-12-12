import { createFileRoute, Link } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { PageHeader, Panel } from "@/components/nexora/ui";
import { Button } from "@/components/ui/button";
import { fetchMyBusinesses, type BusinessSummary } from "@/lib/nexora/api";
import { fetchMemberActivity, type MemberActivity } from "@/lib/nexora/workspace-api";
import { useSession } from "@/lib/supabase/session";

export const Route = createFileRoute("/dashboard/statistiques")({ component: StatsPage });

function StatsPage() {
  const { session } = useSession();
  const [businesses, setBusinesses] = useState<BusinessSummary[]>([]);
  const [currentId, setCurrentId] = useState("");
  const [activity, setActivity] = useState<MemberActivity | null>(null);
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
    void fetchMemberActivity(currentId).then(setActivity).catch((caught: unknown) => setError(caught instanceof Error ? caught.message : "Chargement impossible"));
  }, [currentId]);

  const metrics: [string, string][] = activity ? [
    ["Réservations du jour", String(activity.reservations_today)],
    ["Réservations en attente", String(activity.reservations_pending)],
    ["Réservations", String(activity.reservations)],
    ["Commandes du jour", String(activity.orders_today)],
    ["Commandes en cours", String(activity.orders_open)],
    ["Commandes", String(activity.orders)],
    ["Conversations", String(activity.conversations)],
    ["Taux de confirmation", activity.confirmation_rate == null ? "—" : `${Math.round(activity.confirmation_rate * 100)} %`],
  ] : [];

  return (
    <div>
      <PageHeader title="Activité" description="Compteurs lus dans les demandes de cet établissement. Le taux n'apparaît que s'il y a au moins une réservation." actions={<Button asChild variant="outline"><Link to="/dashboard">Retour à la fiche</Link></Button>} />
      {error ? <p className="mb-4 text-sm text-destructive">{error}</p> : null}
      {businesses.length > 1 ? (
        <select className="mb-4 w-full max-w-sm rounded-md border border-input bg-background px-3 py-2 text-sm" value={currentId} onChange={(event) => setCurrentId(event.target.value)} aria-label="Établissement">
          {businesses.map((business) => <option key={business.id} value={business.id}>{business.name}</option>)}
        </select>
      ) : null}
      {businesses.length === 0 ? <Panel><p className="text-sm text-muted-foreground">Créez d'abord une fiche.</p></Panel> : (
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
          {metrics.map(([label, value]) => (
            <Panel key={label}>
              <p className="text-sm text-muted-foreground">{label}</p>
              <p className="mt-2 font-display text-3xl font-medium">{value}</p>
            </Panel>
          ))}
        </div>
      )}
    </div>
  );
}
