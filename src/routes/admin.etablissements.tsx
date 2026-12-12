import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { PageHeader, Panel, StatusPill, fieldClass } from "@/components/nexora/ui";
import { Button } from "@/components/ui/button";
import { callRpc, fetchBusinessRegister, type RegisterRow } from "@/lib/nexora/workspace-api";
import { approvalLabels, categoryLabels, labelOf } from "@/lib/nexora/labels";
import { useSession } from "@/lib/supabase/session";

export const Route = createFileRoute("/admin/etablissements")({ component: EstablishmentsPage });

function EstablishmentsPage() {
  const { access } = useSession();
  const [rows, setRows] = useState<RegisterRow[]>([]);
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState("");
  const [status, setStatus] = useState("");
  const [city, setCity] = useState("");
  const [reasonFor, setReasonFor] = useState<string | null>(null);
  const [reason, setReason] = useState("");
  const [error, setError] = useState<string | null>(null);

  async function reload() {
    setRows(await fetchBusinessRegister(query, category, status, city));
  }

  useEffect(() => {
    if (!access?.isAdmin) return;
    void reload().catch((caught: unknown) => setError(caught instanceof Error ? caught.message : "Chargement impossible"));
  }, [access?.isAdmin]);

  async function act(action: () => Promise<void>, success: string) {
    try {
      await action();
      toast.success(success);
      await reload();
    } catch (caught) {
      toast.error(caught instanceof Error ? caught.message : "Action impossible");
    }
  }

  if (!access?.isAdmin) return <p className="text-sm text-muted-foreground">Accès réservé à l'administration.</p>;

  return (
    <div>
      <PageHeader title="Établissements" description="Registre réel. Une suppression est refusée dès qu'une demande ou une conversation existe." />
      <form className="mb-4 grid gap-3 md:grid-cols-5" onSubmit={(event) => { event.preventDefault(); void reload().catch((caught: unknown) => setError(caught instanceof Error ? caught.message : "Recherche impossible")); }}>
        <input className={fieldClass} value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Nom ou email" aria-label="Recherche" />
        <select className={fieldClass} value={category} onChange={(event) => setCategory(event.target.value)} aria-label="Catégorie">
          <option value="">Toutes les catégories</option>
          {Object.entries(categoryLabels).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
        </select>
        <select className={fieldClass} value={status} onChange={(event) => setStatus(event.target.value)} aria-label="Statut">
          <option value="">Tous les statuts</option>
          <option value="pending">En validation</option>
          <option value="approved">Approuvé</option>
          <option value="suspended">Suspendu</option>
          <option value="refused">Refusé</option>
        </select>
        <input className={fieldClass} value={city} onChange={(event) => setCity(event.target.value)} placeholder="Ville" aria-label="Ville" />
        <Button type="submit">Filtrer</Button>
      </form>
      {error ? <p className="mb-4 text-sm text-destructive">{error}</p> : null}
      <Panel className="overflow-x-auto">
        {rows.length === 0 ? <p className="text-sm text-muted-foreground">Aucun établissement ne correspond.</p> : (
          <table className="w-full text-sm">
            <thead>
              <tr>{["Établissement", "Catégorie", "Ville", "Formule", "Demandes", "Statut", "Actions"].map((header) => <th key={header} className="py-2 pr-3 text-left text-xs font-medium uppercase tracking-wide text-muted-foreground">{header}</th>)}</tr>
            </thead>
            <tbody>
              {rows.map((row) => (
                <tr key={row.id} className="border-t border-border align-top">
                  <td className="py-3 pr-3">
                    <p className="font-medium">{row.name}</p>
                    <p className="text-xs text-muted-foreground">{row.owner_email || "—"} · {row.phone || "sans téléphone"}</p>
                    {row.review_note ? <p className="mt-1 text-xs text-muted-foreground">{row.review_note}</p> : null}
                  </td>
                  <td className="py-3 pr-3">{categoryLabels[row.category as keyof typeof categoryLabels] ?? row.category}</td>
                  <td className="py-3 pr-3">{row.city || "—"}</td>
                  <td className="py-3 pr-3">{row.plan_code || "Aucune"}</td>
                  <td className="py-3 pr-3">{row.reservations} rés. · {row.orders} cmd.</td>
                  <td className="py-3 pr-3"><StatusPill value={row.review_kind === "refused" ? "Refusé" : labelOf(approvalLabels, row.status)} /></td>
                  <td className="py-3 pr-3">
                    <div className="flex flex-wrap gap-2">
                      <button type="button" className="text-xs font-medium text-primary underline" onClick={() => void act(() => callRpc("set_business_approval", { p_business_id: row.id, p_status: "approved", p_active: true }), "Établissement approuvé")}>Approuver</button>
                      <button type="button" className="text-xs font-medium underline" onClick={() => void act(() => callRpc("set_business_approval", { p_business_id: row.id, p_status: "suspended", p_active: false }), "Établissement suspendu")}>Suspendre</button>
                      <button type="button" className="text-xs font-medium text-destructive underline" onClick={() => { setReasonFor(row.id); setReason(""); }}>Refuser</button>
                      <button type="button" className="text-xs font-medium text-destructive underline" onClick={() => { if (window.confirm(`Supprimer ${row.name} ?`)) void act(() => callRpc("admin_delete_business", { p_business_id: row.id }), "Établissement supprimé"); }}>Supprimer</button>
                    </div>
                    {reasonFor === row.id ? (
                      <form className="mt-2 grid gap-2" onSubmit={(event) => { event.preventDefault(); void act(async () => { await callRpc("admin_refuse_business", { p_business_id: row.id, p_reason: reason }); setReasonFor(null); }, "Refus enregistré"); }}>
                        <input className={fieldClass} value={reason} onChange={(event) => setReason(event.target.value)} placeholder="Motif du refus" required minLength={3} />
                        <Button type="submit" size="sm">Enregistrer le refus</Button>
                      </form>
                    ) : null}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Panel>
    </div>
  );
}
