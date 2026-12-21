import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useMemo, useState } from "react";
import { PageHeader, Panel, fieldClass } from "@/components/nexora/ui";
import { Button } from "@/components/ui/button";
import { fetchRpc } from "@/lib/nexora/api";
import { formatMoney } from "@/lib/nexora/labels";

export const Route = createFileRoute("/r/$token")({ component: BookingFormPage });

type OfferOption = { id: string; label: string; price_cents?: number };
type MenuItemOption = { id: string; name: string; category: string; description?: string; price_cents: number };
type FormConfig = {
  occasions?: string[];
  seating_options?: string[];
  instructions?: string;
  allow_orders?: boolean;
};

type FormMeta = {
  token: string;
  business_id: string;
  business_name: string;
  category: string;
  city: string;
  commune: string;
  customer_phone: string;
  expires_at: string;
  options?: OfferOption[] | null;
  staff?: OfferOption[] | null;
  menu_items?: MenuItemOption[] | null;
  form_config?: FormConfig | null;
  menu_pdf_path?: string | null;
};

const defaultOccasions = ["Dîner", "Déjeuner", "Anniversaire", "Dîner romantique", "Affaires", "Famille", "Groupe"];
const defaultSeating = ["Intérieur", "Terrasse / Extérieur", "VIP", "Près de la fenêtre"];

