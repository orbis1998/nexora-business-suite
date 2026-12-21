import { useEffect, useState, type FormEvent, type ReactNode } from "react";
import { toast } from "sonner";
import { FormBuilderPanel } from "@/components/nexora/form-builder";
import { FormCustomizationPanel } from "@/components/nexora/form-config-panel";
import { Panel, StatusPill, fieldClass } from "@/components/nexora/ui";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import {
  callRpc,
  fetchApartments,
  fetchBeauty,
  fetchHotel,
  fetchRestaurant,
  insertRow,
  removeRow,
  updateRow,
} from "@/lib/nexora/api";
import { bookingLabels, displayWhatsAppContact, dollarsToCents, formatMoney, labelOf, modeLabels, orderLabels, tableStateLabels } from "@/lib/nexora/labels";
import type { Category } from "@/lib/nexora/types";
import { getSupabase } from "@/lib/supabase/client";

const imageMimeByExt: Record<string, string> = {
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  png: "image/png",
  webp: "image/webp",
  avif: "image/avif",
};

async function uploadOfferImage(businessId: string, _folder: string, raw: FormDataEntryValue | null): Promise<string> {
  if (!(raw instanceof File) || raw.size === 0) return "";
  const extRaw = (raw.name.split(".").pop() || "jpg").replace(/[^a-z0-9]/gi, "").toLowerCase();
  const contentType = raw.type.startsWith("image/") ? (raw.type === "image/jpg" ? "image/jpeg" : raw.type) : (imageMimeByExt[extRaw] ?? "");
  if (!contentType) throw new Error("Format non accepté. Utilisez JPG, PNG, WebP ou AVIF.");
  if (raw.size > 15 * 1024 * 1024) throw new Error("L’image ne doit pas dépasser 15 Mo.");
  const supabase = getSupabase();
  if (!supabase) throw new Error("Stockage Supabase non configuré.");
  const { data: refreshed, error: sessionError } = await supabase.auth.getSession();
  if (sessionError || !refreshed.session) throw new Error("Session expirée. Reconnectez-vous, puis réessayez.");
  const ext = extRaw === "jpeg" ? "jpg" : (extRaw || "jpg");
  const path = `${businessId}/${crypto.randomUUID()}.${ext}`;
  const { error } = await supabase.storage.from("business-media").upload(path, raw, {
    contentType,
    cacheControl: "3600",
    upsert: false,
  });
  if (error) throw new Error(error.message || "Envoi de la photo impossible.");
  return path;
}

type RecordRow = Record<string, unknown> & { id: string };

function text(row: RecordRow, key: string) {
  const value = row[key];
  return value == null ? "" : String(value);
}

function cents(row: RecordRow, key: string) {
  const value = row[key];
  const amount = typeof value === "number" ? value : Number(value ?? 0);
  return Number.isFinite(amount) ? amount : 0;
}

function relatedName(row: RecordRow, key: string) {
  const value = row[key];
  if (Array.isArray(value)) return String((value[0] as { name?: string } | undefined)?.name ?? "");
  if (value && typeof value === "object" && "name" in value) return String((value as { name?: string }).name ?? "");
  return "";
}

async function run(action: () => Promise<void>, success: string, reload: () => Promise<void>) {
  try {
    await action();
    toast.success(success);
    await reload();
  } catch (error) {
    toast.error(error instanceof Error ? error.message : "Action impossible");
  }
}

function Field({ label, children }: { label: string; children: ReactNode }) {
  return <label className="grid gap-1 text-sm">{label}{children}</label>;
}

