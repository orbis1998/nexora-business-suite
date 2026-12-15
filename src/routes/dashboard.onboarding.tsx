import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useEffect, useState, type FormEvent } from "react";
import { toast } from "sonner";
import { PageHeader, Panel, fieldClass } from "@/components/nexora/ui";
import { Button } from "@/components/ui/button";
import { createBusiness, fetchMyBusinesses, updateBusinessProfile, type BusinessSummary } from "@/lib/nexora/api";
import { categoryLabels } from "@/lib/nexora/labels";
import type { Category } from "@/lib/nexora/types";

const timezones = ["Africa/Kinshasa", "Africa/Lagos", "Africa/Nairobi", "Africa/Johannesburg", "Europe/Paris", "Europe/Brussels", "UTC"];

export const Route = createFileRoute("/dashboard/onboarding")({
  validateSearch: (search: Record<string, unknown>): { id?: string } => {
    const raw = search["id"];
    return typeof raw === "string" && raw.length > 0 ? { id: raw } : {};
  },
  component: Onboarding,
});

function Onboarding() {
  const { id } = Route.useSearch();
  const navigate = useNavigate();
  const [current, setCurrent] = useState<BusinessSummary | null>(null);
  const [loading, setLoading] = useState(Boolean(id));

  useEffect(() => {
    if (!id) {
      setCurrent(null);
      setLoading(false);
      return;
    }
    let active = true;
    void fetchMyBusinesses()
      .then((rows) => {
        if (!active) return;
        setCurrent(rows.find((row) => row.id === id) ?? null);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [id]);

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const input = {
      name: String(form.get("name") ?? ""),
      tagline: String(form.get("tagline") ?? ""),
      hours: String(form.get("hours") ?? ""),
      phone: String(form.get("phone") ?? ""),
      address: String(form.get("address") ?? ""),
      commune: String(form.get("commune") ?? ""),
      city: String(form.get("city") ?? ""),
      country: String(form.get("country") ?? ""),
      timezone: String(form.get("timezone") ?? "Africa/Kinshasa"),
      assistantInstructions: String(form.get("assistantInstructions") ?? "").slice(0, 4000),
    };
    try {
      if (current) {
        await updateBusinessProfile(current.id, input);
        toast.success("Profil enregistré");
      } else {
        const category = String(form.get("category") ?? "") as Category;
        await createBusiness({ ...input, category });
        toast.success("Établissement créé. Il reste invisible jusqu'à approbation.");
      }
      void navigate({ to: "/dashboard" });
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Enregistrement impossible");
    }
  }

  if (loading) return <p className="text-sm text-muted-foreground">Chargement…</p>;

  return (
    <div className="max-w-2xl">
      <PageHeader
        title={current ? "Profil de l'établissement" : "Nouvel établissement"}
        description="La fiche reste en validation. Elle n'entre dans le registre public qu'après approbation."
      />
      <Panel>
        <form key={current?.id ?? "new"} className="grid gap-4" onSubmit={onSubmit}>
          <label className="grid gap-1 text-sm">Nom
            <input name="name" required defaultValue={current?.name ?? ""} className={fieldClass} />
          </label>
          {current ? (
            <p className="text-sm text-muted-foreground">Catégorie : {categoryLabels[current.category]}. Elle ne change pas après la création.</p>
          ) : (
            <label className="grid gap-1 text-sm">Catégorie
              <select name="category" required className={fieldClass}>
                {(Object.keys(categoryLabels) as Category[]).map((category) => <option key={category} value={category}>{categoryLabels[category]}</option>)}
              </select>
            </label>
          )}
          <label className="grid gap-1 text-sm">Accroche
            <input name="tagline" defaultValue={current?.tagline ?? ""} className={fieldClass} />
          </label>
          <label className="grid gap-1 text-sm">Téléphone
            <input name="phone" required defaultValue={current?.phone ?? ""} className={fieldClass} />
          </label>
          <label className="grid gap-1 text-sm">Adresse
            <input name="address" defaultValue={current?.address ?? ""} className={fieldClass} />
          </label>
          <div className="grid gap-4 sm:grid-cols-2">
            <label className="grid gap-1 text-sm">Commune
              <input name="commune" defaultValue={current?.commune ?? ""} className={fieldClass} />
            </label>
            <label className="grid gap-1 text-sm">Ville
              <input name="city" required defaultValue={current?.city ?? ""} className={fieldClass} />
            </label>
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <label className="grid gap-1 text-sm">Pays
              <input name="country" required defaultValue={current?.country ?? ""} placeholder="CD" className={fieldClass} />
            </label>
            <label className="grid gap-1 text-sm">Fuseau
              <select name="timezone" defaultValue={current?.timezone ?? "Africa/Kinshasa"} className={fieldClass}>
                {timezones.map((zone) => <option key={zone} value={zone}>{zone}</option>)}
              </select>
            </label>
          </div>
          <label className="grid gap-1 text-sm">Horaires
            <input name="hours" defaultValue={current?.hoursText ?? ""} className={fieldClass} />
          </label>
          <label className="grid gap-1 text-sm">Consignes pour l’assistant NEXORA
            <textarea
              name="assistantInstructions"
              rows={4}
              maxLength={4000}
              defaultValue={current?.assistantInstructions ?? ""}
              className={fieldClass}
              placeholder="Ex. Accepter les réservations jusqu’à 21 h, proposer d’abord les plats du jour, rappeler que la livraison est limitée à Gombe."
            />
            <span className="text-xs font-normal text-muted-foreground">Ces consignes s’appliquent quand un client parle de votre établissement sur WhatsApp.</span>
          </label>
          <Button type="submit" className="w-fit">{current ? "Enregistrer" : "Créer l'établissement"}</Button>
        </form>
      </Panel>
    </div>
  );
}
