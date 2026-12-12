import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useState, type FormEvent } from "react";
import { toast } from "sonner";
import { PageHeader, Panel, fieldClass } from "@/components/nexora/ui";
import { Button } from "@/components/ui/button";
import { callRpc, fetchAudit, fetchPlatformSettings } from "@/lib/nexora/workspace-api";
import { useSession } from "@/lib/supabase/session";

export const Route = createFileRoute("/admin/parametres")({ component: SettingsPage });

function SettingsPage() {
  const { access } = useSession();
  const [name, setName] = useState("NEXORA");
  const [timezone, setTimezone] = useState("Africa/Kinshasa");
  const [locale, setLocale] = useState("fr");
  const [audit, setAudit] = useState<{ action: string; detail: string; created_at: string }[]>([]);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!access?.isAdmin) return;
    void Promise.all([fetchPlatformSettings(), fetchAudit()])
      .then(([settings, feed]) => {
        setName(settings.display_name);
        setTimezone(settings.timezone);
        setLocale(settings.locale);
        setAudit(feed);
      })
      .catch((caught: unknown) => setError(caught instanceof Error ? caught.message : "Chargement impossible"));
  }, [access?.isAdmin]);

  async function save(event: FormEvent) {
    event.preventDefault();
    try {
      await callRpc("admin_save_platform_settings", { p_display_name: name, p_timezone: timezone, p_locale: locale });
      toast.success("Paramètres enregistrés");
    } catch (caught) {
      toast.error(caught instanceof Error ? caught.message : "Enregistrement impossible");
    }
  }

  if (!access?.isAdmin) return <p className="text-sm text-muted-foreground">Accès réservé à l'administration.</p>;

  return (
    <div className="grid gap-6">
      <PageHeader title="Paramètres" description="Nom, fuseau et langue de la plateforme. Le journal ne contient que des actions réellement enregistrées." />
      {error ? <p className="text-sm text-destructive">{error}</p> : null}
      <Panel>
        <form className="grid max-w-lg gap-3" onSubmit={(event) => void save(event)}>
          <label className="grid gap-1 text-sm">Nom affiché<input className={fieldClass} value={name} onChange={(event) => setName(event.target.value)} required /></label>
          <label className="grid gap-1 text-sm">Fuseau<input className={fieldClass} value={timezone} onChange={(event) => setTimezone(event.target.value)} required /></label>
          <label className="grid gap-1 text-sm">Langue<input className={fieldClass} value={locale} onChange={(event) => setLocale(event.target.value)} required /></label>
          <Button type="submit" className="w-fit">Enregistrer</Button>
        </form>
      </Panel>
      <Panel>
        <h2 className="font-semibold">Journal</h2>
        {audit.length === 0 ? <p className="mt-3 text-sm text-muted-foreground">Aucune action enregistrée.</p> : (
          <ul className="mt-3 divide-y divide-border text-sm">
            {audit.map((item, index) => <li key={`${item.created_at}-${index}`} className="py-2">{item.action} · {item.detail || "—"}</li>)}
          </ul>
        )}
      </Panel>
    </div>
  );
}
