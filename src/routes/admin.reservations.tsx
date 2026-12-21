import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { PageHeader, Panel, StatusPill, fieldClass } from "@/components/nexora/ui";
import { Button } from "@/components/ui/button";
import { fetchAdminReservations, type ReservationRow } from "@/lib/nexora/workspace-api";
import { bookingLabels, bookingStatusLabel, categoryLabels, displayWhatsAppContact, labelOf } from "@/lib/nexora/labels";
import { useSession } from "@/lib/supabase/session";
import type { Category } from "@/lib/nexora/types";

export const Route = createFileRoute("/admin/reservations")({ component: ReservationsPage });

const kinds: Record<string, string> = { table: "Restaurant", hotel: "Hôtel", apartment: "Logement", beauty: "Salon" };

function blank(value?: string | null) {
  return (value ?? "").trim() || "Non renseigné";
}

function ReservationsPage() {
  const { access } = useSession();
  const [rows, setRows] = useState<ReservationRow[]>([]);
  const [query, setQuery] = useState("");
  const [status, setStatus] = useState("");
  const [kind, setKind] = useState("");
  const [city, setCity] = useState("");
  const [category, setCategory] = useState("");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [offset, setOffset] = useState(0);
  const [error, setError] = useState<string | null>(null);

  async function load(nextOffset: number) {
    setRows(await fetchAdminReservations(query, status, kind, nextOffset, {
      city, category, from: from || undefined, to: to || undefined,
    }));
    setOffset(nextOffset);
  }

  useEffect(() => {
    if (!access?.isAdmin) return;
    void load(0).catch((caught: unknown) => setError(caught instanceof Error ? caught.message : "Chargement impossible"));
  }, [access?.isAdmin]);

  if (!access?.isAdmin) return <p className="text-sm text-muted-foreground">Accès réservé à l'administration.</p>;

  return (
    <div>
      <PageHeader title="Réservations" description="Vue plateforme de toutes les réservations. La confirmation reste à l'établissement." />
      <form
        className="mb-4 grid gap-3 md:grid-cols-4 xl:grid-cols-8"
        onSubmit={(event) => {
          event.preventDefault();
          void load(0).catch((caught: unknown) => setError(caught instanceof Error ? caught.message : "Recherche impossible"));
        }}
      >
        <input className={fieldClass} value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Client, établissement, réf., téléphone" aria-label="Recherche" />
        <select className={fieldClass} value={kind} onChange={(event) => setKind(event.target.value)} aria-label="Type">
          <option value="">Tous les types</option>
          {Object.entries(kinds).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
        </select>
        <select className={fieldClass} value={status} onChange={(event) => setStatus(event.target.value)} aria-label="Statut">
          <option value="">Tous les statuts</option>
          {Object.entries(bookingLabels).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
        </select>
        <select className={fieldClass} value={category} onChange={(event) => setCategory(event.target.value)} aria-label="Catégorie">
          <option value="">Toutes catégories</option>
          {(Object.keys(categoryLabels) as Category[]).map((key) => <option key={key} value={key}>{categoryLabels[key]}</option>)}
        </select>
        <input className={fieldClass} value={city} onChange={(event) => setCity(event.target.value)} placeholder="Ville" aria-label="Ville" />
        <input type="date" className={fieldClass} value={from} onChange={(event) => setFrom(event.target.value)} aria-label="Du" />
        <input type="date" className={fieldClass} value={to} onChange={(event) => setTo(event.target.value)} aria-label="Au" />
        <Button type="submit">Filtrer</Button>
      </form>
      {error ? <p className="mb-4 text-sm text-destructive">{error}</p> : null}
      <Panel className="overflow-x-auto">
        {rows.length === 0 ? <p className="text-sm text-muted-foreground">Aucune réservation enregistrée.</p> : (
          <table className="w-full min-w-[1000px] text-sm">
            <thead>
              <tr>
                {["Réf.", "Type", "Client", "WhatsApp", "Établissement", "Ville", "Date / heure", "Pers.", "Demandes", "Statut"].map((header) => (
                  <th key={header} className="py-2 pr-3 text-left text-xs font-medium uppercase tracking-wide text-muted-foreground">{header}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => {
                const wa = displayWhatsAppContact(row.customer_phone, row.customer_wa_id);
                return (
                  <tr key={row.id} className="border-t border-border">
                    <td className="py-3 pr-3 font-medium">{blank(row.reference)}</td>
                    <td className="py-3 pr-3">{kinds[row.kind] ?? row.kind}</td>
                    <td className="py-3 pr-3">{row.customer_name}</td>
                    <td className="py-3 pr-3 text-xs">{wa.label}</td>
                    <td className="py-3 pr-3">{row.business_name}</td>
                    <td className="py-3 pr-3">{blank(row.city)}</td>
                    <td className="py-3 pr-3">{blank(row.moment)}</td>
                    <td className="py-3 pr-3">{row.guests ?? "—"}</td>
                    <td className="py-3 pr-3 text-xs">{blank(row.special_requests || row.occasion || row.notes)}</td>
                    <td className="py-3 pr-3"><StatusPill value={bookingStatusLabel(row.status, row.viewed_at)} /></td>
                  </tr>
                );
              })}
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
