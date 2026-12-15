import { createFileRoute, Link } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { PageHeader, Panel, StatusPill } from "@/components/nexora/ui";
import { Button } from "@/components/ui/button";
import { Area, AreaChart, Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { callRpc, fetchAdminBusinesses, fetchPlatformOverview, type AdminBusiness, type PlatformOverview } from "@/lib/nexora/api";
import { fetchControlCenter, type ControlCenter } from "@/lib/nexora/workspace-api";
import { approvalLabels, categoryLabels, labelOf } from "@/lib/nexora/labels";
import type { Category } from "@/lib/nexora/types";
import { useSession } from "@/lib/supabase/session";

export const Route = createFileRoute("/admin/")({ component: AdminBoard });

function AdminBoard() {
  const { access, refreshAccess } = useSession();
  const [businesses, setBusinesses] = useState<AdminBusiness[]>([]);
  const [overview, setOverview] = useState<PlatformOverview | null>(null);
  const [center, setCenter] = useState<ControlCenter | null>(null);
  const [days, setDays] = useState(14);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  async function reload() {
    const [nextBusinesses, nextOverview, nextCenter] = await Promise.all([
      fetchAdminBusinesses(),
      fetchPlatformOverview(),
      fetchControlCenter(days).catch(() => null),
    ]);
    setBusinesses(nextBusinesses);
    setOverview(nextOverview);
    setCenter(nextCenter);
  }

  useEffect(() => {
    if (!access?.isAdmin) {
      setLoading(false);
      return;
    }
    let active = true;
    setLoading(true);
    void reload()
      .catch((caught: unknown) => {
        if (active) setError(caught instanceof Error ? caught.message : "Chargement impossible");
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [access?.isAdmin, days]);

  async function claim() {
    try {
      await callRpc("claim_first_admin", {});
      await refreshAccess();
      toast.success("Accès administrateur ouvert");
    } catch (caught) {
      toast.error(caught instanceof Error ? caught.message : "Action impossible");
    }
  }

  async function decide(id: string, status: "approved" | "suspended", active: boolean) {
    try {
      await callRpc("set_business_approval", { p_business_id: id, p_status: status, p_active: active });
      toast.success("Statut mis à jour");
      await reload();
    } catch (caught) {
      toast.error(caught instanceof Error ? caught.message : "Action impossible");
    }
  }

  if (!access) return <p className="text-sm text-muted-foreground">Chargement du tableau de bord…</p>;

  if (!access.isAdmin && access.claimOpen) {
    return (
      <div className="mx-auto max-w-2xl">
        <PageHeader title="Tableau de bord" description="Cet écran est l'accès administrateur. Il affiche les établissements enregistrés, leur statut et leurs contacts." />
        <Panel>
          <h2 className="text-lg font-semibold">Ouvrir l'accès administrateur</h2>
          <p className="mt-2 text-sm text-muted-foreground">Aucun administrateur n'existe encore. Confirme cet accès avec le compte actuel pour voir le registre de la plateforme.</p>
          <Button className="mt-4" onClick={() => void claim()}>Ouvrir l'accès</Button>
        </Panel>
      </div>
    );
  }

  if (!access.isAdmin) {
    return (
      <Panel className="max-w-xl">
        <h1 className="text-xl font-semibold">Accès réservé à l'administration</h1>
        <p className="mt-2 text-sm text-muted-foreground">Ce compte gère son établissement. Le tableau de bord plateforme est déjà attribué.</p>
        <Button asChild className="mt-4"><Link to="/dashboard">Mon établissement</Link></Button>
      </Panel>
    );
  }

  const pending = businesses.filter((business) => business.status === "pending").length;
  const conversationDays = center?.days ?? [];
  const categoryData = Object.entries(center?.categories ?? {})
    .map(([key, count]) => ({ name: categoryLabels[key as Category] ?? key, count: Number(count) }))
    .sort((left, right) => right.count - left.count);
  const secondaryMetrics: [string, string][] = [
    ["Clients", String(overview?.customers ?? 0)],
    ["Demandes aujourd’hui", String(overview?.conversations_today ?? 0)],
    ["Traitées par l’IA", String(overview?.ai_conversations ?? 0)],
    ["Traitées par un opérateur", String(overview?.human_conversations ?? 0)],
    ["Réservations", String(overview?.reservations ?? 0)],
    ["Commandes", String(overview?.orders ?? 0)],
    ["Demandes sans résultat", String(overview?.unmatched ?? 0)],
    ["Jetons IA enregistrés", String(overview?.tokens ?? 0)],
  ];

  return (
    <div>
      <PageHeader
        title="Centre de contrôle"
        description="Vue d’ensemble des établissements, échanges et demandes enregistrés."
        actions={(
          <select className="min-h-10 rounded-xl border border-input bg-card px-3 text-sm font-medium shadow-sm" value={days} onChange={(event) => setDays(Number(event.target.value))} aria-label="Période">
            <option value={7}>7 jours</option>
            <option value={14}>14 jours</option>
            <option value={30}>30 jours</option>
          </select>
        )}
      />
      <div className="mb-6 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <Metric label="Établissements" value={loading ? "…" : String(overview?.businesses ?? businesses.length)} />
        <Metric label="Actifs et approuvés" value={loading ? "…" : String(overview?.active_businesses ?? 0)} />
        <Metric label="Conversations" value={loading ? "…" : String(overview?.conversations ?? 0)} />
        <Metric label="Réservations / conversations" value={loading ? "…" : overview?.conversion == null ? "—" : `${Math.round(Number(overview.conversion) * 100)} %`} />
      </div>
      <div className="mb-6 grid gap-4 xl:grid-cols-[minmax(0,1.5fr)_minmax(18rem,0.85fr)]">
        <Panel className="min-w-0 p-4 sm:p-5">
          <div className="mb-4 flex flex-wrap items-end justify-between gap-2">
            <div>
              <p className="text-xs font-medium text-muted-foreground">Tendance enregistrée</p>
              <h2 className="mt-1 font-display text-lg font-semibold">Conversations</h2>
            </div>
            <p className="text-xs text-muted-foreground">Sur les {days} derniers jours</p>
          </div>
          {conversationDays.length ? (
            <div className="h-64 w-full" role="img" aria-label={`Conversations enregistrées sur les ${days} derniers jours`}>
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={conversationDays} margin={{ top: 8, right: 8, left: -18, bottom: 0 }}>
                  <defs>
                    <linearGradient id="conversationFill" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="0%" stopColor="var(--primary)" stopOpacity={0.22} />
                      <stop offset="95%" stopColor="var(--primary)" stopOpacity={0.01} />
                    </linearGradient>
                  </defs>
                  <CartesianGrid vertical={false} stroke="var(--border)" strokeDasharray="4 5" />
                  <XAxis dataKey="day" tickFormatter={formatChartDay} tickLine={false} axisLine={false} minTickGap={24} tick={{ fill: "var(--muted-foreground)", fontSize: 11 }} />
                  <YAxis allowDecimals={false} tickLine={false} axisLine={false} width={36} tick={{ fill: "var(--muted-foreground)", fontSize: 11 }} />
                  <Tooltip
                    labelFormatter={(value) => formatChartDate(String(value))}
                    formatter={(value) => [String(value), "Conversations"]}
                    contentStyle={{ borderRadius: 14, borderColor: "var(--border)", background: "var(--card)", color: "var(--foreground)" }}
                  />
                  <Area type="monotone" dataKey="count" stroke="var(--primary)" strokeWidth={2.5} fill="url(#conversationFill)" activeDot={{ r: 5, fill: "var(--primary)", stroke: "var(--card)", strokeWidth: 2 }} />
                </AreaChart>
              </ResponsiveContainer>
            </div>
          ) : (
            <div className="grid h-64 place-items-center rounded-xl bg-muted/35 px-6 text-center text-sm text-muted-foreground">
              {loading ? "Lecture des données…" : "La série de conversations n’est pas disponible pour cette période."}
            </div>
          )}
        </Panel>
        <Panel className="min-w-0 p-4 sm:p-5">
          <p className="text-xs font-medium text-muted-foreground">Registre NEXORA</p>
          <h2 className="mt-1 font-display text-lg font-semibold">Établissements par activité</h2>
          {categoryData.length ? (
            <div className="mt-4 h-64 w-full" role="img" aria-label="Nombre d’établissements par catégorie">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={categoryData} layout="vertical" margin={{ top: 2, right: 8, left: 4, bottom: 2 }}>
                  <CartesianGrid horizontal={false} stroke="var(--border)" strokeDasharray="4 5" />
                  <XAxis type="number" allowDecimals={false} tickLine={false} axisLine={false} tick={{ fill: "var(--muted-foreground)", fontSize: 11 }} />
                  <YAxis type="category" dataKey="name" width={104} tickLine={false} axisLine={false} tick={{ fill: "var(--muted-foreground)", fontSize: 11 }} />
                  <Tooltip
                    formatter={(value) => [String(value), "Établissements"]}
                    contentStyle={{ borderRadius: 14, borderColor: "var(--border)", background: "var(--card)", color: "var(--foreground)" }}
                  />
                  <Bar dataKey="count" fill="var(--whatsapp)" radius={[0, 7, 7, 0]} maxBarSize={22} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          ) : (
            <div className="mt-4 grid h-64 place-items-center rounded-xl bg-muted/35 px-6 text-center text-sm text-muted-foreground">
              {loading ? "Lecture des données…" : "Aucun établissement enregistré."}
            </div>
          )}
        </Panel>
      </div>
      <section className="mb-6" aria-labelledby="activity-overview-title">
        <div className="mb-3 flex items-end justify-between gap-4">
          <div>
            <p className="text-xs font-medium text-muted-foreground">Suivi opérationnel</p>
            <h2 id="activity-overview-title" className="mt-1 font-display text-lg font-semibold">Activité de la plateforme</h2>
          </div>
        </div>
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          {secondaryMetrics.map(([label, value]) => <Metric key={label} label={label} value={loading ? "…" : value} />)}
          <Metric label="À valider" value={loading ? "…" : String(center?.pending ?? pending)} />
          <Metric label="Refusés" value={loading ? "…" : String(center?.refused ?? 0)} />
          <Metric label="Réservations en attente" value={loading ? "…" : String(center?.reservation_pending ?? 0)} />
          <Metric label="Réservations confirmées" value={loading ? "…" : String(center?.reservation_confirmed ?? 0)} />
          <Metric label="Réservations annulées" value={loading ? "…" : String(center?.reservation_cancelled ?? 0)} />
          <Metric label="Commandes reçues" value={loading ? "…" : String(center?.orders_received ?? 0)} />
          <Metric label="Commandes en cours" value={loading ? "…" : String(center?.orders_open ?? 0)} />
          <Metric label="Commandes terminées" value={loading ? "…" : String(center?.orders_done ?? 0)} />
          <Metric label="Revenus enregistrés" value={loading ? "…" : center?.revenue_cents == null ? "Aucun" : String(center.revenue_cents)} />
        </div>
      </section>
      {error ? <p className="mb-4 text-sm text-destructive">{error}</p> : null}
      <Panel className="overflow-x-auto">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <h2 className="font-semibold">Établissements</h2>
          <Button asChild variant="outline"><Link to="/admin/conversations">Ouvrir les conversations</Link></Button>
        </div>
        <table className="w-full text-sm">
          <thead>
            <tr>
              {["Établissement", "Catégorie", "Ville", "Propriétaire", "Téléphone", "Créé le", "Statut", "Décision"].map((header) => (
                <th key={header} className="py-2 pr-3 text-left text-xs font-medium uppercase tracking-wide text-muted-foreground">{header}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {loading ? (
              <tr><td className="py-4 text-muted-foreground" colSpan={8}>Chargement du registre…</td></tr>
            ) : businesses.length === 0 ? (
              <tr><td className="py-4 text-muted-foreground" colSpan={8}>Aucun établissement enregistré pour le moment.</td></tr>
            ) : businesses.map((business) => (
              <tr key={business.id} className="border-t border-border hover:bg-muted/40">
                <td className="py-3 pr-3 font-medium">{business.name}</td>
                <td className="py-3 pr-3">{categoryLabels[business.category as Category] ?? business.category}</td>
                <td className="py-3 pr-3">{business.city || "—"}</td>
                <td className="py-3 pr-3">{business.owner_email || "—"}</td>
                <td className="py-3 pr-3">{business.phone || "—"}</td>
                <td className="py-3 pr-3">{formatWhen(business.created_at)}</td>
                <td className="py-3 pr-3"><StatusPill value={labelOf(approvalLabels, business.status)} /></td>
                <td className="py-3 pr-3">
                  <div className="flex flex-wrap gap-2">
                    <button type="button" className="text-xs font-medium text-primary underline" onClick={() => void decide(business.id, "approved", true)}>Approuver</button>
                    <button type="button" className="text-xs font-medium text-destructive underline" onClick={() => void decide(business.id, "suspended", false)}>Suspendre</button>
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </Panel>
    </div>
  );
}

function Metric({ label, value }: { label: string; value: string }) {
  return (
    <Panel className="border-border/70 bg-card p-4 sm:p-5">
      <p className="text-[0.8rem] font-medium text-muted-foreground">{label}</p>
      <p className="mt-2 font-display text-2xl font-semibold tracking-tight tabular-nums">{value}</p>
    </Panel>
  );
}

function formatChartDay(value: string) {
  const date = new Date(`${value}T12:00:00`);
  return Number.isNaN(date.getTime()) ? value : new Intl.DateTimeFormat("fr-FR", { day: "numeric" }).format(date);
}

function formatChartDate(value: string) {
  const date = new Date(`${value}T12:00:00`);
  return Number.isNaN(date.getTime()) ? value : new Intl.DateTimeFormat("fr-FR", { weekday: "short", day: "numeric", month: "short" }).format(date);
}

function formatWhen(value: string) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "—";
  return new Intl.DateTimeFormat("fr-FR", { dateStyle: "medium" }).format(date);
}