function BookingFormPage() {
  const { token } = Route.useParams();
  const [meta, setMeta] = useState<FormMeta | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<{ reference: string; total_cents?: number } | null>(null);
  const [saving, setSaving] = useState(false);
  const [restaurantMode, setRestaurantMode] = useState<"reservation" | "order">("reservation");
  const [cart, setCart] = useState<Record<string, number>>({});

  useEffect(() => {
    void fetchRpc<FormMeta>("get_booking_form_token", { p_token: token })
      .then(setMeta)
      .catch((caught: unknown) => setError(caught instanceof Error ? caught.message : "Lien invalide"));
  }, [token]);

  const menuItems = meta?.menu_items ?? [];
  const allowOrders = meta?.category === "restaurant" && menuItems.length > 0 && meta?.form_config?.allow_orders !== false;
  const occasions = (meta?.form_config?.occasions?.length ? meta.form_config.occasions : defaultOccasions);
  const seatingOptions = (meta?.form_config?.seating_options?.length ? meta.form_config.seating_options : defaultSeating);

  const orderTotalCents = useMemo(
    () => menuItems.reduce((sum, item) => sum + item.price_cents * (cart[item.id] ?? 0), 0),
    [menuItems, cart],
  );

  function setQty(id: string, delta: number) {
    setCart((current) => {
      const next = Math.max(0, Math.min(50, (current[id] ?? 0) + delta));
      if (next === 0) {
        const copy = { ...current };
        delete copy[id];
        return copy;
      }
      return { ...current, [id]: next };
    });
  }

  async function onSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!meta) return;
    const form = new FormData(event.currentTarget);
    setSaving(true);
    setError(null);
    try {
      const orderItems = Object.entries(cart)
        .filter(([, qty]) => qty > 0)
        .map(([menu_item_id, quantity]) => ({ menu_item_id, quantity }));

      if (meta.category === "restaurant" && restaurantMode === "order" && orderItems.length === 0) {
        setError("Sélectionnez au moins un plat du menu.");
        setSaving(false);
        return;
      }

      const result = await fetchRpc<{ reservation_id: string; reference: string; total_cents?: number }>("submit_booking_form_token", {
        p_token: token,
        p_customer_name: String(form.get("name") ?? ""),
        p_payload: {
          kind: meta.category === "restaurant" ? restaurantMode : "reservation",
          mode: String(form.get("mode") ?? "pickup"),
          items: orderItems,
          date: String(form.get("date") ?? ""),
          time: String(form.get("time") ?? ""),
          arrival: String(form.get("arrival") ?? ""),
          departure: String(form.get("departure") ?? ""),
          guests: Number(form.get("guests") ?? 0),
          offer_id: String(form.get("offer_id") ?? ""),
          staff_id: String(form.get("staff_id") ?? ""),
          table_preference: String(form.get("table_preference") ?? ""),
          seating_preference: String(form.get("seating_preference") ?? ""),
          occasion: String(form.get("occasion") ?? ""),
          special_requests: String(form.get("special_requests") ?? ""),
          contact: String(form.get("contact") ?? meta.customer_phone ?? ""),
        },
      });
      setDone({ reference: result.reference, total_cents: result.total_cents });
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Envoi impossible");
    } finally {
      setSaving(false);
    }
  }

  return (
    <main className="mx-auto max-w-xl p-6">
      <PageHeader
        title={meta ? meta.business_name : "Réservation NEXORA"}
        description="Formulaire sécurisé pour finaliser votre demande et recevoir votre confirmation sur WhatsApp."
      />
      {done ? (
        <Panel>
          <p className="text-sm font-medium text-emerald-700 dark:text-emerald-400">Votre demande a bien été enregistrée.</p>
          <p className="mt-2 text-lg font-semibold">Référence {done.reference}</p>
          {typeof done.total_cents === "number" && done.total_cents > 0 ? (
            <p className="mt-1 text-sm">Total estimé : <strong>{formatMoney(done.total_cents)}</strong></p>
          ) : null}
          <p className="mt-3 text-sm text-muted-foreground">L’établissement va maintenant vous confirmer directement sur WhatsApp.</p>
        </Panel>
      ) : error && !meta ? (
        <p className="text-sm text-destructive">{error}</p>
      ) : !meta ? (
        <p className="text-sm text-muted-foreground">Ouverture du formulaire…</p>
      ) : (
        <Panel>
          <div className="mb-4 flex flex-wrap items-center justify-between gap-2 border-b border-border pb-3">
            <p className="text-sm text-muted-foreground">
              {meta.business_name}
              {meta.commune || meta.city ? ` — ${meta.commune || meta.city}` : ""}
            </p>
            {allowOrders ? (
              <div className="flex gap-1.5">
                <Button
                  type="button"
                  size="sm"
                  variant={restaurantMode === "reservation" ? "default" : "outline"}
                  onClick={() => setRestaurantMode("reservation")}
                >
                  Réserver une table
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant={restaurantMode === "order" ? "default" : "outline"}
                  onClick={() => setRestaurantMode("order")}
                >
                  Commander ({Object.values(cart).reduce((a, b) => a + b, 0)})
                </Button>
              </div>
            ) : null}
          </div>

          {meta.form_config?.instructions ? (
            <p className="mb-4 rounded-lg bg-secondary/50 p-3 text-xs text-muted-foreground">{meta.form_config.instructions}</p>
          ) : null}

          {error ? <p className="mb-3 text-sm text-destructive">{error}</p> : null}

          <form className="grid gap-3.5" onSubmit={(event) => void onSubmit(event)}>
            <label className="grid gap-1 text-sm">
              <span>Nom complet</span>
              <input name="name" required className={fieldClass} placeholder="Votre nom et prénom" />
            </label>

            <label className="grid gap-1 text-sm">
              <span>Numéro de téléphone / WhatsApp</span>
              <input
                name="contact"
                type="tel"
                required={!meta.customer_phone}
                className={fieldClass}
                defaultValue={meta.customer_phone}
                placeholder="Ex. +243 81 000 0000"
              />
            </label>

            {meta.category === "restaurant" && restaurantMode === "order" ? (
              <>
                <label className="grid gap-1 text-sm">
                  <span>Mode de commande</span>
                  <select name="mode" className={fieldClass} defaultValue="pickup">
                    <option value="pickup">À emporter</option>
                    <option value="delivery">Livraison</option>
                    <option value="dine_in">Sur place</option>
                  </select>
                </label>
                <div className="space-y-2">
                  <p className="text-sm font-medium">Choisissez vos plats</p>
                  <div className="divide-y divide-border rounded-xl border border-border">
                    {menuItems.map((item) => {
                      const qty = cart[item.id] ?? 0;
                      return (
                        <div key={item.id} className="flex items-center justify-between gap-3 p-3">
                          <div className="min-w-0">
                            <p className="text-sm font-medium">{item.name}</p>
                            {item.description ? <p className="text-xs text-muted-foreground">{item.description}</p> : null}
                            <p className="text-xs font-semibold text-primary">{formatMoney(item.price_cents)}</p>
                          </div>
                          <div className="flex items-center gap-2">
                            <Button type="button" size="sm" variant="outline" onClick={() => setQty(item.id, -1)} disabled={qty === 0}>−</Button>
                            <span className="w-5 text-center text-sm font-medium">{qty}</span>
                            <Button type="button" size="sm" variant="outline" onClick={() => setQty(item.id, 1)}>+</Button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                  {orderTotalCents > 0 ? (
                    <p className="text-right text-sm font-semibold">Total estimé : {formatMoney(orderTotalCents)}</p>
                  ) : null}
                </div>
              </>
            ) : meta.category === "hotel" || meta.category === "apartment" ? (
              <>
                <label className="grid gap-1 text-sm">
                  <span>{meta.category === "hotel" ? "Type de chambre" : "Logement"}</span>
                  <select name="offer_id" required className={fieldClass} defaultValue="">
                    <option value="" disabled>Choisir</option>
                    {(meta.options ?? []).map((option) => <option key={option.id} value={option.id}>{option.label}</option>)}
                  </select>
                </label>
                {(meta.options ?? []).length === 0 ? (
                  <p className="text-sm text-muted-foreground">Aucune offre publiée pour cet établissement.</p>
                ) : null}
                <div className="grid gap-3 sm:grid-cols-2">
                  <label className="grid gap-1 text-sm">
                    <span>Date d’arrivée</span>
                    <input name="arrival" type="date" required className={fieldClass} />
                  </label>
                  <label className="grid gap-1 text-sm">
                    <span>Date de départ</span>
                    <input name="departure" type="date" required className={fieldClass} />
                  </label>
                </div>
              </>
            ) : meta.category === "beauty" ? (
              <>
                <label className="grid gap-1 text-sm">
                  <span>Prestation</span>
                  <select name="offer_id" required className={fieldClass} defaultValue="">
                    <option value="" disabled>Choisir</option>
                    {(meta.options ?? []).map((option) => <option key={option.id} value={option.id}>{option.label}</option>)}
                  </select>
                </label>
                <label className="grid gap-1 text-sm">
                  <span>Professionnel</span>
                  <select name="staff_id" className={fieldClass} defaultValue="">
                    <option value="">Premier disponible</option>
                    {(meta.staff ?? []).map((option) => <option key={option.id} value={option.id}>{option.label}</option>)}
                  </select>
                </label>
                <div className="grid gap-3 sm:grid-cols-2">
                  <label className="grid gap-1 text-sm">
                    <span>Date souhaitée</span>
                    <input name="date" type="date" required className={fieldClass} />
                  </label>
                  <label className="grid gap-1 text-sm">
                    <span>Heure souhaitée</span>
                    <input name="time" type="time" required className={fieldClass} />
                  </label>
                </div>
              </>
            ) : (
              <>
                <div className="grid gap-3 sm:grid-cols-2">
                  <label className="grid gap-1 text-sm">
                    <span>Date souhaitée</span>
                    <input name="date" type="date" required className={fieldClass} />
                  </label>
                  <label className="grid gap-1 text-sm">
                    <span>Heure souhaitée</span>
                    <input name="time" type="time" required className={fieldClass} />
                  </label>
                </div>
                <label className="grid gap-1 text-sm">
                  <span>Nombre de personnes</span>
                  <input name="guests" type="number" min={1} max={40} required defaultValue={2} className={fieldClass} />
                </label>
                <div className="grid gap-3 sm:grid-cols-2">
                  <label className="grid gap-1 text-sm">
                    <span>Type / Occasion</span>
                    <select name="occasion" className={fieldClass} defaultValue="">
                      <option value="">Choisir une occasion</option>
                      {occasions.map((occ) => <option key={occ} value={occ}>{occ}</option>)}
                    </select>
                  </label>
                  <label className="grid gap-1 text-sm">
                    <span>Préférence de placement</span>
                    <select name="seating_preference" className={fieldClass} defaultValue="">
                      <option value="">Non précisé</option>
                      {seatingOptions.map((opt) => <option key={opt} value={opt}>{opt}</option>)}
                    </select>
                  </label>
                </div>
                <label className="grid gap-1 text-sm">
                  <span>Type de table souhaité</span>
                  <input name="table_preference" className={fieldClass} placeholder="Ex. table ronde, calme, vue…" />
                </label>
              </>
            )}

            <label className="grid gap-1 text-sm">
              <span>Demandes particulières / Adresse de livraison</span>
              <textarea name="special_requests" rows={3} className={fieldClass} placeholder="Allergies, décoration, adresse, précisions…" />
            </label>

            <Button type="submit" disabled={saving}>
              {saving ? "Envoi en cours…" : restaurantMode === "order" && meta.category === "restaurant" ? "Valider la commande" : "Valider la réservation"}
            </Button>
          </form>
        </Panel>
      )}
    </main>
  );
}
