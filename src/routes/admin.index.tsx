import { createFileRoute, Link } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { PageHeader, Panel, StatusPill } from "@/components/nexora/ui";
import { Button } from "@/components/ui/button";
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
  const maxDay = Math.max(1, ...(overview?.days ?? []).map((day) => Number(day.count)));

  return (
    <div>
      <PageHeader
        title="Centre de contrôle"
        description="Chiffres lus dans NEXORA. Aucune série n'est inventée."
        actions={(
          <select className="rounded-md border border-input bg-background px-3 py-2 text-sm" value={days} onChange={(event) => setDays(Number(event.target.value))} aria-label="Période">
            <option value={7}>7 jours</option>
            <option value={14}>14 jours</option>
            <option value={30}>30 jours</option>
          </select>
        )}
      />
      <div className="mb-6 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Metric label="Établissements" value={loading ? "…" : String(overview?.businesses ?? businesses.length)} />
        <Metric label="Actifs et approuvés" value={loading ? "…" : String(overview?.active_businesses ?? 0)} />
        <Metric label="Clients" value={loading ? "…" : String(overview?.customers ?? 0)} />
        <Metric label="Conversations" value={loading ? "…" : String(overview?.conversations ?? 0)} />
        <Metric label="Aujourd'hui" value={loading ? "…" : String(overview?.conversations_today ?? 0)} />
        <Metric label="Traitées par l'IA" value={loading ? "…" : String(overview?.ai_conversations ?? 0)} />
        <Metric label="Traitées par un opérateur" value={loading ? "…" : String(overview?.human_conversations ?? 0)} />
        <Metric label="Réservations" value={loading ? "…" : String(overview?.reservations ?? 0)} />
        <Metric label="Commandes" value={loading ? "…" : String(overview?.orders ?? 0)} />
        <Metric label="Sans résultat" value={loading ? "…" : String(overview?.unmatched ?? 0)} />
        <Metric label="Jetons IA enregistrés" value={loading ? "…" : String(overview?.tokens ?? 0)} />
        <Metric label="Réservations / conversations" value={loading ? "…" : overview?.conversion == null ? "—" : `${Math.round(Number(overview.conversion) * 100)} %`} />
        <Metric label="En validation" value={loading ? "…" : String(center?.pending ?? pending)} />
        <Metric label="Refusés" value={loading ? "…" : String(center?.refused ?? 0)} />
        <Metric label="Réservations en attente" value={loading ? "…" : String(center?.reservation_pending ?? 0)} />
        <Metric label="Réservations confirmées" value={loading ? "…" : String(center?.reservation_confirmed ?? 0)} />
        <Metric label="Réservations annulées" value={loading ? "…" : String(center?.reservation_cancelled ?? 0)} />
        <Metric label="Commandes reçues" value={loading ? "…" : String(center?.orders_received ?? 0)} />
        <Metric label="Commandes en cours" value={loading ? "…" : String(center?.orders_open ?? 0)} />
        <Metric label="Commandes terminées" value={loading ? "…" : String(center?.orders_done ?? 0)} />
        <Metric label="Revenus enregistrés" value={loading ? "…" : center?.revenue_cents == null ? "Aucun" : String(center.revenue_cents)} />
      </div>
      <Panel className="mb-6">
        <h2 className="font-semibold">Répartition par catégorie</h2>
        {Object.keys(center?.categories ?? {}).length === 0 ? <p className="mt-3 text-sm text-muted-foreground">Aucun établissement enregistré.</p> : (
          <ul className="mt-3 grid gap-2 sm:grid-cols-2">
            {Object.entries(center?.categories ?? {}).map(([key, count]) => (
              <li key={key} className="flex items-center justify-between text-sm"><span>{categoryLabels[key as Category] ?? key}</span><span className="font-medium">{count}</span></li>
            ))}
          </ul>
        )}
      </Panel>
      <Panel className="mb-6">
        <h2 className="font-semibold">Conversations sur 14 jours</h2>
        <div className="mt-4 flex h-28 items-end gap-1">
          {(overview?.days ?? []).map((day) => (
            <div key={day.day} className="flex min-w-0 flex-1 flex-col items-center gap-1">
              <div className="w-full rounded-sm bg-primary" style={{ height: `${Math.max(4, (Number(day.count) / maxDay) * 96)}px` }} />
              <span className="text-[10px] text-muted-foreground">{Number(day.count)}</span>
            </div>
          ))}
        </div>
        {!loading && (overview?.conversations ?? 0) === 0 ? <p className="mt-3 text-sm text-muted-foreground">Aucune conversation enregistrée sur la période.</p> : null}
      </Panel>
      <div className="mb-6 grid gap-4 sm:grid-cols-3">
        <Metric label="En validation" value={loading ? "…" : String(pending)} />
        <Metric label="Approuvés" value={loading ? "…" : String(businesses.filter((business) => business.status === "approved").length)} />
        <Metric label="Suspendus" value={loading ? "…" : String(businesses.filter((business) => business.status === "suspended").length)} />
      </div>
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
    <Panel>
      <p className="text-sm text-muted-foreground">{label}</p>
      <p className="mt-2 text-2xl font-semibold tracking-tight">{value}</p>
    </Panel>
  );
}

function formatWhen(value: string) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "—";
  return new Intl.DateTimeFormat("fr-FR", { dateStyle: "medium" }).format(date);
}
