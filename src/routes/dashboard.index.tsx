import { createFileRoute, Link } from "@tanstack/react-router";
import { Eye, EyeOff, Images, MapPin, MessageCircle, Plus } from "lucide-react";
import { useEffect, useState } from "react";
import { BusinessWorkspace } from "@/components/nexora/operations";
import { EmptyState, PageHeader, Panel, StatusPill } from "@/components/nexora/ui";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { fetchMemberActivity, type MemberActivity } from "@/lib/nexora/workspace-api";
import { fetchMyBusinesses, type BusinessSummary } from "@/lib/nexora/api";
import { approvalLabels, categoryLabels, labelOf } from "@/lib/nexora/labels";
import { isListedForCustomers } from "@/lib/nexora/visibility";
import { useSession } from "@/lib/supabase/session";
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";

export const Route = createFileRoute("/dashboard/")({ component: Overview });

function Overview() {
  const { session } = useSession();
  const [businesses, setBusinesses] = useState<BusinessSummary[]>([]);
  const [currentId, setCurrentId] = useState<string | null>(null);
  const [activity, setActivity] = useState<MemberActivity | null>(null);
  const [activityLoading, setActivityLoading] = useState(false);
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

  useEffect(() => {
    if (!currentId) {
      setActivity(null);
      return;
    }
    let active = true;
    setActivityLoading(true);
    void fetchMemberActivity(currentId)
      .then((next) => {
        if (active) {
          setActivity(next);
          setError(null);
        }
      })
      .catch((caught: unknown) => {
        if (active) setError(caught instanceof Error ? caught.message : "Chargement impossible");
      })
      .finally(() => {
        if (active) setActivityLoading(false);
      });
    return () => {
      active = false;
    };
  }, [currentId]);

  const current = businesses.find((business) => business.id === currentId) ?? null;
  const chartData = activity ? [
    { label: "Conversations", value: activity.conversations },
    { label: "Réservations", value: activity.reservations },
    { label: "Commandes", value: activity.orders },
  ] : [];

  return (
    <div>
      <PageHeader
        title="Vue d’ensemble"
        description="Gérez votre profil, vos offres et les demandes de vos clients depuis un seul espace."
        actions={(
          <div className="flex flex-wrap gap-2">
            <Button asChild variant="outline"><Link to="/dashboard/medias"><Images className="h-4 w-4" />Médias</Link></Button>
            <Button asChild variant="outline"><Link to="/dashboard/whatsapp"><MessageCircle className="h-4 w-4" />Contact client</Link></Button>
            <Button asChild><Link to="/dashboard/onboarding"><Plus className="h-4 w-4" />Ajouter un établissement</Link></Button>
          </div>
        )}
      />
      {loading ? <Skeleton className="h-28 w-full" /> : null}
      {error ? <p className="mb-4 text-sm text-destructive" role="alert">{error}</p> : null}
      {!loading && businesses.length === 0 ? (
        <EmptyState title="Présentez votre premier établissement">
          <p>Créez sa fiche pour renseigner son activité, ses coordonnées et les informations que vos clients pourront consulter après approbation.</p>
          <Button asChild className="mt-5"><Link to="/dashboard/onboarding"><Plus className="h-4 w-4" />Créer la fiche</Link></Button>
        </EmptyState>
      ) : null}
      {current ? (
        <div className="grid gap-8">
          <Panel className="overflow-hidden p-0 sm:p-0">
            <div className="flex flex-col gap-5 bg-secondary/45 p-5 sm:p-6 lg:flex-row lg:items-center lg:justify-between">
              <div className="min-w-0">
                <p className="text-xs font-semibold uppercase tracking-[0.16em] text-muted-foreground">Établissement sélectionné</p>
                <label className="mt-2 grid max-w-full gap-1.5 text-sm font-medium">
                  <span className="sr-only">Choisir un établissement</span>
                  <select value={current.id} onChange={(event) => setCurrentId(event.target.value)} className="max-w-full rounded-lg border border-input bg-card px-3 py-2 text-lg font-semibold tracking-tight text-foreground shadow-sm sm:text-xl">
                    {businesses.map((business) => <option key={business.id} value={business.id}>{business.name}</option>)}
                  </select>
                </label>
                <p className="mt-2 flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-muted-foreground">
                  <span>{categoryLabels[current.category]}</span>
                  <span aria-hidden="true">·</span>
                  <MapPin className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>{current.city}{current.commune ? `, ${current.commune}` : ""}</span>
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-3">
                <StatusPill value={labelOf(approvalLabels, current.status)} />
                <Button asChild variant="outline"><Link to="/dashboard/onboarding" search={{ id: current.id }}>Modifier le profil</Link></Button>
              </div>
            </div>
            <div className={`flex items-start gap-3 border-t border-border/70 px-5 py-4 sm:px-6 ${isListedForCustomers(current) ? "bg-success-soft/30" : "bg-warning-soft/30"}`} role="status">
              <span className={`mt-0.5 grid h-8 w-8 shrink-0 place-items-center rounded-lg ${isListedForCustomers(current) ? "bg-success-soft text-success" : "bg-warning-soft text-warning"}`}>
                {isListedForCustomers(current) ? <Eye className="h-4 w-4" aria-hidden="true" /> : <EyeOff className="h-4 w-4" aria-hidden="true" />}
              </span>
              <div>
                <p className="text-sm font-medium text-foreground">{isListedForCustomers(current) ? "Visible dans le registre public" : "Fiche non visible par les clients"}</p>
                <p className="mt-0.5 text-sm leading-relaxed text-muted-foreground">
                  {isListedForCustomers(current)
                    ? "Les clients peuvent découvrir cet établissement."
                    : "Seuls les établissements actifs et approuvés apparaissent dans le registre et les réponses de l’assistant."}
                </p>
              </div>
            </div>
          </Panel>
          <section className="grid gap-4 xl:grid-cols-[minmax(0,1.35fr)_minmax(18rem,0.85fr)]" aria-labelledby="business-activity-heading">
            <Panel className="min-w-0 p-4 sm:p-5">
              <div className="mb-4">
                <p className="text-xs font-medium text-muted-foreground">Compteurs de cette fiche</p>
                <h2 id="business-activity-heading" className="mt-1 font-display text-lg font-semibold">Volumes enregistrés</h2>
              </div>
              {activityLoading ? (
                <Skeleton className="h-64 w-full rounded-xl" />
              ) : chartData.length ? (
                <div className="h-64 w-full" role="img" aria-label="Volumes enregistrés : conversations, réservations et commandes">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={chartData} margin={{ top: 8, right: 14, left: -14, bottom: 0 }}>
                      <CartesianGrid vertical={false} stroke="var(--border)" strokeDasharray="4 5" />
                      <XAxis dataKey="label" tickLine={false} axisLine={false} tick={{ fill: "var(--muted-foreground)", fontSize: 11 }} />
                      <YAxis allowDecimals={false} tickLine={false} axisLine={false} width={36} tick={{ fill: "var(--muted-foreground)", fontSize: 11 }} />
                      <Tooltip
                        formatter={(value) => [String(value), "Demandes enregistrées"]}
                        contentStyle={{ borderRadius: 14, borderColor: "var(--border)", background: "var(--card)", color: "var(--foreground)" }}
                      />
                      <Bar dataKey="value" fill="var(--primary)" radius={[7, 7, 0, 0]} maxBarSize={48} />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              ) : (
                <div className="grid h-64 place-items-center rounded-xl bg-muted/35 px-6 text-center text-sm text-muted-foreground">
                  Les données d’activité ne sont pas disponibles pour le moment.
                </div>
              )}
            </Panel>
            <Panel className="p-4 sm:p-5">
              <p className="text-xs font-medium text-muted-foreground">Demandes à suivre</p>
              <h2 className="mt-1 font-display text-lg font-semibold">Aujourd’hui et en cours</h2>
              <dl className="mt-4 divide-y divide-border/70">
                <ActivityLine label="Réservations aujourd’hui" value={activityLoading ? "…" : String(activity?.reservations_today ?? 0)} />
                <ActivityLine label="Réservations en attente" value={activityLoading ? "…" : String(activity?.reservations_pending ?? 0)} />
                <ActivityLine label="Commandes en cours" value={activityLoading ? "…" : String(activity?.orders_open ?? 0)} />
                <ActivityLine label="Taux de confirmation" value={activityLoading ? "…" : activity?.confirmation_rate == null ? "—" : `${Math.round(activity.confirmation_rate * 100)} %`} />
              </dl>
            </Panel>
          </section>
          <section aria-labelledby="business-management-heading">
            <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
              <div>
                <p className="text-xs font-semibold uppercase tracking-[0.16em] text-muted-foreground">Opérations</p>
                <h2 id="business-management-heading" className="mt-1 font-display text-2xl font-semibold tracking-tight">Gérer mon activité</h2>
              </div>
              <p className="max-w-md text-sm leading-relaxed text-muted-foreground">Les tarifs, prestations et disponibilités se règlent depuis les informations de votre établissement.</p>
            </div>
            <BusinessWorkspace businessId={current.id} category={current.category} timezone={current.timezone} />
          </section>
        </div>
      ) : null}
    </div>
  );
}

function ActivityLine({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-center justify-between gap-4 py-3">
      <dt className="text-sm text-muted-foreground">{label}</dt>
      <dd className="font-display text-lg font-semibold tabular-nums">{value}</dd>
    </div>
  );
}
