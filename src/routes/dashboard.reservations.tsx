import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import { PageHeader, Panel, StatusPill, fieldClass } from "@/components/nexora/ui";
import { Button } from "@/components/ui/button";
import { Sheet, SheetContent, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { fetchMyBusinesses, type BusinessSummary } from "@/lib/nexora/api";
import { bookingStatusLabel, displayWhatsAppContact, labelOf, bookingLabels } from "@/lib/nexora/labels";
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

function blank(value?: string | null) {
  const text = (value ?? "").trim();
  return text || "Non renseigné";
}

function ReservationsPage() {
  const { session } = useSession();
  const [businesses, setBusinesses] = useState<BusinessSummary[]>([]);
  const [businessId, setBusinessId] = useState("");
  const [rows, setRows] = useState<ReservationRow[]>([]);
  const [status, setStatus] = useState("");
  const [kind, setKind] = useState("");
  const [query, setQuery] = useState("");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [offset, setOffset] = useState(0);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [selected, setSelected] = useState<ReservationRow | null>(null);
  const [noteDraft, setNoteDraft] = useState("");
  const [edit, setEdit] = useState({
    reserved_on: "",
    reserved_at: "",
    guests: "2",
    seating_preference: "",
    table_preference: "",
    occasion: "",
    special_requests: "",
  });

  const newCount = useMemo(
    () => rows.filter((row) => row.status === "pending" && !row.viewed_at).length,
    [rows],
  );

  async function reload(nextOffset = offset) {
    if (!businessId) return;
    setLoading(true);
    setError(null);
    try {
      const items = await fetchMemberReservations(businessId, status, nextOffset, {
        query, kind, from: from || undefined, to: to || undefined,
      });
      setRows(items);
      setOffset(nextOffset);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Chargement impossible");
    } finally {
      setLoading(false);
    }
  }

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
    void reload(0);
  }, [businessId, status, kind, query, from, to]);

  async function changeStatus(row: ReservationRow, nextStatus: string) {
    const fn = statusFunctions[row.kind];
    if (!fn) return;
    try {
      await callRpc(fn, { p_id: row.id, p_status: nextStatus });
      toast.success("Statut mis à jour");
      await reload();
      const refreshed = await fetchMemberReservations(businessId, status, offset, { query, kind, from: from || undefined, to: to || undefined });
      setSelected(refreshed.find((item) => item.id === row.id) ?? null);
    } catch (caught) {
      toast.error(caught instanceof Error ? caught.message : "Mise à jour impossible");
    }
  }

  function fillEdit(row: ReservationRow) {
    setEdit({
      reserved_on: (row.reserved_on ?? "").slice(0, 10),
      reserved_at: (row.reserved_at ?? "").slice(0, 5),
      guests: String(row.guests ?? 2),
      seating_preference: row.seating_preference ?? "",
      table_preference: row.table_preference ?? "",
      occasion: row.occasion ?? "",
      special_requests: row.special_requests ?? "",
    });
  }

  async function openRow(row: ReservationRow) {
    setSelected(row);
    setNoteDraft(row.internal_notes ?? "");
    fillEdit(row);
    if (row.kind === "table" && !row.viewed_at) {
      try {
        await callRpc("member_mark_reservation_viewed", { p_id: row.id, p_kind: row.kind });
        setRows((current) => current.map((item) => item.id === row.id ? { ...item, viewed_at: new Date().toISOString() } : item));
        setSelected((current) => current ? { ...current, viewed_at: new Date().toISOString() } : current);
      } catch { /* non-blocking */ }
    }
  }

  async function saveEdit() {
    if (!selected || selected.kind !== "table") return;
    try {
      await callRpc("member_update_table_reservation", {
        p_id: selected.id,
        p_reserved_on: edit.reserved_on,
        p_reserved_at: edit.reserved_at,
        p_guests: Number(edit.guests),
        p_seating_preference: edit.seating_preference,
        p_table_preference: edit.table_preference,
        p_special_requests: edit.special_requests,
        p_occasion: edit.occasion,
      });
      toast.success("Réservation modifiée");
      const refreshed = await fetchMemberReservations(businessId, status, offset, { query, kind, from: from || undefined, to: to || undefined });
      setRows(refreshed);
      const next = refreshed.find((item) => item.id === selected.id) ?? null;
      setSelected(next);
      if (next) fillEdit(next);
    } catch (caught) {
      toast.error(caught instanceof Error ? caught.message : "Modification impossible");
    }
  }

  async function saveNote() {
    if (!selected || selected.kind !== "table") return;
    try {
      await callRpc("member_set_reservation_note", { p_id: selected.id, p_kind: "table", p_note: noteDraft });
      toast.success("Note enregistrée");
      await reload();
    } catch (caught) {
      toast.error(caught instanceof Error ? caught.message : "Enregistrement impossible");
    }
  }

  function exportCsv() {
    const header = ["reference", "type", "client", "phone", "date", "heure", "personnes", "statut", "created_at"];
    const lines = rows.map((row) => [
      row.reference ?? "",
      kinds[row.kind] ?? row.kind,
      row.customer_name,
      row.customer_phone ?? "",
      row.reserved_on ?? "",
      row.reserved_at ?? "",
      row.guests ?? "",
      row.status,
      row.created_at,
    ].map((cell) => `"${String(cell).replace(/"/g, '""')}"`).join(","));
    const blob = new Blob([[header.join(","), ...lines].join("\n")], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = `reservations-${businessId.slice(0, 8)}.csv`;
    anchor.click();
    URL.revokeObjectURL(url);
  }

  const contact = selected ? displayWhatsAppContact(selected.customer_phone, selected.customer_wa_id) : null;

  return (
    <div>
      <PageHeader
        title="Réservations"
        description="Demandes structurées adressées à vos établissements. Confirmez uniquement après vérification du planning."
      />
      <div className="mb-4 flex flex-wrap items-end gap-3">
        {businesses.length > 1 ? (
          <label className="grid gap-1 text-sm">
            <span>Établissement</span>
            <select className={fieldClass} value={businessId} onChange={(event) => setBusinessId(event.target.value)}>
              {businesses.map((business) => <option key={business.id} value={business.id}>{business.name}</option>)}
            </select>
          </label>
        ) : null}
        <label className="grid gap-1 text-sm">
          <span>Recherche</span>
          <input className={fieldClass} value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Nom, téléphone, référence" />
        </label>
        <label className="grid gap-1 text-sm">
          <span>Type</span>
          <select className={fieldClass} value={kind} onChange={(event) => setKind(event.target.value)}>
            <option value="">Tous</option>
            {Object.entries(kinds).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
          </select>
        </label>
        <label className="grid gap-1 text-sm">
          <span>Statut</span>
          <select className={fieldClass} value={status} onChange={(event) => setStatus(event.target.value)}>
            <option value="">Tous les statuts</option>
            {Object.entries(bookingLabels).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
          </select>
        </label>
        <label className="grid gap-1 text-sm">
          <span>Du</span>
          <input type="date" className={fieldClass} value={from} onChange={(event) => setFrom(event.target.value)} />
        </label>
        <label className="grid gap-1 text-sm">
          <span>Au</span>
          <input type="date" className={fieldClass} value={to} onChange={(event) => setTo(event.target.value)} />
        </label>
        <Button type="button" variant="outline" onClick={() => exportCsv()} disabled={rows.length === 0}>Exporter CSV</Button>
        {newCount > 0 ? <span className="rounded-full bg-primary/10 px-3 py-1 text-xs font-medium text-primary">{newCount} nouvelle(s)</span> : null}
      </div>
      {error ? <p className="mb-4 text-sm text-destructive">{error}</p> : null}
      <Panel className="overflow-x-auto">
        {loading ? <p className="text-sm text-muted-foreground">Chargement des demandes…</p> : rows.length === 0 ? (
          <p className="text-sm text-muted-foreground">Aucune réservation enregistrée pour cet établissement.</p>
        ) : (
          <table className="w-full min-w-[1100px] text-sm">
            <thead>
              <tr>
                {["Réf.", "Type", "Client", "WhatsApp", "Date", "Heure", "Pers.", "Table / préf.", "Demandes", "Statut", "Créée", "Actions"].map((header) => (
                  <th key={header} className="py-2 pr-3 text-left text-xs font-medium uppercase tracking-wide text-muted-foreground">{header}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => {
                const wa = displayWhatsAppContact(row.customer_phone, row.customer_wa_id);
                return (
                  <tr key={row.id} className="cursor-pointer border-t border-border hover:bg-muted/40" onClick={() => void openRow(row)}>
                    <td className="py-3 pr-3 font-medium">{blank(row.reference)}</td>
                    <td className="py-3 pr-3">{kinds[row.kind] ?? row.kind}</td>
                    <td className="py-3 pr-3">
                      <div>{row.customer_name}</div>
                      {row.status === "pending" && !row.viewed_at ? <div className="text-xs text-primary">Nouvelle</div> : null}
                    </td>
                    <td className="py-3 pr-3 text-xs">{wa.label}</td>
                    <td className="py-3 pr-3">{blank(row.reserved_on)}</td>
                    <td className="py-3 pr-3">{blank(row.reserved_at)}</td>
                    <td className="py-3 pr-3">{row.guests ?? "—"}</td>
                    <td className="py-3 pr-3 text-xs">{blank(row.table_name || row.table_preference)}</td>
                    <td className="py-3 pr-3 text-xs">{blank(row.special_requests || row.occasion || row.notes)}</td>
                    <td className="py-3 pr-3"><StatusPill value={bookingStatusLabel(row.status, row.viewed_at)} /></td>
                    <td className="py-3 pr-3 text-xs">{new Date(row.created_at).toLocaleString("fr-FR")}</td>
                    <td className="py-3 pr-3" onClick={(event) => event.stopPropagation()}>
                      {row.status === "pending" ? (
                        <div className="flex flex-wrap gap-2">
                          <Button type="button" size="sm" onClick={() => void changeStatus(row, "confirmed")}>Confirmer</Button>
                          {row.kind === "table" ? (
                            <Button type="button" size="sm" variant="outline" onClick={() => void changeStatus(row, "refused")}>Refuser</Button>
                          ) : (
                            <Button type="button" size="sm" variant="outline" onClick={() => void changeStatus(row, "cancelled")}>Annuler</Button>
                          )}
                        </div>
                      ) : row.status === "confirmed" ? (
                        <Button type="button" size="sm" variant="outline" onClick={() => void changeStatus(row, "cancelled")}>Annuler</Button>
                      ) : "—"}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
        <div className="mt-4 flex gap-2">
          <Button type="button" variant="outline" disabled={offset === 0 || loading} onClick={() => void reload(Math.max(0, offset - 40))}>Précédent</Button>
          <Button type="button" variant="outline" disabled={rows.length < 40 || loading} onClick={() => void reload(offset + 40)}>Suivant</Button>
        </div>
      </Panel>

      <Sheet open={Boolean(selected)} onOpenChange={(open) => { if (!open) setSelected(null); }}>
        <SheetContent side="right" className="w-full overflow-y-auto sm:max-w-lg">
          {selected ? (
            <div className="space-y-6">
              <SheetHeader>
                <SheetTitle>Réservation {blank(selected.reference)}</SheetTitle>
              </SheetHeader>
              <section className="space-y-2 text-sm">
                <h3 className="font-semibold">Client</h3>
                <p>Nom : {blank(selected.customer_name)}</p>
                <p>WhatsApp : {contact?.label ?? "Non renseigné"}</p>
                <p>Identifiant conversation : {blank(selected.customer_wa_id)}</p>
              </section>
              <section className="space-y-2 text-sm">
                <h3 className="font-semibold">Réservation</h3>
                <p>Type : {kinds[selected.kind] ?? selected.kind}</p>
                <p>Établissement : {blank(selected.business_name)}</p>
                <p>Date : {blank(selected.reserved_on)}</p>
                <p>Heure : {blank(selected.reserved_at)}</p>
                <p>Personnes : {selected.guests ?? "Non renseigné"}</p>
                <p>Table : {blank(selected.table_name)}</p>
                <p>Préférence placement : {blank(selected.seating_preference)}</p>
                <p>Préférence table : {blank(selected.table_preference || selected.table_zone)}</p>
                <p>Occasion : {blank(selected.occasion || selected.notes)}</p>
                <p>Demandes particulières : {blank(selected.special_requests)}</p>
                <p>Statut : {labelOf(bookingLabels, selected.status)}</p>
                <p>Source : {blank(selected.source)}</p>
                <p>Créée le : {new Date(selected.created_at).toLocaleString("fr-FR")}</p>
              </section>
              <div className="flex flex-wrap gap-2">
                {selected.status === "pending" ? (
                  <>
                    <Button type="button" onClick={() => void changeStatus(selected, "confirmed")}>Confirmer</Button>
                    {selected.kind === "table" ? (
                      <Button type="button" variant="outline" onClick={() => void changeStatus(selected, "refused")}>Refuser</Button>
                    ) : null}
                    <Button type="button" variant="outline" onClick={() => void changeStatus(selected, "cancelled")}>Annuler</Button>
                  </>
                ) : null}
                {selected.status === "confirmed" ? (
                  <>
                    <Button type="button" onClick={() => void changeStatus(selected, "completed")}>Marquer terminée</Button>
                    {selected.kind === "table" ? (
                      <Button type="button" variant="outline" onClick={() => void changeStatus(selected, "no_show")}>Client absent</Button>
                    ) : null}
                    <Button type="button" variant="outline" onClick={() => void changeStatus(selected, "cancelled")}>Annuler</Button>
                  </>
                ) : null}
                {contact?.href ? (
                  <a className="inline-flex h-9 items-center rounded-md bg-secondary px-3 text-sm" href={contact.href} target="_blank" rel="noreferrer">
                    Contacter sur WhatsApp
                  </a>
                ) : null}
              </div>
              {selected.kind === "table" && (selected.status === "pending" || selected.status === "confirmed") ? (
                <section className="space-y-2">
                  <h3 className="font-semibold text-sm">Modifier la réservation</h3>
                  <label className="grid gap-1 text-sm">
                    <span>Date</span>
                    <input className={fieldClass} type="date" value={edit.reserved_on} onChange={(event) => setEdit({ ...edit, reserved_on: event.target.value })} />
                  </label>
                  <label className="grid gap-1 text-sm">
                    <span>Heure</span>
                    <input className={fieldClass} type="time" value={edit.reserved_at} onChange={(event) => setEdit({ ...edit, reserved_at: event.target.value })} />
                  </label>
                  <label className="grid gap-1 text-sm">
                    <span>Personnes</span>
                    <input className={fieldClass} type="number" min={1} max={40} value={edit.guests} onChange={(event) => setEdit({ ...edit, guests: event.target.value })} />
                  </label>
                  <label className="grid gap-1 text-sm">
                    <span>Placement</span>
                    <input className={fieldClass} value={edit.seating_preference} onChange={(event) => setEdit({ ...edit, seating_preference: event.target.value })} />
                  </label>
                  <label className="grid gap-1 text-sm">
                    <span>Table</span>
                    <input className={fieldClass} value={edit.table_preference} onChange={(event) => setEdit({ ...edit, table_preference: event.target.value })} />
                  </label>
                  <label className="grid gap-1 text-sm">
                    <span>Occasion</span>
                    <input className={fieldClass} value={edit.occasion} onChange={(event) => setEdit({ ...edit, occasion: event.target.value })} />
                  </label>
                  <label className="grid gap-1 text-sm">
                    <span>Demandes particulières</span>
                    <textarea className={fieldClass} rows={3} value={edit.special_requests} onChange={(event) => setEdit({ ...edit, special_requests: event.target.value })} />
                  </label>
                  <Button type="button" onClick={() => void saveEdit()}>Enregistrer les modifications</Button>
                </section>
              ) : null}
              {selected.kind === "table" ? (
                <section className="space-y-2">
                  <h3 className="font-semibold text-sm">Note interne</h3>
                  <textarea className={fieldClass} rows={4} value={noteDraft} onChange={(event) => setNoteDraft(event.target.value)} placeholder="Visible uniquement par l’établissement" />
                  <Button type="button" onClick={() => void saveNote()}>Enregistrer la note</Button>
                </section>
              ) : null}
            </div>
          ) : null}
        </SheetContent>
      </Sheet>
    </div>
  );
}
