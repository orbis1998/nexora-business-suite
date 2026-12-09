import { createFileRoute } from "@tanstack/react-router";
import { toast } from "sonner";
import { PageHeader, Panel } from "@/components/nexora/ui";
import { Button } from "@/components/ui/button";
import { useNexora } from "@/lib/nexora/store";

export const Route = createFileRoute("/dashboard/onboarding")({ component: Onboarding });

function Onboarding() {
  const { current, updateBusiness } = useNexora();
  const fields = [["name", "Nom"], ["address", "Adresse"], ["phone", "Contact"], ["hours", "Horaires"]] as const;
  return (
    <div className="max-w-2xl">
      <PageHeader title="Profil de l'établissement" description="Visible par l'assistant après validation par NEXORA." />
      <Panel>
        <form key={current.id} className="grid gap-4" onSubmit={(e) => { e.preventDefault(); const f = new FormData(e.currentTarget); updateBusiness(Object.fromEntries(fields.map(([k]) => [k, String(f.get(k) ?? "")]))); toast.success("Profil enregistré (démo, non persisté)"); }}>
          {fields.map(([k, l]) => <label key={k} className="grid gap-1 text-sm">{l}<input name={k} defaultValue={current[k]} required className="rounded-md border border-input px-3 py-2" /></label>)}
          <p className="text-sm text-muted-foreground">Photos : téléversement disponible lors de l'intégration du stockage.</p>
          <Button type="submit" className="w-fit">Enregistrer</Button>
        </form>
      </Panel>
    </div>
  );
}
