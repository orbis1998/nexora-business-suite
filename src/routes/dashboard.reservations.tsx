import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { PageHeader, Panel, StatusPill, fieldClass } from "@/components/nexora/ui";
import { Button } from "@/components/ui/button";
import { fetchMyBusinesses, type BusinessSummary } from "@/lib/nexora/api";
import { bookingLabels, labelOf } from "@/lib/nexora/labels";
import { callRpc, fetchMemberReservations, type ReservationRow } from "@/lib/nexora/workspace-api";
import { useSession } from "@/lib/supabase/session";

export const Route = createFileRoute("/dashboard/reservations")({ component: ReservationsPage });

const kinds: Record<string, string> = { table: "Restaurant", hotel: "Hôtel", apartment: "Logement", beauty: "Salon" };
const statusFunctions: Record<string, string> = {
  table: "set_table_reservation_status",
  hotel: "set_hotel_stay_status",
  apartment: "set_listing_stay_status",
  beauty: "set_appointment_status",
};

function ReservationsPage() {
  const { session } = useSession();
  const [businesses, setBusinesses] = useState<BusinessSummary[]>([]);
  const [businessId, setBusinessId] = useState("");
  const [rows, setRows] = useState<ReservationRow[]>([]);
  const [status, setStatus] = useState("");
  const [offset, setOffset] = useState(0);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!session) return;
    let active = true;
    void fetchMyBusinesses().then((items) => {
      if (!active) return;
      setBusinesses(items);
      setBusinessId((current) => current || items[0]?.id || "");
    }).catch((caught: unknown) => {
      if (active) setError(caught instanceof Error ? caught.message : "Chargement impossible");
    });
    return () => { active = false; };
  }, [session]);

  useEffect(() => {
    if (!businessId) return;
    let active = true;
    setLoading(true);
    setError(null);
    void fetchMemberReservations(businessId, status, offset).then((items) => {
      if (active) setRows(items);
    }).catch((caught: unknown) => {
      if (active) setError(caught instanceof Error ? caught.message : "Chargement impossible");
    }).finally(() => {
      if (active) setLoading(false);
    });
    return () => { active = false; };
  }, [businessId, status, offset]);

  async function changeStatus(row: ReservationRow, nextStatus: "confirmed" | "cancelled") {
    const fn = statusFunctions[row.kind];
    if (!fn) return;
    try {
      await callRpc(fn, { p_id: row.id, p_status: nextStatus });
      toast.success(nextStatus === "confirmed" ? "Réservation confirmée" : "Réservation annulée");
      setRows(await fetchMemberReservations(businessId, status, offset));
    } catch (caught) {
      toast.error(caught instanceof Error ? caught.message : "Mise à jour impossible");
    }
  }

  return (
    <div>
      <PageHeader title="Réservations" description="Demandes adressées à vos établissements. Confirmez-les après vérification de votre planning." />
      <div className="mb-4 flex flex-wrap gap-3">
        {businesses.length > 1 ? (
          <label className="grid gap-1 text-sm">
            <span>Établissement</span>
            <select className={fieldClass} value={businessId} onChange={(event) => { setBusinessId(event.target.value); setOffset(0); }}>
              {businesses.map((business) => <option key={business.id} value={business.id}>{business.name}</option>)}
            </select>
          </label>
        ) : null}
        <label className="grid gap-1 text-sm">
          <span>Statut</span>
          <select className={fieldClass} value={status} onChange={(event) => { setStatus(event.target.value); setOffset(0); }} aria-label="Filtrer par statut">
            <option value="">Tous les statuts</option>
            {Object.entries(bookingLabels).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
          </select>
        </label>
      </div>
      {error ? <p className="mb-4 text-sm text-destructive">{error}</p> : null}
      <Panel className="overflow-x-auto">
        {loading ? <p className="text-sm text-muted-foreground">Chargement des demandes…</p> : rows.length === 0 ? <p className="text-sm text-muted-foreground">Aucune réservation enregistrée pour cet établissement.</p> : (
          <table className="w-full min-w-[760px] text-sm">
            <thead><tr>{["Type", "Client", "Contact", "Date et heure", "Détail", "Statut", "Actions"].map((header) => <th key={header} className="py-2 pr-3 text-left text-xs font-medium uppercase tracking-wide text-muted-foreground">{header}</th>)}</tr></thead>
            <tbody>
              {rows.map((row) => (
                <tr key={row.id} className="border-t border-border">
                  <td className="py-3 pr-3">{kinds[row.kind] ?? row.kind}</td>
                  <td className="py-3 pr-3">
                    <div>{row.customer_name}</div>
                    {row.notes ? <div className="mt-1 text-xs text-muted-foreground">{row.notes}</div> : null}
                  </td>
                  <td className="py-3 pr-3">
                    {row.customer_phone || row.customer_wa_id
                      ? (
                        <div className="space-y-0.5 text-xs">
                          {row.customer_phone ? <div>WhatsApp {row.customer_phone}</div> : null}
                          {!row.customer_phone && row.customer_wa_id ? <div>{row.customer_wa_id}</div> : null}
                        </div>
                      )
                      : "—"}
                  </td>
                  <td className="py-3 pr-3">{row.moment}</td>
                  <td className="py-3 pr-3">{row.detail}</td>
                  <td className="py-3 pr-3"><StatusPill value={labelOf(bookingLabels, row.status)} /></td>
                  <td className="py-3 pr-3">
                    {row.status === "pending" ? (
                      <div className="flex gap-2">
                        <Button type="button" size="sm" onClick={() => void changeStatus(row, "confirmed")}>Confirmer</Button>
                        <Button type="button" size="sm" variant="outline" onClick={() => void changeStatus(row, "cancelled")}>Annuler</Button>
                      </div>
                    ) : row.status === "confirmed" ? (
                      <Button type="button" size="sm" variant="outline" onClick={() => void changeStatus(row, "cancelled")}>Annuler</Button>
                    ) : "—"}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        <div className="mt-4 flex gap-2">
          <Button type="button" variant="outline" disabled={offset === 0 || loading} onClick={() => setOffset(Math.max(0, offset - 40))}>Précédent</Button>
          <Button type="button" variant="outline" disabled={rows.length < 40 || loading} onClick={() => setOffset(offset + 40)}>Suivant</Button>
        </div>
      </Panel>
    </div>
  );
}
