import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { PageHeader, Panel, fieldClass } from "@/components/nexora/ui";
import { Button } from "@/components/ui/button";
import { fetchRpc } from "@/lib/nexora/api";

export const Route = createFileRoute("/r/$token")({ component: BookingFormPage });

type OfferOption = { id: string; label: string };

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
};

function BookingFormPage() {
  const { token } = Route.useParams();
  const [meta, setMeta] = useState<FormMeta | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<{ reference: string } | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    void fetchRpc<FormMeta>("get_booking_form_token", { p_token: token })
      .then(setMeta)
      .catch((caught: unknown) => setError(caught instanceof Error ? caught.message : "Lien invalide"));
  }, [token]);

  async function onSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!meta) return;
    const form = new FormData(event.currentTarget);
    setSaving(true);
    setError(null);
    try {
      const result = await fetchRpc<{ reservation_id: string; reference: string }>("submit_booking_form_token", {
        p_token: token,
        p_customer_name: String(form.get("name") ?? ""),
        p_payload: {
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
      setDone({ reference: result.reference });
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Envoi impossible");
    } finally {
      setSaving(false);
    }
  }

  return (
    <main className="mx-auto max-w-xl p-6">
      <PageHeader title="Réservation NEXORA" description="Formulaire sécurisé et temporaire pour finaliser votre demande." />
      {done ? (
        <Panel>
          <p className="text-sm">Votre demande a été enregistrée.</p>
          <p className="mt-2 font-medium">Référence {done.reference}</p>
          <p className="mt-2 text-sm text-muted-foreground">L’établissement confirmera ensuite sur WhatsApp.</p>
        </Panel>
      ) : error ? (
        <p className="text-sm text-destructive">{error}</p>
      ) : !meta ? (
        <p className="text-sm text-muted-foreground">Ouverture du formulaire…</p>
      ) : (
        <Panel>
          <p className="mb-4 text-sm text-muted-foreground">
            {meta.business_name}
            {meta.commune || meta.city ? ` — ${meta.commune || meta.city}` : ""}
          </p>
          <form className="grid gap-3" onSubmit={(event) => void onSubmit(event)}>
            <label className="grid gap-1 text-sm">
              <span>Nom complet</span>
              <input name="name" required className={fieldClass} />
            </label>
            {meta.category === "hotel" || meta.category === "apartment" ? (
              <>
                <label className="grid gap-1 text-sm">
                  <span>{meta.category === "hotel" ? "Chambre" : "Logement"}</span>
                  <select name="offer_id" required className={fieldClass} defaultValue="">
                    <option value="" disabled>Choisir</option>
                    {(meta.options ?? []).map((option) => <option key={option.id} value={option.id}>{option.label}</option>)}
                  </select>
                </label>
                {(meta.options ?? []).length === 0 ? (
                  <p className="text-sm text-muted-foreground">Aucune offre publiée pour cet établissement.</p>
                ) : null}
                <label className="grid gap-1 text-sm">
                  <span>Arrivée</span>
                  <input name="arrival" type="date" required className={fieldClass} />
                </label>
                <label className="grid gap-1 text-sm">
                  <span>Départ</span>
                  <input name="departure" type="date" required className={fieldClass} />
                </label>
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
                  <span>Avec</span>
                  <select name="staff_id" className={fieldClass} defaultValue="">
                    <option value="">Premier disponible</option>
                    {(meta.staff ?? []).map((option) => <option key={option.id} value={option.id}>{option.label}</option>)}
                  </select>
                </label>
                <label className="grid gap-1 text-sm">
                  <span>Date souhaitée</span>
                  <input name="date" type="date" required className={fieldClass} />
                </label>
                <label className="grid gap-1 text-sm">
                  <span>Heure souhaitée</span>
                  <input name="time" type="time" required className={fieldClass} />
                </label>
              </>
            ) : (
              <>
                <label className="grid gap-1 text-sm">
                  <span>Date souhaitée</span>
                  <input name="date" type="date" required className={fieldClass} />
                </label>
                <label className="grid gap-1 text-sm">
                  <span>Heure souhaitée</span>
                  <input name="time" type="time" required className={fieldClass} />
                </label>
                <label className="grid gap-1 text-sm">
                  <span>Nombre de personnes</span>
                  <input name="guests" type="number" min={1} max={40} required defaultValue={2} className={fieldClass} />
                </label>
                <label className="grid gap-1 text-sm">
                  <span>Type de table</span>
                  <input name="table_preference" className={fieldClass} placeholder="Ex. table ronde, fenêtre…" />
                </label>
                <label className="grid gap-1 text-sm">
                  <span>Préférence de placement</span>
                  <select name="seating_preference" className={fieldClass} defaultValue="">
                    <option value="">Non précisé</option>
                    <option value="intérieur">Intérieur</option>
                    <option value="extérieur">Extérieur</option>
                    <option value="vip">VIP</option>
                  </select>
                </label>
                <label className="grid gap-1 text-sm">
                  <span>Occasion spéciale</span>
                  <input name="occasion" className={fieldClass} placeholder="Anniversaire, réunion…" />
                </label>
              </>
            )}
            <label className="grid gap-1 text-sm">
              <span>Demandes particulières</span>
              <textarea name="special_requests" rows={3} className={fieldClass} />
            </label>
            <label className="grid gap-1 text-sm">
              <span>Numéro de contact</span>
              <input name="contact" className={fieldClass} defaultValue={meta.customer_phone} placeholder="Optionnel si WhatsApp déjà lié" />
            </label>
            <Button type="submit" disabled={saving}>{saving ? "Envoi…" : "Valider la demande"}</Button>
          </form>
        </Panel>
      )}
    </main>
  );
}
