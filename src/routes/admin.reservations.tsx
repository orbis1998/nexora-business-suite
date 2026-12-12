import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { PageHeader, Panel, StatusPill, fieldClass } from "@/components/nexora/ui";
import { Button } from "@/components/ui/button";
import { fetchAdminReservations, type ReservationRow } from "@/lib/nexora/workspace-api";
import { bookingLabels, labelOf } from "@/lib/nexora/labels";
import { useSession } from "@/lib/supabase/session";

export const Route = createFileRoute("/admin/reservations")({ component: ReservationsPage });

const kinds: Record<string, string> = { table: "Restaurant", hotel: "Hôtel", apartment: "Logement", beauty: "Salon" };

function ReservationsPage() {
  const { access } = useSession();
  const [rows, setRows] = useState<ReservationRow[]>([]);
  const [query, setQuery] = useState("");
  const [status, setStatus] = useState("");
  const [kind, setKind] = useState("");
  const [offset, setOffset] = useState(0);
  const [error, setError] = useState<string | null>(null);

  async function load(nextOffset: number) {
    setRows(await fetchAdminReservations(query, status, kind, nextOffset));
    setOffset(nextOffset);
  }

  useEffect(() => {
    if (!access?.isAdmin) return;
    void load(0).catch((caught: unknown) => setError(caught instanceof Error ? caught.message : "Chargement impossible"));
  }, [access?.isAdmin]);

  if (!access?.isAdmin) return <p className="text-sm text-muted-foreground">Accès réservé à l'administration.</p>;

  return (
    <div>
      <PageHeader title="Réservations" description="Lecture centrale. La confirmation reste à l'établissement : le serveur y contrôle la disponibilité." />
      <form className="mb-4 grid gap-3 md:grid-cols-4" onSubmit={(event) => { event.preventDefault(); void load(0).catch((caught: unknown) => setError(caught instanceof Error ? caught.message : "Recherche impossible")); }}>
        <input className={fieldClass} value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Client ou établissement" aria-label="Recherche" />
        <select className={fieldClass} value={kind} onChange={(event) => setKind(event.target.value)} aria-label="Type">
          <option value="">Tous les types</option>
          {Object.entries(kinds).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
        </select>
        <select className={fieldClass} value={status} onChange={(event) => setStatus(event.target.value)} aria-label="Statut">
          <option value="">Tous les statuts</option>
          {Object.entries(bookingLabels).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
        </select>
        <Button type="submit">Filtrer</Button>
      </form>
      {error ? <p className="mb-4 text-sm text-destructive">{error}</p> : null}
      <Panel className="overflow-x-auto">
        {rows.length === 0 ? <p className="text-sm text-muted-foreground">Aucune réservation enregistrée.</p> : (
          <table className="w-full text-sm">
            <thead><tr>{["Type", "Client", "Établissement", "Moment", "Détail", "Statut"].map((header) => <th key={header} className="py-2 pr-3 text-left text-xs font-medium uppercase tracking-wide text-muted-foreground">{header}</th>)}</tr></thead>
            <tbody>
              {rows.map((row) => (
                <tr key={row.id} className="border-t border-border">
                  <td className="py-3 pr-3">{kinds[row.kind] ?? row.kind}</td>
                  <td className="py-3 pr-3">{row.customer_name}</td>
                  <td className="py-3 pr-3">{row.business_name}</td>
                  <td className="py-3 pr-3">{row.moment}</td>
                  <td className="py-3 pr-3">{row.detail}</td>
                  <td className="py-3 pr-3"><StatusPill value={labelOf(bookingLabels, row.status)} /></td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        <div className="mt-4 flex gap-2">
          <Button type="button" variant="outline" disabled={offset === 0} onClick={() => void load(Math.max(0, offset - 40))}>Précédent</Button>
          <Button type="button" variant="outline" disabled={rows.length < 40} onClick={() => void load(offset + 40)}>Suivant</Button>
        </div>
      </Panel>
    </div>
  );
}
