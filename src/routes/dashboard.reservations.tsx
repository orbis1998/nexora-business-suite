import { createFileRoute } from "@tanstack/react-router";
import { Calendar, Clock, Download, ExternalLink, MessageSquare, Pencil, Phone, Search, Sparkles, User, Users } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import { PageHeader, Panel, StatusPill, fieldClass } from "@/components/nexora/ui";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { fetchMyBusinesses, fetchRestaurant, type BusinessSummary } from "@/lib/nexora/api";
import { bookingStatusLabel, displayWhatsAppContact, formatMoney, labelOf, modeLabels, orderLabels, bookingLabels } from "@/lib/nexora/labels";
import { callRpc, fetchMemberReservations, type ReservationRow } from "@/lib/nexora/workspace-api";
import { useSession } from "@/lib/supabase/session";

export const Route = createFileRoute("/dashboard/reservations")({ component: ReservationsPage });

const kinds: Record<string, string> = {
  table: "Restaurant",
  hotel: "Hôtel · Chambre",
  hotel_space: "Hôtel · Espace / Salle",
  apartment: "Logement",
  beauty: "Salon",
};
const statusFunctions: Record<string, string> = {
  table: "set_table_reservation_status",
  hotel: "set_hotel_stay_status",
  hotel_space: "set_space_booking_status",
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
  const [activeSection, setActiveSection] = useState<"reservations" | "orders">("reservations");
  const [orders, setOrders] = useState<Record<string, unknown>[]>([]);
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
  const [selectedOrder, setSelectedOrder] = useState<Record<string, unknown> | null>(null);
  const [popupTab, setPopupTab] = useState<"details" | "edit" | "note">("details");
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

  const stats = useMemo(() => {
    const pending = rows.filter((r) => r.status === "pending").length;
    const unread = rows.filter((r) => r.status === "pending" && !r.viewed_at).length;
    const confirmed = rows.filter((r) => r.status === "confirmed").length;
    const closed = rows.filter((r) => r.status === "cancelled" || r.status === "refused" || r.status === "no_show").length;
    return { total: rows.length, pending, unread, confirmed, closed };
  }, [rows]);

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

  const currentBusiness = useMemo(
    () => businesses.find((b) => b.id === businessId) ?? null,
    [businesses, businessId],
  );
  const isRestaurant = currentBusiness?.category === "restaurant";

  async function reloadOrders() {
    if (!businessId || !isRestaurant) {
      setOrders([]);
      return;
    }
    try {
      const data = await fetchRestaurant(businessId);
      setOrders((data.orders as Record<string, unknown>[]) ?? []);
    } catch {
      setOrders([]);
    }
  }

  useEffect(() => {
    if (!businessId) return;
    void reload(0);
    void reloadOrders();
  }, [businessId, status, kind, query, from, to, isRestaurant]);

  async function changeOrderStatus(orderId: string, nextStatus: string) {
    try {
      await callRpc("set_food_order_status", { p_id: orderId, p_status: nextStatus });
      toast.success("Statut de commande mis à jour — le client est notifié automatiquement sur WhatsApp");
      await reloadOrders();
      setSelectedOrder((current) => {
        if (!current || String(current["id"] ?? "") !== orderId) return current;
        return { ...current, status: nextStatus };
      });
    } catch (caught) {
      toast.error(caught instanceof Error ? caught.message : "Mise à jour impossible");
    }
  }

  async function changeStatus(row: ReservationRow, nextStatus: string) {
    const fn = statusFunctions[row.kind];
    if (!fn) return;
    try {
      await callRpc(fn, { p_id: row.id, p_status: nextStatus });
      toast.success("Statut mis à jour — le client est notifié automatiquement sur WhatsApp");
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
    setPopupTab("details");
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
      setPopupTab("details");
    } catch (caught) {
      toast.error(caught instanceof Error ? caught.message : "Modification impossible");
    }
  }

  async function saveNote() {
    if (!selected || selected.kind !== "table") return;
    try {
      await callRpc("member_set_reservation_note", { p_id: selected.id, p_kind: "table", p_note: noteDraft });
      toast.success("Note interne enregistrée");
      await reload();
    } catch (caught) {
      toast.error(caught instanceof Error ? caught.message : "Enregistrement impossible");
    }
  }

  function exportCsv() {
    const header = ["reference", "type", "client", "phone", "date", "heure", "personnes", "occasion", "demandes", "statut", "created_at"];
    const lines = rows.map((row) => [
      row.reference ?? "",
      kinds[row.kind] ?? row.kind,
      row.customer_name,
      displayWhatsAppContact(row.customer_phone, row.customer_wa_id).label,
      row.reserved_on ?? "",
      row.reserved_at ?? "",
      row.guests ?? "",
      row.occasion ?? "",
      row.special_requests || row.notes || "",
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
    <div className="space-y-6">
      <PageHeader
        title="Réservations"
        description="Cliquez sur une demande pour ouvrir la fiche complète, vérifier les détails client et confirmer en un clic."
        actions={(
          <div className="flex flex-wrap items-center gap-2">
            {businesses.length > 1 ? (
              <select
                aria-label="Choisir un établissement"
                className={fieldClass}
                value={businessId}
                onChange={(event) => setBusinessId(event.target.value)}
              >
                {businesses.map((business) => <option key={business.id} value={business.id}>{business.name}</option>)}
              </select>
            ) : null}
            <Button type="button" variant="outline" onClick={() => exportCsv()} disabled={rows.length === 0}>
              <Download className="mr-1.5 h-4 w-4" />Exporter CSV
            </Button>
          </div>
        )}
      />

      {isRestaurant ? (
        <div className="flex gap-2">
          <Button
            type="button"
            variant={activeSection === "reservations" ? "default" : "outline"}
            onClick={() => setActiveSection("reservations")}
          >
            Réservations ({rows.length})
          </Button>
          <Button
            type="button"
            variant={activeSection === "orders" ? "default" : "outline"}
            onClick={() => setActiveSection("orders")}
          >
            Commandes ({orders.length})
          </Button>
        </div>
      ) : null}

      {isRestaurant && activeSection === "orders" ? (
        <Panel className="space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="font-semibold">Commandes clients</h2>
            <Button type="button" size="sm" variant="outline" onClick={() => void reloadOrders()}>Actualiser</Button>
          </div>
          {orders.length === 0 ? (
            <p className="text-sm text-muted-foreground">Aucune commande enregistrée pour ce restaurant.</p>
          ) : (
            <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
              {orders.map((order) => {
                const id = String(order["id"] ?? "");
                const ref = String(order["ref"] ?? "");
                const name = String(order["customer_name"] ?? "Client");
                const mode = String(order["mode"] ?? "pickup");
                const st = String(order["status"] ?? "received");
                const total = Number(order["computed_total_cents"] ?? order["total_cents"] ?? 0);
                const createdAt = String(order["created_at"] ?? "");
                const wa = displayWhatsAppContact(String(order["customer_phone"] ?? ""), String(order["customer_wa_id"] ?? ""));
                const itemCount = Array.isArray(order["food_order_items"]) ? (order["food_order_items"] as unknown[]).length : 0;
                return (
                  <article
                    key={id}
                    onClick={() => setSelectedOrder(order)}
                    className="group cursor-pointer rounded-2xl border border-border bg-card p-4 shadow-xs transition hover:border-primary/45 hover:shadow-md"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <span className="rounded-md bg-secondary px-2 py-0.5 font-mono text-xs font-semibold">{ref || "CMD"}</span>
                        <h3 className="mt-2 font-semibold">{name}</h3>
                        <p className="text-xs text-muted-foreground">{wa.label} · {labelOf(modeLabels, mode)}</p>
                      </div>
                      <StatusPill value={labelOf(orderLabels, st)} />
                    </div>
                    <p className="mt-3 text-lg font-semibold text-primary">{formatMoney(total)}</p>
                    <p className="mt-1 text-xs text-muted-foreground">
                      {itemCount > 0 ? `${itemCount} article${itemCount > 1 ? "s" : ""}` : "Détail des plats"}
                      {createdAt ? ` · ${new Date(createdAt).toLocaleString("fr-FR")}` : ""}
                    </p>
                    <div className="mt-3 flex flex-wrap gap-1.5 border-t border-border pt-3" onClick={(event) => event.stopPropagation()}>
                      {st === "received" ? (
                        <>
                          <Button type="button" size="sm" onClick={() => void changeOrderStatus(id, "preparing")}>En préparation</Button>
                          <Button type="button" size="sm" variant="outline" onClick={() => void changeOrderStatus(id, "cancelled")}>Annuler</Button>
                        </>
                      ) : st === "preparing" ? (
                        <>
                          <Button type="button" size="sm" onClick={() => void changeOrderStatus(id, "ready")}>Marquer prête</Button>
                          <Button type="button" size="sm" variant="outline" onClick={() => void changeOrderStatus(id, "cancelled")}>Annuler</Button>
                        </>
                      ) : st === "ready" ? (
                        <Button type="button" size="sm" onClick={() => void changeOrderStatus(id, "delivered")}>Marquer livrée</Button>
                      ) : (
                        <Button type="button" size="sm" variant="ghost" onClick={() => setSelectedOrder(order)}>Voir détails</Button>
                      )}
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </Panel>
      ) : (
      <>
      {/* KPI Strip */}
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Panel className="p-4">
          <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">Affichées</p>
          <p className="mt-1 text-2xl font-semibold">{stats.total}</p>
        </Panel>
        <Panel className="p-4">
          <p className="text-xs font-medium uppercase tracking-wide text-amber-600 dark:text-amber-400">En attente</p>
          <p className="mt-1 text-2xl font-semibold">
            {stats.pending}
            {stats.unread > 0 ? <span className="ml-2 rounded-full bg-primary/15 px-2 py-0.5 text-xs font-medium text-primary">{stats.unread} nouvelle(s)</span> : null}
          </p>
        </Panel>
        <Panel className="p-4">
          <p className="text-xs font-medium uppercase tracking-wide text-emerald-600 dark:text-emerald-400">Confirmées</p>
          <p className="mt-1 text-2xl font-semibold">{stats.confirmed}</p>
        </Panel>
        <Panel className="p-4">
          <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">Annulées / Refusées</p>
          <p className="mt-1 text-2xl font-semibold">{stats.closed}</p>
        </Panel>
      </div>

      {/* Filters */}
      <Panel className="space-y-3 p-4">
        <div className="flex flex-wrap gap-1.5">
          {[
            ["", "Toutes"],
            ["pending", "En attente"],
            ["confirmed", "Confirmées"],
            ["completed", "Terminées"],
            ["cancelled", "Annulées"],
            ["refused", "Refusées"],
          ].map(([key, label]) => (
            <Button
              key={key || "all"}
              type="button"
              size="sm"
              variant={status === key ? "default" : "outline"}
              onClick={() => setStatus(key)}
            >
              {label}
            </Button>
          ))}
        </div>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <label className="relative flex items-center">
            <Search className="pointer-events-none absolute left-3 h-4 w-4 text-muted-foreground" />
            <input
              className={`${fieldClass} w-full pl-9`}
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Nom, téléphone, référence…"
            />
          </label>
          <select className={fieldClass} value={kind} onChange={(event) => setKind(event.target.value)}>
            <option value="">Tous les types</option>
            {Object.entries(kinds).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
          </select>
          <input type="date" className={fieldClass} value={from} onChange={(event) => setFrom(event.target.value)} aria-label="Date début" />
          <input type="date" className={fieldClass} value={to} onChange={(event) => setTo(event.target.value)} aria-label="Date fin" />
        </div>
      </Panel>

      {error ? <p className="text-sm text-destructive">{error}</p> : null}

      {/* Reservation Cards Grid */}
      {loading ? (
        <Panel><p className="text-sm text-muted-foreground">Chargement des réservations…</p></Panel>
      ) : rows.length === 0 ? (
        <Panel><p className="text-sm text-muted-foreground">Aucune réservation ne correspond à vos filtres.</p></Panel>
      ) : (
        <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
          {rows.map((row) => {
            const wa = displayWhatsAppContact(row.customer_phone, row.customer_wa_id);
            const isUnread = row.status === "pending" && !row.viewed_at;
            return (
              <article
                key={row.id}
                onClick={() => void openRow(row)}
                className={`group cursor-pointer rounded-2xl border bg-card p-4 shadow-xs transition hover:border-primary/45 hover:shadow-md ${
                  isUnread ? "border-primary/50 ring-1 ring-primary/20" : "border-border"
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="rounded-md bg-secondary px-2 py-0.5 font-mono text-xs font-semibold">
                        {blank(row.reference)}
                      </span>
                      <span className="text-xs text-muted-foreground">{kinds[row.kind] ?? row.kind}</span>
                      {isUnread ? <span className="rounded-full bg-primary px-2 py-0.5 text-[10px] font-semibold text-primary-foreground">Nouvelle</span> : null}
                    </div>
                    <h3 className="mt-2 truncate text-base font-semibold">{row.customer_name}</h3>
                    <p className="mt-0.5 flex items-center gap-1.5 text-xs text-muted-foreground">
                      <Phone className="h-3.5 w-3.5" />
                      {wa.label}
                    </p>
                  </div>
                  <StatusPill value={bookingStatusLabel(row.status, row.viewed_at)} />
                </div>

                <div className="mt-3 flex flex-wrap gap-2 text-xs text-muted-foreground">
                  <span className="inline-flex items-center gap-1 rounded-md bg-muted/60 px-2 py-1">
                    <Calendar className="h-3.5 w-3.5" />{blank(row.reserved_on)}
                  </span>
                  {row.reserved_at ? (
                    <span className="inline-flex items-center gap-1 rounded-md bg-muted/60 px-2 py-1">
                      <Clock className="h-3.5 w-3.5" />{row.reserved_at}
                    </span>
                  ) : null}
                  {row.guests ? (
                    <span className="inline-flex items-center gap-1 rounded-md bg-muted/60 px-2 py-1">
                      <Users className="h-3.5 w-3.5" />{row.guests} pers.
                    </span>
                  ) : null}
                </div>

                {(row.occasion || row.special_requests || row.notes || row.table_name || row.seating_preference) ? (
                  <p className="mt-3 line-clamp-2 rounded-lg bg-secondary/40 px-2.5 py-2 text-xs text-foreground/80">
                    {[row.occasion, row.seating_preference, row.table_name, row.special_requests || row.notes].filter(Boolean).join(" · ")}
                  </p>
                ) : null}

                <div className="mt-4 flex items-center justify-between gap-2 border-t border-border pt-3" onClick={(event) => event.stopPropagation()}>
                  <span className="text-[11px] text-muted-foreground">
                    {new Date(row.created_at).toLocaleDateString("fr-FR", { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" })}
                  </span>
                  <div className="flex gap-1.5">
                    {row.status === "pending" ? (
                      <>
                        <Button type="button" size="sm" onClick={() => void changeStatus(row, "confirmed")}>Confirmer</Button>
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          onClick={() => void changeStatus(row, row.kind === "table" ? "refused" : "cancelled")}
                        >
                          {row.kind === "table" ? "Refuser" : "Annuler"}
                        </Button>
                      </>
                    ) : (
                      <Button type="button" size="sm" variant="ghost" onClick={() => void openRow(row)}>Voir détails</Button>
                    )}
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}

      <div className="flex gap-2">
        <Button type="button" variant="outline" disabled={offset === 0 || loading} onClick={() => void reload(Math.max(0, offset - 40))}>Précédent</Button>
        <Button type="button" variant="outline" disabled={rows.length < 40 || loading} onClick={() => void reload(offset + 40)}>Suivant</Button>
      </div>
      </>
      )}

      {/* Order Detail Popup */}
      <Dialog open={Boolean(selectedOrder)} onOpenChange={(open) => { if (!open) setSelectedOrder(null); }}>
        <DialogContent className="max-h-[90vh] max-w-2xl overflow-y-auto">
          {selectedOrder ? (() => {
            const order = selectedOrder;
            const id = String(order["id"] ?? "");
            const ref = String(order["ref"] ?? "");
            const name = String(order["customer_name"] ?? "Client");
            const mode = String(order["mode"] ?? "pickup");
            const st = String(order["status"] ?? "received");
            const total = Number(order["computed_total_cents"] ?? order["total_cents"] ?? 0);
            const createdAt = String(order["created_at"] ?? "");
            const notes = String(order["notes"] ?? "");
            const wa = displayWhatsAppContact(String(order["customer_phone"] ?? ""), String(order["customer_wa_id"] ?? ""));
            const items = Array.isArray(order["food_order_items"])
              ? (order["food_order_items"] as { name_snapshot?: string; quantity?: number; unit_price_cents?: number }[])
              : [];
            const customAnswers = order["custom_answers"] && typeof order["custom_answers"] === "object" && !Array.isArray(order["custom_answers"])
              ? (order["custom_answers"] as Record<string, unknown>)
              : null;
            return (
              <div className="space-y-5">
                <DialogHeader>
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="rounded-md bg-secondary px-2.5 py-1 font-mono text-xs font-semibold">{ref || "CMD"}</span>
                    <StatusPill value={labelOf(orderLabels, st)} />
                    <span className="text-xs text-muted-foreground">{labelOf(modeLabels, mode)}</span>
                  </div>
                  <DialogTitle className="mt-2 text-xl">{name}</DialogTitle>
                  <DialogDescription>
                    {createdAt ? `Passée le ${new Date(createdAt).toLocaleString("fr-FR")}` : "Commande client"}
                    {currentBusiness?.name ? ` · ${currentBusiness.name}` : ""}
                  </DialogDescription>
                </DialogHeader>

                <div className="flex flex-wrap gap-2 rounded-xl bg-secondary/40 p-3">
                  {st === "received" ? (
                    <>
                      <Button type="button" size="sm" onClick={() => void changeOrderStatus(id, "preparing").then(() => setSelectedOrder(null))}>En préparation</Button>
                      <Button type="button" size="sm" variant="outline" onClick={() => void changeOrderStatus(id, "cancelled").then(() => setSelectedOrder(null))}>Annuler</Button>
                    </>
                  ) : null}
                  {st === "preparing" ? (
                    <>
                      <Button type="button" size="sm" onClick={() => void changeOrderStatus(id, "ready").then(() => setSelectedOrder(null))}>Marquer prête</Button>
                      <Button type="button" size="sm" variant="outline" onClick={() => void changeOrderStatus(id, "cancelled").then(() => setSelectedOrder(null))}>Annuler</Button>
                    </>
                  ) : null}
                  {st === "ready" ? (
                    <Button type="button" size="sm" onClick={() => void changeOrderStatus(id, "delivered").then(() => setSelectedOrder(null))}>Marquer livrée</Button>
                  ) : null}
                  {wa.href ? (
                    <a
                      className="inline-flex h-8 items-center gap-1.5 rounded-md border border-border bg-background px-3 text-xs font-medium hover:bg-muted"
                      href={wa.href}
                      target="_blank"
                      rel="noreferrer"
                    >
                      <ExternalLink className="h-3.5 w-3.5" />Contacter sur WhatsApp
                    </a>
                  ) : null}
                </div>

                <div className="grid gap-4 sm:grid-cols-2">
                  <div className="space-y-2.5 rounded-xl border border-border p-4 text-sm">
                    <h4 className="flex items-center gap-1.5 font-semibold"><User className="h-4 w-4 text-primary" />Client & Contact</h4>
                    <div className="grid gap-1.5 text-xs">
                      <p><span className="text-muted-foreground">Nom :</span> <strong>{blank(name)}</strong></p>
                      <p><span className="text-muted-foreground">Téléphone / WhatsApp :</span> <strong>{wa.label}</strong></p>
                      <p><span className="text-muted-foreground">Mode :</span> <strong>{labelOf(modeLabels, mode)}</strong></p>
                      <p><span className="text-muted-foreground">Statut :</span> <strong>{labelOf(orderLabels, st)}</strong></p>
                    </div>
                  </div>
                  <div className="space-y-2.5 rounded-xl border border-border p-4 text-sm">
                    <h4 className="font-semibold">Total</h4>
                    <p className="text-2xl font-semibold text-primary">{formatMoney(total)}</p>
                    <p className="text-xs text-muted-foreground">{items.length} ligne{items.length > 1 ? "s" : ""} de commande</p>
                  </div>
                  <div className="space-y-2.5 rounded-xl border border-border p-4 text-sm sm:col-span-2">
                    <h4 className="font-semibold">Articles commandés</h4>
                    {items.length === 0 ? (
                      <p className="text-xs text-muted-foreground">Aucun détail d&apos;article disponible.</p>
                    ) : (
                      <ul className="divide-y divide-border text-xs">
                        {items.map((item, index) => {
                          const qty = Number(item.quantity ?? 1);
                          const unit = Number(item.unit_price_cents ?? 0);
                          return (
                            <li key={`${item.name_snapshot ?? "item"}-${index}`} className="flex items-center justify-between gap-3 py-2">
                              <span>
                                <strong>{qty}×</strong> {blank(item.name_snapshot)}
                              </span>
                              <span className="shrink-0 font-medium">{formatMoney(unit * qty)}</span>
                            </li>
                          );
                        })}
                      </ul>
                    )}
                    {notes ? (
                      <div className="mt-2 rounded-lg bg-muted/50 p-3 text-xs">
                        <p className="font-medium text-muted-foreground">Notes client</p>
                        <p className="mt-1 whitespace-pre-wrap">{notes}</p>
                      </div>
                    ) : null}
                    {customAnswers && Object.keys(customAnswers).length > 0 ? (
                      <div className="mt-2 rounded-lg border border-primary/20 bg-primary/5 p-3 text-xs">
                        <p className="font-semibold text-primary">Réponses au formulaire</p>
                        <div className="mt-1.5 grid gap-1.5 sm:grid-cols-2">
                          {Object.entries(customAnswers).map(([k, v]) => (
                            <p key={k}>
                              <span className="text-muted-foreground">{k.replace(/_/g, " ")} :</span>{" "}
                              <strong>{Array.isArray(v) ? v.join(", ") : typeof v === "boolean" ? (v ? "Oui" : "Non") : String(v ?? "—")}</strong>
                            </p>
                          ))}
                        </div>
                      </div>
                    ) : null}
                  </div>
                </div>
              </div>
            );
          })() : null}
        </DialogContent>
      </Dialog>

      {/* Centered Detail Popup Modal */}
      <Dialog open={Boolean(selected)} onOpenChange={(open) => { if (!open) setSelected(null); }}>
        <DialogContent className="max-h-[90vh] max-w-2xl overflow-y-auto">
          {selected ? (
            <div className="space-y-5">
              <DialogHeader>
                <div className="flex flex-wrap items-center gap-2">
                  <span className="rounded-md bg-secondary px-2.5 py-1 font-mono text-xs font-semibold">
                    {blank(selected.reference)}
                  </span>
                  <StatusPill value={bookingStatusLabel(selected.status, selected.viewed_at)} />
                  <span className="text-xs text-muted-foreground">
                    {kinds[selected.kind] ?? selected.kind} · Source : {blank(selected.source)}
                  </span>
                </div>
                <DialogTitle className="mt-2 text-xl">{selected.customer_name}</DialogTitle>
                <DialogDescription>
                  Créée le {new Date(selected.created_at).toLocaleString("fr-FR")} · {blank(selected.business_name)}
                </DialogDescription>
              </DialogHeader>

              {/* Quick Actions */}
              <div className="flex flex-wrap gap-2 rounded-xl bg-secondary/40 p-3">
                {selected.status === "pending" ? (
                  <>
                    <Button type="button" size="sm" onClick={() => void changeStatus(selected, "confirmed")}>Confirmer la demande</Button>
                    {selected.kind === "table" ? (
                      <Button type="button" size="sm" variant="outline" onClick={() => void changeStatus(selected, "refused")}>Refuser</Button>
                    ) : null}
                    <Button type="button" size="sm" variant="outline" onClick={() => void changeStatus(selected, "cancelled")}>Annuler</Button>
                  </>
                ) : null}
                {selected.status === "confirmed" ? (
                  <>
                    <Button type="button" size="sm" onClick={() => void changeStatus(selected, "completed")}>Marquer terminée</Button>
                    {selected.kind === "table" ? (
                      <Button type="button" size="sm" variant="outline" onClick={() => void changeStatus(selected, "no_show")}>Client absent</Button>
                    ) : null}
                    <Button type="button" size="sm" variant="outline" onClick={() => void changeStatus(selected, "cancelled")}>Annuler</Button>
                  </>
                ) : null}
                {contact?.href ? (
                  <a
                    className="inline-flex h-8 items-center gap-1.5 rounded-md border border-border bg-background px-3 text-xs font-medium hover:bg-muted"
                    href={contact.href}
                    target="_blank"
                    rel="noreferrer"
                  >
                    <ExternalLink className="h-3.5 w-3.5" />Contacter sur WhatsApp
                  </a>
                ) : null}
              </div>

              {/* Popup Tabs */}
              <div className="flex gap-1.5 border-b border-border pb-2">
                <Button type="button" size="sm" variant={popupTab === "details" ? "default" : "ghost"} onClick={() => setPopupTab("details")}>
                  <Sparkles className="mr-1.5 h-3.5 w-3.5" />Détails complets
                </Button>
                {selected.kind === "table" && (selected.status === "pending" || selected.status === "confirmed") ? (
                  <Button type="button" size="sm" variant={popupTab === "edit" ? "default" : "ghost"} onClick={() => setPopupTab("edit")}>
                    <Pencil className="mr-1.5 h-3.5 w-3.5" />Modifier
                  </Button>
                ) : null}
                {selected.kind === "table" ? (
                  <Button type="button" size="sm" variant={popupTab === "note" ? "default" : "ghost"} onClick={() => setPopupTab("note")}>
                    <MessageSquare className="mr-1.5 h-3.5 w-3.5" />Note interne
                  </Button>
                ) : null}
              </div>

              {popupTab === "details" ? (
                <div className="grid gap-4 sm:grid-cols-2">
                  <div className="space-y-2.5 rounded-xl border border-border p-4 text-sm">
                    <h4 className="flex items-center gap-1.5 font-semibold"><User className="h-4 w-4 text-primary" />Client & Contact</h4>
                    <div className="grid gap-1.5 text-xs">
                      <p><span className="text-muted-foreground">Nom :</span> <strong>{blank(selected.customer_name)}</strong></p>
                      <p><span className="text-muted-foreground">Téléphone / WhatsApp :</span> <strong>{contact?.label ?? "Non renseigné"}</strong></p>
                      <p><span className="text-muted-foreground">Statut :</span> <strong>{labelOf(bookingLabels, selected.status)}</strong></p>
                    </div>
                  </div>

                  <div className="space-y-2.5 rounded-xl border border-border p-4 text-sm">
                    <h4 className="flex items-center gap-1.5 font-semibold"><Calendar className="h-4 w-4 text-primary" />Créneau & Capacité</h4>
                    <div className="grid gap-1.5 text-xs">
                      <p><span className="text-muted-foreground">Date :</span> <strong>{blank(selected.reserved_on)}</strong></p>
                      <p><span className="text-muted-foreground">Heure :</span> <strong>{blank(selected.reserved_at)}</strong></p>
                      <p><span className="text-muted-foreground">Personnes :</span> <strong>{selected.guests ?? "Non renseigné"}</strong></p>
                      <p><span className="text-muted-foreground">Table assignée :</span> <strong>{blank(selected.table_name)}</strong></p>
                    </div>
                  </div>

                  <div className="space-y-2.5 rounded-xl border border-border p-4 text-sm sm:col-span-2">
                    <h4 className="font-semibold">Préférences & Demandes spéciales</h4>
                    <div className="grid gap-2 text-xs sm:grid-cols-2">
                      <p><span className="text-muted-foreground">Occasion :</span> <strong>{blank(selected.occasion)}</strong></p>
                      <p><span className="text-muted-foreground">Placement :</span> <strong>{blank(selected.seating_preference)}</strong></p>
                      <p><span className="text-muted-foreground">Type de table :</span> <strong>{blank(selected.table_preference || selected.table_zone)}</strong></p>
                      <p><span className="text-muted-foreground">Notes :</span> <strong>{blank(selected.notes)}</strong></p>
                    </div>
                    <div className="mt-2 rounded-lg bg-muted/50 p-3 text-xs">
                      <p className="font-medium text-muted-foreground">Demandes particulières du client</p>
                      <p className="mt-1 whitespace-pre-wrap text-foreground">{blank(selected.special_requests)}</p>
                    </div>
                    {selected.custom_answers && Object.keys(selected.custom_answers).length > 0 ? (
                      <div className="mt-2 rounded-lg border border-primary/20 bg-primary/5 p-3 text-xs">
                        <p className="font-semibold text-primary">Réponses au formulaire personnalisé</p>
                        <div className="mt-1.5 grid gap-1.5 sm:grid-cols-2">
                          {Object.entries(selected.custom_answers).map(([k, v]) => (
                            <p key={k}>
                              <span className="text-muted-foreground">{k.replace(/_/g, " ")} :</span>{" "}
                              <strong>{Array.isArray(v) ? v.join(", ") : typeof v === "boolean" ? (v ? "Oui" : "Non") : String(v ?? "—")}</strong>
                            </p>
                          ))}
                        </div>
                      </div>
                    ) : null}
                    {selected.internal_notes ? (
                      <div className="rounded-lg border border-amber-200 bg-amber-50/60 p-3 text-xs dark:border-amber-900 dark:bg-amber-950/30">
                        <p className="font-medium text-amber-800 dark:text-amber-300">Note interne équipe</p>
                        <p className="mt-1 whitespace-pre-wrap">{selected.internal_notes}</p>
                      </div>
                    ) : null}
                  </div>
                </div>
              ) : popupTab === "edit" ? (
                <div className="grid gap-3">
                  <div className="grid gap-3 sm:grid-cols-3">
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
                  </div>
                  <div className="grid gap-3 sm:grid-cols-3">
                    <label className="grid gap-1 text-sm">
                      <span>Occasion</span>
                      <input className={fieldClass} value={edit.occasion} onChange={(event) => setEdit({ ...edit, occasion: event.target.value })} />
                    </label>
                    <label className="grid gap-1 text-sm">
                      <span>Placement</span>
                      <input className={fieldClass} value={edit.seating_preference} onChange={(event) => setEdit({ ...edit, seating_preference: event.target.value })} />
                    </label>
                    <label className="grid gap-1 text-sm">
                      <span>Table</span>
                      <input className={fieldClass} value={edit.table_preference} onChange={(event) => setEdit({ ...edit, table_preference: event.target.value })} />
                    </label>
                  </div>
                  <label className="grid gap-1 text-sm">
                    <span>Demandes particulières</span>
                    <textarea className={fieldClass} rows={3} value={edit.special_requests} onChange={(event) => setEdit({ ...edit, special_requests: event.target.value })} />
                  </label>
                  <Button type="button" onClick={() => void saveEdit()}>Enregistrer les modifications</Button>
                </div>
              ) : (
                <div className="space-y-3">
                  <textarea
                    className={fieldClass}
                    rows={4}
                    value={noteDraft}
                    onChange={(event) => setNoteDraft(event.target.value)}
                    placeholder="Visible uniquement par votre équipe (ex. client VIP, allergie confirmée…)"
                  />
                  <Button type="button" onClick={() => void saveNote()}>Enregistrer la note interne</Button>
                </div>
              )}
            </div>
          ) : null}
        </DialogContent>
      </Dialog>
    </div>
  );
}