function Table({ headers, rows }: { headers: string[]; rows: ReactNode[][] }) {
  if (rows.length === 0) return <p className="text-sm text-muted-foreground">Aucun enregistrement pour le moment.</p>;
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-sm">
        <thead>
          <tr>{headers.map((header) => <th key={header} className="py-2 pr-3 text-left text-xs font-medium uppercase tracking-wide text-muted-foreground">{header}</th>)}</tr>
        </thead>
        <tbody>
          {rows.map((cells, index) => (
            <tr key={index} className="border-t border-border hover:bg-muted/40">
              {cells.map((cell, cellIndex) => <td key={cellIndex} className="py-3 pr-3 align-top">{cell}</td>)}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function StatusButtons({ status, options, labels, onPick }: { status: string; options: string[]; labels: Record<string, string>; onPick: (status: string) => void }) {
  if (options.length === 0) return <StatusPill value={labelOf(labels, status)} />;
  return (
    <div className="flex flex-wrap items-center gap-2">
      <StatusPill value={labelOf(labels, status)} />
      {options.map((option) => (
        <button key={option} type="button" className="text-xs font-medium text-primary underline" onClick={() => onPick(option)}>
          {labelOf(labels, option)}
        </button>
      ))}
    </div>
  );
}

const reservationFlow: Record<string, string[]> = {
  pending: ["confirmed", "cancelled"],
  confirmed: ["completed", "cancelled"],
};
const hotelFlow: Record<string, string[]> = {
  pending: ["confirmed", "cancelled"],
  confirmed: ["checked_in", "cancelled"],
  checked_in: ["checked_out"],
};
const orderFlow: Record<string, string[]> = {
  received: ["preparing", "cancelled"],
  preparing: ["ready", "cancelled"],
  ready: ["delivered", "cancelled"],
};

type OfferTable = "menu_items" | "room_types" | "hotel_spaces" | "listings" | "beauty_services";

function EditOfferDialog({
  businessId,
  table,
  row,
  onClose,
  reload,
}: {
  businessId: string;
  table: OfferTable;
  row: RecordRow | null;
  onClose: () => void;
  reload: () => Promise<void>;
}) {
  const [saving, setSaving] = useState(false);

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!row) return;
    const form = new FormData(event.currentTarget);
    setSaving(true);
    try {
      const uploadedPath = await uploadOfferImage(businessId, table, form.get("photo"));
      const patch: Record<string, unknown> = {
        name: valueOf(form, "name"),
        description: valueOf(form, "description"),
      };
      if (uploadedPath) patch["image_path"] = uploadedPath;
      if (table === "menu_items") {
        patch["category"] = valueOf(form, "category");
        patch["price_cents"] = dollarsToCents(valueOf(form, "price"));
      } else if (table === "room_types") {
        patch["nightly_cents"] = dollarsToCents(valueOf(form, "price"));
        patch["inventory"] = Number(valueOf(form, "inventory"));
        patch["capacity"] = Number(valueOf(form, "capacity") || "2");
        patch["beds"] = valueOf(form, "beds");
        patch["conditions"] = valueOf(form, "conditions");
      } else if (table === "hotel_spaces") {
        patch["space_type"] = valueOf(form, "space_type") || "conference";
        patch["price_cents"] = dollarsToCents(valueOf(form, "price"));
        patch["capacity"] = Number(valueOf(form, "capacity") || "20");
        patch["conditions"] = valueOf(form, "conditions");
      } else if (table === "listings") {
        patch["bedrooms"] = Number(valueOf(form, "bedrooms") || "1");
        patch["capacity"] = Number(valueOf(form, "capacity"));
        patch["nightly_cents"] = dollarsToCents(valueOf(form, "nightly"));
        patch["weekly_cents"] = dollarsToCents(valueOf(form, "weekly") || "0");
        patch["deposit_cents"] = dollarsToCents(valueOf(form, "deposit") || "0");
      } else if (table === "beauty_services") {
        patch["category"] = valueOf(form, "category");
        patch["duration_minutes"] = Number(valueOf(form, "duration"));
        patch["price_cents"] = dollarsToCents(valueOf(form, "price"));
      }
      await updateRow(table, row.id, patch);
      toast.success("Modifications enregistrées");
      await reload();
      onClose();
    } catch (caught) {
      toast.error(caught instanceof Error ? caught.message : "Modification impossible");
    } finally {
      setSaving(false);
    }
  }

  return (
    <Dialog open={Boolean(row)} onOpenChange={(open) => { if (!open) onClose(); }}>
      <DialogContent className="max-w-lg">
        {row ? (
          <form key={row.id} className="grid gap-3" onSubmit={(event) => void onSubmit(event)}>
            <DialogHeader>
              <DialogTitle>Modifier « {text(row, "name")} »</DialogTitle>
            </DialogHeader>
            <Field label="Nom"><input name="name" required defaultValue={text(row, "name")} className={fieldClass} /></Field>
            {table === "menu_items" || table === "beauty_services" ? (
              <Field label="Catégorie"><input name="category" defaultValue={text(row, "category")} className={fieldClass} /></Field>
            ) : null}
            {table === "menu_items" || table === "room_types" || table === "hotel_spaces" || table === "beauty_services" ? (
              <Field label={table === "room_types" ? "Tarif / nuit USD" : table === "hotel_spaces" ? "Tarif / jour USD" : "Prix USD"}>
                <input
                  name="price"
                  type="number"
                  min="0"
                  step="0.01"
                  required
                  defaultValue={(cents(row, table === "room_types" ? "nightly_cents" : "price_cents") / 100).toFixed(2)}
                  className={fieldClass}
                />
              </Field>
            ) : null}
            {table === "room_types" ? (
              <div className="grid gap-3 sm:grid-cols-3">
                <Field label="Inventaire"><input name="inventory" type="number" min="1" required defaultValue={text(row, "inventory")} className={fieldClass} /></Field>
                <Field label="Capacité (pers.)"><input name="capacity" type="number" min="1" defaultValue={text(row, "capacity") || "2"} className={fieldClass} /></Field>
                <Field label="Lits"><input name="beds" defaultValue={text(row, "beds")} placeholder="1 lit King" className={fieldClass} /></Field>
                <div className="sm:col-span-3">
                  <Field label="Conditions particulières"><input name="conditions" defaultValue={text(row, "conditions")} className={fieldClass} /></Field>
                </div>
              </div>
            ) : null}
            {table === "hotel_spaces" ? (
              <div className="grid gap-3 sm:grid-cols-2">
                <Field label="Type d'espace">
                  <select name="space_type" defaultValue={text(row, "space_type") || "conference"} className={fieldClass}>
                    <option value="conference">Salle de conférence</option>
                    <option value="reception">Salle de réception</option>
                    <option value="event">Espace événementiel</option>
                    <option value="restaurant">Restaurant / Salon privé</option>
                    <option value="pool">Piscine / Espace privatif</option>
                  </select>
                </Field>
                <Field label="Capacité (pers.)"><input name="capacity" type="number" min="1" defaultValue={text(row, "capacity") || "20"} className={fieldClass} /></Field>
                <div className="sm:col-span-2">
                  <Field label="Conditions particulières"><input name="conditions" defaultValue={text(row, "conditions")} className={fieldClass} /></Field>
                </div>
              </div>
            ) : null}
            {table === "beauty_services" ? (
              <Field label="Durée (min)"><input name="duration" type="number" min="1" required defaultValue={text(row, "duration_minutes")} className={fieldClass} /></Field>
            ) : null}
            {table === "listings" ? (
              <div className="grid gap-3 sm:grid-cols-2">
                <Field label="Chambres"><input name="bedrooms" type="number" min="0" defaultValue={text(row, "bedrooms") || "1"} className={fieldClass} /></Field>
                <Field label="Capacité"><input name="capacity" type="number" min="1" required defaultValue={text(row, "capacity")} className={fieldClass} /></Field>
                <Field label="Nuit USD"><input name="nightly" type="number" min="0" step="0.01" required defaultValue={(cents(row, "nightly_cents") / 100).toFixed(2)} className={fieldClass} /></Field>
                <Field label="Semaine USD"><input name="weekly" type="number" min="0" step="0.01" defaultValue={(cents(row, "weekly_cents") / 100).toFixed(2)} className={fieldClass} /></Field>
                <Field label="Caution USD"><input name="deposit" type="number" min="0" step="0.01" defaultValue={(cents(row, "deposit_cents") / 100).toFixed(2)} className={fieldClass} /></Field>
              </div>
            ) : null}
            <Field label="Description / Détails"><textarea name="description" rows={2} defaultValue={text(row, "description")} className={fieldClass} /></Field>
            <Field label={text(row, "image_path") ? "Remplacer la photo (optionnel)" : "Ajouter une photo (optionnel)"}>
              <input name="photo" type="file" accept="image/*" className={fieldClass} />
            </Field>
            <div className="mt-2 flex justify-end gap-2">
              <Button type="button" variant="outline" onClick={onClose}>Annuler</Button>
              <Button type="submit" disabled={saving}>{saving ? "Enregistrement…" : "Enregistrer"}</Button>
            </div>
          </form>
        ) : null}
      </DialogContent>
    </Dialog>
  );
}

export function BusinessWorkspace({ businessId, category, timezone }: { businessId: string; category: Category; timezone: string }) {
  return (
    <div className="grid gap-6">
      <FormBuilderPanel businessId={businessId} category={category} />
      <FormCustomizationPanel businessId={businessId} category={category} />
      {category === "restaurant" ? <RestaurantWorkspace businessId={businessId} /> : null}
      {category === "hotel" ? <HotelWorkspace businessId={businessId} /> : null}
      {category === "apartment" ? <ApartmentWorkspace businessId={businessId} /> : null}
      {category === "beauty" ? <BeautyWorkspace businessId={businessId} timezone={timezone} /> : null}
    </div>
  );
}

function RestaurantWorkspace({ businessId }: { businessId: string }) {
  const [tables, setTables] = useState<RecordRow[]>([]);
  const [menu, setMenu] = useState<RecordRow[]>([]);
  const [reservations, setReservations] = useState<RecordRow[]>([]);
  const [orders, setOrders] = useState<RecordRow[]>([]);
  const [editingMenu, setEditingMenu] = useState<RecordRow | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function reload() {
    try {
      const data = await fetchRestaurant(businessId);
      setTables(data.tables as RecordRow[]);
      setMenu(data.menu as RecordRow[]);
      setReservations(data.reservations as RecordRow[]);
      setOrders(data.orders as RecordRow[]);
      setError(null);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Chargement impossible");
    }
  }

  useEffect(() => {
    void reload();
  }, [businessId]);

  return (
    <div className="grid gap-6">
      {error ? <p className="text-sm text-destructive">{error}</p> : null}
      <Panel>
        <h2 className="font-semibold">Tables</h2>
        <Table
          headers={["Table", "Capacité", "Zone", "État", ""]}
          rows={tables.map((row) => [
            text(row, "name"),
            text(row, "capacity"),
            text(row, "zone"),
            <StatusPill key={row.id} value={labelOf(tableStateLabels, text(row, "state"))} />,
            <button key={`${row.id}-del`} type="button" className="text-xs text-destructive" onClick={() => void run(() => removeRow("restaurant_tables", row.id), "Table retirée", reload)}>Retirer</button>,
          ])}
        />
        <form className="mt-4 grid gap-3 sm:grid-cols-4" onSubmit={(event) => submitTable(event, businessId, reload)}>
          <Field label="Nom"><input name="name" required className={fieldClass} /></Field>
          <Field label="Capacité"><input name="capacity" type="number" min="1" required className={fieldClass} /></Field>
          <Field label="Zone"><input name="zone" className={fieldClass} /></Field>
          <Button type="submit" className="self-end">Ajouter</Button>
        </form>
      </Panel>
      <Panel>
        <h2 className="font-semibold">Menu & Plats (avec photos pour le carrousel)</h2>
        <p className="mb-3 text-sm text-muted-foreground">Ajoutez vos plats, leurs prix, descriptions et photos. Les commandes clients utilisent uniquement ces tarifs.</p>
        <Table
          headers={["Plat & détail", "Catégorie", "Prix", "Photo", "Disponible", ""]}
          rows={menu.map((row) => [
            <div key={`${row.id}-name`}>
              <div className="font-medium">{text(row, "name")}</div>
              {text(row, "description") ? <div className="text-xs text-muted-foreground">{text(row, "description")}</div> : null}
            </div>,
            text(row, "category") || "—",
            formatMoney(cents(row, "price_cents")),
            text(row, "image_path") ? <StatusPill value="Photo ✓" /> : <span className="text-xs text-muted-foreground">—</span>,
            text(row, "available") === "true" ? "Oui" : "Non",
            <div key={row.id} className="flex items-center gap-3">
              <button type="button" className="text-xs font-medium text-primary underline" onClick={() => setEditingMenu(row)}>Modifier</button>
              <button type="button" className="text-xs text-primary underline" onClick={() => void run(() => updateRow("menu_items", row.id, { available: text(row, "available") !== "true" }), "Menu mis à jour", reload)}>
                {text(row, "available") === "true" ? "Marquer épuisé" : "Remettre"}
              </button>
              <button type="button" className="text-xs text-destructive" onClick={() => void run(() => removeRow("menu_items", row.id), "Plat supprimé", reload)}>Supprimer</button>
            </div>,
          ])}
        />
        <form className="mt-4 grid gap-3 sm:grid-cols-3" onSubmit={(event) => submitMenu(event, businessId, reload)}>
          <Field label="Plat"><input name="name" required className={fieldClass} placeholder="Ex. Poulet Mayo" /></Field>
          <Field label="Catégorie"><input name="category" className={fieldClass} placeholder="Entrée, Plat, Boisson…" /></Field>
          <Field label="Prix USD"><input name="price" type="number" min="0" step="0.01" required className={fieldClass} /></Field>
          <Field label="Description / Ingrédients"><input name="description" className={fieldClass} placeholder="Accompagnements, sauce, portions…" /></Field>
          <Field label="Photo du plat (pour carrousel)"><input name="photo" type="file" accept="image/*" className={fieldClass} /></Field>
          <Button type="submit" className="self-end">Ajouter au menu</Button>
        </form>
        <EditOfferDialog businessId={businessId} table="menu_items" row={editingMenu} onClose={() => setEditingMenu(null)} reload={reload} />
      </Panel>
      <Panel>
        <h2 className="font-semibold">Réservations</h2>
        <Table
          headers={["Client", "Contact", "Date", "Heure", "Couverts", "Table", "Statut"]}
          rows={reservations.map((row) => [
            <div key={`${row.id}-client`}>
              <div>{text(row, "customer_name")}</div>
              {text(row, "notes") ? <div className="mt-1 text-xs text-muted-foreground">{text(row, "notes")}</div> : null}
            </div>,
            (() => {
              const phone = text(row, "customer_phone");
              const wa = text(row, "customer_wa_id");
              if (phone) return phone;
              if (wa && /@lid$/i.test(wa)) return "WhatsApp lié";
              return wa || "—";
            })(),
            text(row, "reserved_on"),
            text(row, "reserved_at").slice(0, 5),
            text(row, "guests"),
            relatedName(row, "restaurant_tables"),
            <StatusButtons key={row.id} status={text(row, "status")} options={reservationFlow[text(row, "status")] ?? []} labels={bookingLabels} onPick={(status) => void run(() => callRpc("set_table_reservation_status", { p_id: row.id, p_status: status }), "Réservation mise à jour", reload)} />,
          ])}
        />
        <form className="mt-4 grid gap-3 sm:grid-cols-3" onSubmit={(event) => submitReservation(event, businessId, reload)}>
          <Field label="Client"><input name="customer" required className={fieldClass} /></Field>
          <Field label="Date"><input name="date" type="date" required className={fieldClass} /></Field>
          <Field label="Heure"><input name="time" type="time" required className={fieldClass} /></Field>
          <Field label="Couverts"><input name="guests" type="number" min="1" required className={fieldClass} /></Field>
          <Field label="Table">
            <select name="table" required className={fieldClass}>
              <option value="">Choisir</option>
              {tables.map((table) => <option key={table.id} value={table.id}>{text(table, "name")} · {text(table, "capacity")}</option>)}
            </select>
          </Field>
          <Button type="submit" className="self-end">Créer la demande</Button>
        </form>
      </Panel>
      <Panel>
        <h2 className="font-semibold">Commandes</h2>
        <Table
          headers={["Réf.", "Client", "Contact", "Mode", "Total", "Statut"]}
          rows={orders.map((row) => [
            text(row, "ref"),
            <div key={`${row.id}-client`}>
              <div>{text(row, "customer_name")}</div>
              {text(row, "notes") ? <div className="mt-1 text-xs text-muted-foreground">{text(row, "notes")}</div> : null}
            </div>,
            displayWhatsAppContact(text(row, "customer_phone"), text(row, "customer_wa_id")).label,
            labelOf(modeLabels, text(row, "mode")),
            formatMoney(cents(row, "total_cents")),
            <StatusButtons key={row.id} status={text(row, "status")} options={orderFlow[text(row, "status")] ?? []} labels={orderLabels} onPick={(status) => void run(() => callRpc("set_food_order_status", { p_id: row.id, p_status: status }), "Commande mise à jour", reload)} />,
          ])}
        />
        <form className="mt-4 grid gap-3 sm:grid-cols-2" onSubmit={(event) => submitOrder(event, businessId, menu, reload)}>
          <Field label="Client"><input name="customer" required className={fieldClass} /></Field>
          <Field label="Mode">
            <select name="mode" className={fieldClass}>
              <option value="dine_in">Sur place</option>
              <option value="pickup">À emporter</option>
              <option value="delivery">Livraison</option>
            </select>
          </Field>
          <Field label="Plat">
            <select name="item" required className={fieldClass}>
              <option value="">Choisir un plat disponible</option>
              {menu.filter((item) => text(item, "available") === "true").map((item) => (
                <option key={item.id} value={item.id}>{text(item, "name")} · {formatMoney(cents(item, "price_cents"))}</option>
              ))}
            </select>
          </Field>
          <Field label="Quantité"><input name="quantity" type="number" min="1" defaultValue="1" required className={fieldClass} /></Field>
          <p className="text-sm text-muted-foreground sm:col-span-2">Le total est calculé par le serveur à partir du prix enregistré.</p>
          <Button type="submit" className="w-fit">Enregistrer la commande</Button>
        </form>
      </Panel>
    </div>
  );
}

function HotelWorkspace({ businessId }: { businessId: string }) {
  const [rooms, setRooms] = useState<RecordRow[]>([]);
  const [spaces, setSpaces] = useState<RecordRow[]>([]);
  const [stays, setStays] = useState<RecordRow[]>([]);
  const [spaceBookings, setSpaceBookings] = useState<RecordRow[]>([]);
  const [notes, setNotes] = useState<RecordRow[]>([]);
  const [editingRoom, setEditingRoom] = useState<RecordRow | null>(null);
  const [editingSpace, setEditingSpace] = useState<RecordRow | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function reload() {
    try {
      const data = await fetchHotel(businessId);
      setRooms(data.rooms as RecordRow[]);
      setSpaces((data.spaces ?? []) as RecordRow[]);
      setStays(data.stays as RecordRow[]);
      setSpaceBookings((data.spaceBookings ?? []) as RecordRow[]);
      setNotes(data.notes as RecordRow[]);
      setError(null);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Chargement impossible");
    }
  }
  useEffect(() => {
    void reload();
  }, [businessId]);

  return (
    <div className="grid gap-6">
      {error ? <p className="text-sm text-destructive">{error}</p> : null}
      <Panel>
        <h2 className="font-semibold">Catégorie 1 — Chambres (avec photos pour le carrousel)</h2>
        <p className="mb-3 text-sm text-muted-foreground">Standard, Supérieure, Deluxe, Suite… Présentées séparément des espaces événementiels.</p>
        <Table
          headers={["Chambre & détail", "Tarif / nuit", "Capacité / Inventaire", "Photo", "Actions"]}
          rows={rooms.map((row) => [
            <div key={`${row.id}-room`}>
              <div className="font-medium">{text(row, "name")}</div>
              {text(row, "description") ? <div className="text-xs text-muted-foreground">{text(row, "description")}</div> : null}
              {text(row, "beds") ? <div className="text-xs text-muted-foreground">Lits : {text(row, "beds")}</div> : null}
            </div>,
            formatMoney(cents(row, "nightly_cents")),
            `${text(row, "capacity") || "2"} pers. · ${text(row, "inventory")} unité(s)`,
            text(row, "image_path") ? <StatusPill value="Photo ✓" /> : <span className="text-xs text-muted-foreground">—</span>,
            <div key={row.id} className="flex items-center gap-3">
              <button type="button" className="text-xs font-medium text-primary underline" onClick={() => setEditingRoom(row)}>Modifier</button>
              <button type="button" className="text-xs text-primary underline" onClick={() => void run(() => updateRow("room_types", row.id, { published: text(row, "published") !== "true" }), "Chambre mise à jour", reload)}>
                {text(row, "published") === "true" ? "Masquer" : "Publier"}
              </button>
              <button type="button" className="text-xs text-destructive" onClick={() => void run(() => removeRow("room_types", row.id), "Chambre supprimée", reload)}>Supprimer</button>
            </div>,
          ])}
        />
        <form className="mt-4 grid gap-3 sm:grid-cols-3" onSubmit={(event) => submitRoom(event, businessId, reload)}>
          <Field label="Type de chambre"><input name="name" required className={fieldClass} placeholder="Suite VIP, Chambre Deluxe…" /></Field>
          <Field label="Tarif / nuit USD"><input name="price" type="number" min="0" step="0.01" required className={fieldClass} /></Field>
          <Field label="Inventaire"><input name="inventory" type="number" min="1" required className={fieldClass} /></Field>
          <Field label="Capacité (pers.)"><input name="capacity" type="number" min="1" defaultValue="2" className={fieldClass} /></Field>
          <Field label="Lits"><input name="beds" className={fieldClass} placeholder="1 lit King, 2 lits jumeaux…" /></Field>
          <Field label="Description / Équipements"><input name="description" className={fieldClass} placeholder="Climatisation, Wi-Fi, petit-déjeuner…" /></Field>
          <Field label="Conditions particulières"><input name="conditions" className={fieldClass} placeholder="Check-in 14h, annulation 24h…" /></Field>
          <Field label="Photo de la chambre"><input name="photo" type="file" accept="image/*" className={fieldClass} /></Field>
          <Button type="submit" className="self-end">Ajouter la chambre</Button>
        </form>
        <EditOfferDialog businessId={businessId} table="room_types" row={editingRoom} onClose={() => setEditingRoom(null)} reload={reload} />
      </Panel>

      <Panel>
        <h2 className="font-semibold">Catégorie 2 — Espaces & services réservables (Salles, Conférences, Événements)</h2>
        <p className="mb-3 text-sm text-muted-foreground">Salle de conférence, salle de réception, espace événementiel, piscine privative… Distincts des chambres dans le carrousel NEXORA.</p>
        <Table
          headers={["Espace & détail", "Type", "Tarif", "Capacité", "Photo", "Actions"]}
          rows={spaces.map((row) => [
            <div key={`${row.id}-space`}>
              <div className="font-medium">{text(row, "name")}</div>
              {text(row, "description") ? <div className="text-xs text-muted-foreground">{text(row, "description")}</div> : null}
            </div>,
            text(row, "space_type") || "conference",
            formatMoney(cents(row, "price_cents")),
            `${text(row, "capacity") || "20"} pers.`,
            text(row, "image_path") ? <StatusPill value="Photo ✓" /> : <span className="text-xs text-muted-foreground">—</span>,
            <div key={row.id} className="flex items-center gap-3">
              <button type="button" className="text-xs font-medium text-primary underline" onClick={() => setEditingSpace(row)}>Modifier</button>
              <button type="button" className="text-xs text-primary underline" onClick={() => void run(() => updateRow("hotel_spaces", row.id, { published: text(row, "published") !== "true" }), "Espace mis à jour", reload)}>
                {text(row, "published") === "true" ? "Masquer" : "Publier"}
              </button>
              <button type="button" className="text-xs text-destructive" onClick={() => void run(() => removeRow("hotel_spaces", row.id), "Espace supprimé", reload)}>Supprimer</button>
            </div>,
          ])}
        />
        <form className="mt-4 grid gap-3 sm:grid-cols-3" onSubmit={(event) => submitHotelSpace(event, businessId, reload)}>
          <Field label="Nom de l'espace"><input name="name" required className={fieldClass} placeholder="Salle Congo, Piscine privative…" /></Field>
          <Field label="Type d'espace">
            <select name="space_type" className={fieldClass} defaultValue="conference">
              <option value="conference">Salle de conférence</option>
              <option value="reception">Salle de réception</option>
              <option value="event">Espace événementiel</option>
              <option value="restaurant">Restaurant / Salon privé</option>
              <option value="pool">Piscine / Espace privatif</option>
            </select>
          </Field>
          <Field label="Tarif USD"><input name="price" type="number" min="0" step="0.01" required className={fieldClass} /></Field>
          <Field label="Capacité (pers.)"><input name="capacity" type="number" min="1" defaultValue="30" required className={fieldClass} /></Field>
          <Field label="Description / Équipements"><input name="description" className={fieldClass} placeholder="Projecteur, sono, climatisation, traiteur…" /></Field>
          <Field label="Photo de l'espace"><input name="photo" type="file" accept="image/*" className={fieldClass} /></Field>
          <Button type="submit" className="self-end">Ajouter l’espace</Button>
        </form>
        <EditOfferDialog businessId={businessId} table="hotel_spaces" row={editingSpace} onClose={() => setEditingSpace(null)} reload={reload} />
      </Panel>

      {spaceBookings.length > 0 ? (
        <Panel>
          <h2 className="font-semibold">Demandes d’espaces & salles</h2>
          <Table
            headers={["Réf.", "Client", "Espace", "Date", "Participants", "Statut"]}
            rows={spaceBookings.map((row) => [
              text(row, "reference"),
              text(row, "customer_name"),
              relatedName(row, "hotel_spaces"),
              `${text(row, "event_date")} ${text(row, "start_time").slice(0, 5)}`.trim(),
              text(row, "guests"),
              <StatusButtons key={row.id} status={text(row, "status")} options={reservationFlow[text(row, "status")] ?? []} labels={bookingLabels} onPick={(status) => void run(() => callRpc("set_space_booking_status", { p_id: row.id, p_status: status }), "Statut mis à jour", reload)} />,
            ])}
          />
        </Panel>
      ) : null}

      <StayPanel
        title="Séjours chambres"
        stays={stays}
        options={rooms.filter((room) => text(room, "published") === "true")}
        optionKey="room_types"
        flow={hotelFlow}
        rpc="set_hotel_stay_status"
        reload={reload}
        onCreate={(event) => submitStay(event, "create_hotel_stay", "p_room_type_id", businessId, reload)}
      />
      <NotesPanel businessId={businessId} kind="cancellation" title="Conditions d'annulation" notes={notes} reload={reload} />
    </div>
  );
}

function ApartmentWorkspace({ businessId }: { businessId: string }) {
  const [listings, setListings] = useState<RecordRow[]>([]);
  const [stays, setStays] = useState<RecordRow[]>([]);
  const [notes, setNotes] = useState<RecordRow[]>([]);
  const [editingListing, setEditingListing] = useState<RecordRow | null>(null);
  const [error, setError] = useState<string | null>(null);
  async function reload() {
    try {
      const data = await fetchApartments(businessId);
      setListings(data.listings as RecordRow[]);
      setStays(data.stays as RecordRow[]);
      setNotes(data.notes as RecordRow[]);
      setError(null);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Chargement impossible");
    }
  }
  useEffect(() => {
    void reload();
  }, [businessId]);
  return (
    <div className="grid gap-6">
      {error ? <p className="text-sm text-destructive">{error}</p> : null}
      <Panel>
        <h2 className="font-semibold">Logements (avec photos pour le carrousel)</h2>
        <Table
          headers={["Logement & détail", "Capacité", "Nuit", "Semaine", "Caution", "Photo", "Publié"]}
          rows={listings.map((row) => [
            <div key={`${row.id}-apt`}>
              <div className="font-medium">{text(row, "name")}</div>
              {text(row, "description") ? <div className="text-xs text-muted-foreground">{text(row, "description")}</div> : null}
            </div>,
            text(row, "capacity"),
            formatMoney(cents(row, "nightly_cents")),
            formatMoney(cents(row, "weekly_cents")),
            formatMoney(cents(row, "deposit_cents")),
            text(row, "image_path") ? <StatusPill value="Photo ✓" /> : <span className="text-xs text-muted-foreground">—</span>,
            <div key={row.id} className="flex items-center gap-3">
              <button type="button" className="text-xs font-medium text-primary underline" onClick={() => setEditingListing(row)}>Modifier</button>
              <button type="button" className="text-xs text-primary underline" onClick={() => void run(() => updateRow("listings", row.id, { published: text(row, "published") !== "true" }), "Logement mis à jour", reload)}>
                {text(row, "published") === "true" ? "Masquer" : "Publier"}
              </button>
              <button type="button" className="text-xs text-destructive" onClick={() => void run(() => removeRow("listings", row.id), "Logement supprimé", reload)}>Supprimer</button>
            </div>,
          ])}
        />
        <form className="mt-4 grid gap-3 sm:grid-cols-3" onSubmit={(event) => submitListing(event, businessId, reload)}>
          <Field label="Nom"><input name="name" required className={fieldClass} placeholder="Appartement 2 chambres Gombe…" /></Field>
          <Field label="Chambres"><input name="bedrooms" type="number" min="0" defaultValue="1" className={fieldClass} /></Field>
          <Field label="Capacité"><input name="capacity" type="number" min="1" required className={fieldClass} /></Field>
          <Field label="Nuit USD"><input name="nightly" type="number" min="0" step="0.01" required className={fieldClass} /></Field>
          <Field label="Semaine USD"><input name="weekly" type="number" min="0" step="0.01" className={fieldClass} /></Field>
          <Field label="Caution USD"><input name="deposit" type="number" min="0" step="0.01" className={fieldClass} /></Field>
          <Field label="Description / Détails"><input name="description" className={fieldClass} placeholder="Wi-Fi, groupe électrogène, piscine…" /></Field>
          <Field label="Photo du logement"><input name="photo" type="file" accept="image/*" className={fieldClass} /></Field>
          <Button type="submit" className="self-end">Ajouter le logement</Button>
        </form>
        <EditOfferDialog businessId={businessId} table="listings" row={editingListing} onClose={() => setEditingListing(null)} reload={reload} />
      </Panel>
      <StayPanel
        title="Réservations"
        stays={stays}
        options={listings.filter((listing) => text(listing, "published") === "true")}
        optionKey="listings"
        flow={reservationFlow}
        rpc="set_listing_stay_status"
        reload={reload}
        onCreate={(event) => submitStay(event, "create_listing_stay", "p_listing_id", businessId, reload)}
      />
      <NotesPanel businessId={businessId} kind="house_rule" title="Règlement intérieur" notes={notes} reload={reload} />
    </div>
  );
}

function BeautyWorkspace({ businessId, timezone }: { businessId: string; timezone: string }) {
  const [services, setServices] = useState<RecordRow[]>([]);
  const [staff, setStaff] = useState<RecordRow[]>([]);
  const [appointments, setAppointments] = useState<RecordRow[]>([]);
  const [editingService, setEditingService] = useState<RecordRow | null>(null);
  const [error, setError] = useState<string | null>(null);
  async function reload() {
    try {
      const data = await fetchBeauty(businessId);
      setServices(data.services as RecordRow[]);
      setStaff(data.staff as RecordRow[]);
      setAppointments(data.appointments as RecordRow[]);
      setError(null);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Chargement impossible");
    }
  }
  useEffect(() => {
    void reload();
  }, [businessId]);
  const formatter = new Intl.DateTimeFormat("fr-FR", { timeZone: timezone, dateStyle: "medium", timeStyle: "short" });
  return (
    <div className="grid gap-6">
      {error ? <p className="text-sm text-destructive">{error}</p> : null}
      <Panel>
        <h2 className="font-semibold">Prestations (avec photos pour le carrousel)</h2>
        <Table
          headers={["Prestation & détail", "Durée", "Prix", "Photo", "Active", ""]}
          rows={services.map((row) => [
            <div key={`${row.id}-svc`}>
              <div className="font-medium">{text(row, "name")}</div>
              {text(row, "description") ? <div className="text-xs text-muted-foreground">{text(row, "description")}</div> : null}
            </div>,
            `${text(row, "duration_minutes")} min`,
            formatMoney(cents(row, "price_cents")),
            text(row, "image_path") ? <StatusPill value="Photo ✓" /> : <span className="text-xs text-muted-foreground">—</span>,
            text(row, "active") === "true" ? "Oui" : "Non",
            <div key={row.id} className="flex items-center gap-3">
              <button type="button" className="text-xs font-medium text-primary underline" onClick={() => setEditingService(row)}>Modifier</button>
              <button type="button" className="text-xs text-primary underline" onClick={() => void run(() => updateRow("beauty_services", row.id, { active: text(row, "active") !== "true" }), "Prestation mise à jour", reload)}>
                {text(row, "active") === "true" ? "Désactiver" : "Activer"}
              </button>
              <button type="button" className="text-xs text-destructive" onClick={() => void run(() => removeRow("beauty_services", row.id), "Prestation supprimée", reload)}>Supprimer</button>
            </div>,
          ])}
        />
        <form className="mt-4 grid gap-3 sm:grid-cols-3" onSubmit={(event) => submitService(event, businessId, reload)}>
          <Field label="Prestation"><input name="name" required className={fieldClass} placeholder="Coiffure, Soin visage, Massage…" /></Field>
          <Field label="Catégorie"><input name="category" className={fieldClass} /></Field>
          <Field label="Durée (min)"><input name="duration" type="number" min="1" required className={fieldClass} /></Field>
          <Field label="Prix USD"><input name="price" type="number" min="0" step="0.01" required className={fieldClass} /></Field>
          <Field label="Description / Détails"><input name="description" className={fieldClass} placeholder="Produits utilisés, inclus dans le forfait…" /></Field>
          <Field label="Photo de la prestation"><input name="photo" type="file" accept="image/*" className={fieldClass} /></Field>
          <Button type="submit" className="w-fit">Ajouter la prestation</Button>
        </form>
        <EditOfferDialog businessId={businessId} table="beauty_services" row={editingService} onClose={() => setEditingService(null)} reload={reload} />
      </Panel>
      <Panel>
        <h2 className="font-semibold">Équipe</h2>
        <Table headers={["Nom", "Spécialité", "Horaires", "Active"]} rows={staff.map((row) => [text(row, "name"), text(row, "specialty"), text(row, "hours_text"), text(row, "active") === "true" ? "Oui" : "Non"])} />
        <form className="mt-4 grid gap-3 sm:grid-cols-3" onSubmit={(event) => submitStaff(event, businessId, reload)}>
          <Field label="Nom"><input name="name" required className={fieldClass} /></Field>
          <Field label="Spécialité"><input name="specialty" className={fieldClass} /></Field>
          <Field label="Horaires"><input name="hours" className={fieldClass} /></Field>
          <Button type="submit" className="w-fit">Ajouter</Button>
        </form>
      </Panel>
      <Panel>
        <h2 className="font-semibold">Rendez-vous</h2>
        <p className="mb-3 text-sm text-muted-foreground">Le serveur bloque un créneau sur toute la durée de la prestation.</p>
        <Table
          headers={["Client", "Prestation", "Avec", "Horaire", "Statut"]}
          rows={appointments.map((row) => [
            text(row, "customer_name"),
            relatedName(row, "beauty_services"),
            relatedName(row, "staff_members"),
            formatter.format(new Date(text(row, "starts_at"))),
            <StatusButtons key={row.id} status={text(row, "status")} options={reservationFlow[text(row, "status")] ?? []} labels={bookingLabels} onPick={(status) => void run(() => callRpc("set_appointment_status", { p_id: row.id, p_status: status }), "Rendez-vous mis à jour", reload)} />,
          ])}
        />
        <form className="mt-4 grid gap-3 sm:grid-cols-3" onSubmit={(event) => submitAppointment(event, businessId, reload)}>
          <Field label="Client"><input name="customer" required className={fieldClass} /></Field>
          <Field label="Prestation">
            <select name="service" required className={fieldClass}>
              <option value="">Choisir</option>
              {services.filter((service) => text(service, "active") === "true").map((service) => <option key={service.id} value={service.id}>{text(service, "name")}</option>)}
            </select>
          </Field>
          <Field label="Avec">
            <select name="staff" required className={fieldClass}>
              <option value="">Choisir</option>
              {staff.filter((person) => text(person, "active") === "true").map((person) => <option key={person.id} value={person.id}>{text(person, "name")}</option>)}
            </select>
          </Field>
          <Field label="Date"><input name="date" type="date" required className={fieldClass} /></Field>
          <Field label="Heure"><input name="time" type="time" required className={fieldClass} /></Field>
          <Button type="submit" className="self-end">Créer le rendez-vous</Button>
        </form>
      </Panel>
    </div>
  );
}

function StayPanel({ title, stays, options, optionKey, flow, rpc, reload, onCreate }: { title: string; stays: RecordRow[]; options: RecordRow[]; optionKey: string; flow: Record<string, string[]>; rpc: string; reload: () => Promise<void>; onCreate: (event: FormEvent<HTMLFormElement>) => void }) {
  return (
    <Panel>
      <h2 className="font-semibold">{title}</h2>
      <Table
        headers={["Client", "Offre", "Arrivée", "Départ", "Statut"]}
        rows={stays.map((row) => [
          text(row, "customer_name"),
          relatedName(row, optionKey),
          text(row, "arrival"),
          text(row, "departure"),
          <StatusButtons key={row.id} status={text(row, "status")} options={flow[text(row, "status")] ?? []} labels={bookingLabels} onPick={(status) => void run(() => callRpc(rpc, { p_id: row.id, p_status: status }), "Séjour mis à jour", reload)} />,
        ])}
      />
      <form className="mt-4 grid gap-3 sm:grid-cols-2" onSubmit={onCreate}>
        <Field label="Client"><input name="customer" required className={fieldClass} /></Field>
        <Field label="Offre">
          <select name="offer" required className={fieldClass}>
            <option value="">Choisir une offre publiée</option>
            {options.map((option) => <option key={option.id} value={option.id}>{text(option, "name")}</option>)}
          </select>
        </Field>
        <Field label="Arrivée"><input name="arrival" type="date" required className={fieldClass} /></Field>
        <Field label="Départ"><input name="departure" type="date" required className={fieldClass} /></Field>
        <Button type="submit" className="w-fit">Créer la demande</Button>
      </form>
    </Panel>
  );
}

function NotesPanel({ businessId, kind, title, notes, reload }: { businessId: string; kind: string; title: string; notes: RecordRow[]; reload: () => Promise<void> }) {
  return (
    <Panel>
      <h2 className="font-semibold">{title}</h2>
      <Table headers={["Règle", "Détail"]} rows={notes.map((note) => [text(note, "title"), text(note, "body")])} />
      <form className="mt-4 grid gap-3" onSubmit={(event) => submitNote(event, businessId, kind, reload)}>
        <Field label="Titre"><input name="title" required className={fieldClass} /></Field>
        <Field label="Détail"><textarea name="body" className={fieldClass} /></Field>
        <Button type="submit" className="w-fit">Ajouter</Button>
      </form>
    </Panel>
  );
}

function valueOf(form: FormData, key: string) {
  return String(form.get(key) ?? "");
}

function submitTable(event: FormEvent<HTMLFormElement>, businessId: string, reload: () => Promise<void>) {
  event.preventDefault();
  const formElement = event.currentTarget;
  const form = new FormData(formElement);
  void run(async () => {
    await insertRow("restaurant_tables", { business_id: businessId, name: valueOf(form, "name"), capacity: Number(valueOf(form, "capacity")), zone: valueOf(form, "zone") });
    formElement.reset();
  }, "Table ajoutée", reload);
}

function submitMenu(event: FormEvent<HTMLFormElement>, businessId: string, reload: () => Promise<void>) {
  event.preventDefault();
  const formElement = event.currentTarget;
  const form = new FormData(formElement);
  void run(async () => {
    const imagePath = await uploadOfferImage(businessId, "menu", form.get("photo"));
    await insertRow("menu_items", {
      business_id: businessId,
      name: valueOf(form, "name"),
      category: valueOf(form, "category"),
      description: valueOf(form, "description"),
      image_path: imagePath,
      price_cents: dollarsToCents(valueOf(form, "price")),
      available: true,
    });
    formElement.reset();
  }, "Plat ajouté au menu", reload);
}

function submitReservation(event: FormEvent<HTMLFormElement>, businessId: string, reload: () => Promise<void>) {
  event.preventDefault();
  const formElement = event.currentTarget;
  const form = new FormData(formElement);
  void run(async () => {
    await callRpc("create_table_reservation", {
      p_business_id: businessId,
      p_table_id: valueOf(form, "table"),
      p_customer_name: valueOf(form, "customer"),
      p_reserved_on: valueOf(form, "date"),
      p_reserved_at: valueOf(form, "time"),
      p_guests: Number(valueOf(form, "guests")),
    });
    formElement.reset();
  }, "Demande enregistrée", reload);
}

function submitOrder(event: FormEvent<HTMLFormElement>, businessId: string, menu: RecordRow[], reload: () => Promise<void>) {
  event.preventDefault();
  const formElement = event.currentTarget;
  const form = new FormData(formElement);
  const itemId = valueOf(form, "item");
  if (!menu.some((item) => item.id === itemId)) {
    toast.error("Choisis un plat enregistré");
    return;
  }
  void run(async () => {
    await callRpc("create_food_order", {
      p_business_id: businessId,
      p_customer_name: valueOf(form, "customer"),
      p_mode: valueOf(form, "mode"),
      p_items: [{ menu_item_id: itemId, quantity: Number(valueOf(form, "quantity")) }],
    });
    formElement.reset();
  }, "Commande enregistrée", reload);
}

function submitRoom(event: FormEvent<HTMLFormElement>, businessId: string, reload: () => Promise<void>) {
  event.preventDefault();
  const formElement = event.currentTarget;
  const form = new FormData(formElement);
  void run(async () => {
    const imagePath = await uploadOfferImage(businessId, "room", form.get("photo"));
    await insertRow("room_types", {
      business_id: businessId,
      name: valueOf(form, "name"),
      description: valueOf(form, "description"),
      image_path: imagePath,
      nightly_cents: dollarsToCents(valueOf(form, "price")),
      inventory: Number(valueOf(form, "inventory")),
      capacity: Number(valueOf(form, "capacity") || "2"),
      beds: valueOf(form, "beds"),
      conditions: valueOf(form, "conditions"),
      published: true,
    });
    formElement.reset();
  }, "Type de chambre ajouté", reload);
}

function submitHotelSpace(event: FormEvent<HTMLFormElement>, businessId: string, reload: () => Promise<void>) {
  event.preventDefault();
  const formElement = event.currentTarget;
  const form = new FormData(formElement);
  void run(async () => {
    const imagePath = await uploadOfferImage(businessId, "space", form.get("photo"));
    await insertRow("hotel_spaces", {
      business_id: businessId,
      name: valueOf(form, "name"),
      space_type: valueOf(form, "space_type") || "conference",
      description: valueOf(form, "description"),
      image_path: imagePath,
      price_cents: dollarsToCents(valueOf(form, "price")),
      capacity: Number(valueOf(form, "capacity") || "20"),
      published: true,
    });
    formElement.reset();
  }, "Espace ajouté au catalogue", reload);
}

function submitListing(event: FormEvent<HTMLFormElement>, businessId: string, reload: () => Promise<void>) {
  event.preventDefault();
  const formElement = event.currentTarget;
  const form = new FormData(formElement);
  void run(async () => {
    const imagePath = await uploadOfferImage(businessId, "listing", form.get("photo"));
    await insertRow("listings", {
      business_id: businessId,
      name: valueOf(form, "name"),
      description: valueOf(form, "description"),
      image_path: imagePath,
      bedrooms: Number(valueOf(form, "bedrooms") || "1"),
      capacity: Number(valueOf(form, "capacity")),
      nightly_cents: dollarsToCents(valueOf(form, "nightly")),
      weekly_cents: dollarsToCents(valueOf(form, "weekly") || "0"),
      deposit_cents: dollarsToCents(valueOf(form, "deposit") || "0"),
      published: true,
    });
    formElement.reset();
  }, "Logement ajouté", reload);
}

function submitStay(event: FormEvent<HTMLFormElement>, rpc: string, offerKey: string, businessId: string, reload: () => Promise<void>) {
  event.preventDefault();
  const formElement = event.currentTarget;
  const form = new FormData(formElement);
  void run(async () => {
    await callRpc(rpc, {
      p_business_id: businessId,
      [offerKey]: valueOf(form, "offer"),
      p_customer_name: valueOf(form, "customer"),
      p_arrival: valueOf(form, "arrival"),
      p_departure: valueOf(form, "departure"),
    });
    formElement.reset();
  }, "Demande enregistrée", reload);
}

function submitService(event: FormEvent<HTMLFormElement>, businessId: string, reload: () => Promise<void>) {
  event.preventDefault();
  const formElement = event.currentTarget;
  const form = new FormData(formElement);
  void run(async () => {
    const imagePath = await uploadOfferImage(businessId, "service", form.get("photo"));
    await insertRow("beauty_services", {
      business_id: businessId,
      name: valueOf(form, "name"),
      category: valueOf(form, "category"),
      description: valueOf(form, "description"),
      image_path: imagePath,
      duration_minutes: Number(valueOf(form, "duration")),
      price_cents: dollarsToCents(valueOf(form, "price")),
      active: true,
    });
    formElement.reset();
  }, "Prestation ajoutée", reload);
}

function submitStaff(event: FormEvent<HTMLFormElement>, businessId: string, reload: () => Promise<void>) {
  event.preventDefault();
  const formElement = event.currentTarget;
  const form = new FormData(formElement);
  void run(async () => {
    await insertRow("staff_members", {
      business_id: businessId,
      name: valueOf(form, "name"),
      specialty: valueOf(form, "specialty"),
      hours_text: valueOf(form, "hours"),
      active: true,
    });
    formElement.reset();
  }, "Membre ajouté", reload);
}

function submitAppointment(event: FormEvent<HTMLFormElement>, businessId: string, reload: () => Promise<void>) {
  event.preventDefault();
  const formElement = event.currentTarget;
  const form = new FormData(formElement);
  void run(async () => {
    await callRpc("create_appointment", {
      p_business_id: businessId,
      p_service_id: valueOf(form, "service"),
      p_staff_id: valueOf(form, "staff"),
      p_customer_name: valueOf(form, "customer"),
      p_on: valueOf(form, "date"),
      p_at: valueOf(form, "time"),
    });
    formElement.reset();
  }, "Rendez-vous enregistré", reload);
}

function submitNote(event: FormEvent<HTMLFormElement>, businessId: string, kind: string, reload: () => Promise<void>) {
  event.preventDefault();
  const formElement = event.currentTarget;
  const form = new FormData(formElement);
  void run(async () => {
    await insertRow("business_notes", { business_id: businessId, kind, title: valueOf(form, "title"), body: valueOf(form, "body") });
    formElement.reset();
  }, "Règle ajoutée", reload);
}
