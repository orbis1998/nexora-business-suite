import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { PageHeader, Panel } from "@/components/nexora/ui";
import { fetchMyBusinesses, type BusinessSummary } from "@/lib/nexora/api";
import { useSession } from "@/lib/supabase/session";

export const Route = createFileRoute("/dashboard/whatsapp")({ component: ContactPage });

function ContactPage() {
  const { session } = useSession();
  const [businesses, setBusinesses] = useState<BusinessSummary[]>([]);
  const [businessId, setBusinessId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!session) return;
    void fetchMyBusinesses()
      .then((rows) => {
        setBusinesses(rows);
        setBusinessId(rows[0]?.id ?? null);
      })
      .catch((caught: unknown) => setError(caught instanceof Error ? caught.message : "Chargement impossible"));
  }, [session]);

  const current = businesses.find((business) => business.id === businessId) ?? null;

  return (
    <div>
      <PageHeader title="Contact WhatsApp" description="Ce numéro est une coordonnée de l'établissement. Il n'est pas connecté à OpenWA ni à l'assistant NEXORA." />
      {error ? <p className="mb-4 text-sm text-destructive">{error}</p> : null}
      {businesses.length === 0 ? <Panel><p className="text-sm text-muted-foreground">Aucun établissement.</p></Panel> : (
        <Panel>
          <label className="grid max-w-sm gap-1 text-sm">Établissement
            <select className="rounded-md border border-input bg-background px-3 py-2" value={businessId ?? ""} onChange={(event) => setBusinessId(event.target.value)}>
              {businesses.map((business) => <option key={business.id} value={business.id}>{business.name}</option>)}
            </select>
          </label>
          <p className="mt-4 text-sm">Numéro affiché aux membres de l'établissement : {current?.phone || "Non renseigné"}</p>
          <p className="mt-3 text-sm text-muted-foreground">Les clients parlent à l'assistant sur le numéro central NEXORA. La connexion de ce numéro se fait dans l'administration, pas ici.</p>
          <p className="mt-3 text-sm font-medium">Non connecté</p>
        </Panel>
      )}
    </div>
  );
}
