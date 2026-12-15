import { createFileRoute } from "@tanstack/react-router";
import { ExternalLink, MessageCircle, Save } from "lucide-react";
import { useEffect, useState, type FormEvent } from "react";
import { toast } from "sonner";
import { PageHeader, Panel, fieldClass } from "@/components/nexora/ui";
import { Button } from "@/components/ui/button";
import { fetchMyBusinesses, updateBusinessProfile, type BusinessSummary } from "@/lib/nexora/api";
import { establishmentWhatsappUrl } from "@/lib/nexora/whatsapp";
import { useSession } from "@/lib/supabase/session";

export const Route = createFileRoute("/dashboard/whatsapp")({ component: ContactPage });

function ContactPage() {
  const { session } = useSession();
  const [businesses, setBusinesses] = useState<BusinessSummary[]>([]);
  const [businessId, setBusinessId] = useState<string | null>(null);
  const [phone, setPhone] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!session) return;
    void fetchMyBusinesses()
      .then((rows) => {
        setBusinesses(rows);
        setBusinessId(rows[0]?.id ?? null);
        setPhone(rows[0]?.phone ?? "");
      })
      .catch((caught: unknown) => setError(caught instanceof Error ? caught.message : "Chargement impossible"));
  }, [session]);

  const current = businesses.find((business) => business.id === businessId) ?? null;
  const whatsapp = current ? establishmentWhatsappUrl(phone, current.name) : null;

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!current) return;
    setSaving(true);
    try {
      await updateBusinessProfile(current.id, {
        name: current.name,
        tagline: current.tagline,
        hours: current.hoursText,
        phone,
        address: current.address,
        commune: current.commune,
        city: current.city,
        country: current.country,
        timezone: current.timezone,
        assistantInstructions: current.assistantInstructions,
      });
      setBusinesses((rows) => rows.map((row) => row.id === current.id ? { ...row, phone } : row));
      toast.success("Numéro WhatsApp enregistré.");
    } catch (caught) { toast.error(caught instanceof Error ? caught.message : "Enregistrement impossible."); }
    finally { setSaving(false); }
  }

  return (
    <div>
      <PageHeader title="Contact WhatsApp" description="Définissez la ligne professionnelle affichée sur votre fiche NEXORA et ouvrez-la directement depuis le profil public." />
      {error ? <p className="mb-4 text-sm text-destructive">{error}</p> : null}
      {businesses.length === 0 ? <Panel><p className="text-sm text-muted-foreground">Aucun établissement.</p></Panel> : (
        <Panel className="max-w-3xl">
          <label className="grid max-w-xl gap-1.5 text-sm font-medium">Établissement
            <select className={fieldClass} value={businessId ?? ""} onChange={(event) => {
              const nextId = event.target.value;
              setBusinessId(nextId);
              setPhone(businesses.find((business) => business.id === nextId)?.phone ?? "");
            }}>
              {businesses.map((business) => <option key={business.id} value={business.id}>{business.name}</option>)}
            </select>
          </label>
          <form className="mt-6 grid gap-4" onSubmit={(event) => void save(event)}>
            <label className="grid max-w-xl gap-1.5 text-sm font-medium">Numéro WhatsApp professionnel
              <input className={fieldClass} type="tel" inputMode="tel" autoComplete="tel" required value={phone} onChange={(event) => setPhone(event.target.value)} placeholder="+243 000 000 000" />
              <span className="text-xs font-normal text-muted-foreground">Ajoutez l’indicatif du pays. Ce numéro ne se connecte pas à OpenWA : il sert au bouton de contact de votre fiche.</span>
            </label>
            <div className="flex flex-wrap gap-3">
              <Button type="submit" disabled={saving}><Save className="h-4 w-4" />{saving ? "Enregistrement…" : "Enregistrer le numéro"}</Button>
              {whatsapp ? <Button asChild variant="outline"><a href={whatsapp} target="_blank" rel="noreferrer"><MessageCircle className="h-4 w-4" />Tester le lien client <ExternalLink className="h-3.5 w-3.5" /></a></Button> : null}
            </div>
          </form>
          <div className="mt-7 rounded-xl border border-border bg-secondary/40 p-4">
            <p className="text-sm font-semibold">Comment cela fonctionne</p>
            <p className="mt-1.5 max-w-2xl text-sm leading-relaxed text-muted-foreground">Le bouton de votre fiche ouvre une conversation directe avec votre établissement et prépare un message d’accueil. L’assistant NEXORA et les réservations reçues sur la ligne centrale restent gérés par la plateforme.</p>
          </div>
        </Panel>
      )}
    </div>
  );
}
