import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useState, type FormEvent } from "react";
import { toast } from "sonner";
import { PageHeader, Panel, fieldClass } from "@/components/nexora/ui";
import { Button } from "@/components/ui/button";
import { fetchRpc } from "@/lib/nexora/api";
import { CONVERSATION_MODEL } from "@nexora/protocol";
import { createCallClientSecret } from "@/lib/nexora/call.functions";
import { useSession } from "@/lib/supabase/session";

export const Route = createFileRoute("/admin/assistant")({ component: AssistantPage });

type Settings = {
  enabled: boolean;
  actions_enabled: boolean;
  instructions: string;
  tone: string;
  languages: string;
  rules: string;
  model: string;
  daily_token_limit: number | null;
  configured: boolean;
  tools: { id: string; tool_name: string; ok: boolean; created_at: string }[];
  usage: number;
};

async function prepareCall(accessToken: string | undefined) {
  if (!accessToken) {
    toast.error("Session requise pour ouvrir un appel.");
    return;
  }
  const result = await createCallClientSecret({ data: { accessToken } });
  if ("clientSecret" in result) toast.success("Session d'appel prête.");
  else toast.error(result.error);
}

function AssistantPage() {
  const { access, session } = useSession();
  const [settings, setSettings] = useState<Settings | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function load() {
    setSettings(await fetchRpc<Settings>("admin_ai_settings", {}));
  }

  useEffect(() => {
    if (!access?.isAdmin) return;
    void load().catch((caught: unknown) => setError(caught instanceof Error ? caught.message : "Chargement impossible"));
  }, [access?.isAdmin]);

  if (!access?.isAdmin) return <Panel><p className="text-sm">Accès réservé à l'administration.</p></Panel>;

  async function save(event: FormEvent) {
    event.preventDefault();
    if (!settings) return;
    try {
      await fetchRpc("admin_save_ai_settings", {
        p_enabled: settings.enabled,
        p_instructions: settings.instructions,
        p_tone: settings.tone,
        p_languages: settings.languages,
        p_rules: settings.rules,
        p_model: CONVERSATION_MODEL,
        p_daily_token_limit: settings.daily_token_limit,
      });
      await fetchRpc("admin_set_ai_actions_enabled", { p_enabled: settings.actions_enabled });
      toast.success("Instructions enregistrées");
      await load();
    } catch (caught) {
      toast.error(caught instanceof Error ? caught.message : "Enregistrement impossible");
    }
  }

  return (
    <div>
      <PageHeader title="Assistant" description="Les instructions sont enregistrées ici. Sans clé serveur, OpenAI n'est pas appelé." />
      {error ? <p className="mb-4 text-sm text-destructive">{error}</p> : null}
      <Panel className="mb-6">
        <p className="text-sm">{settings?.configured ? "Instructions présentes." : "En attente de configuration : modèle ou instructions encore vides."}</p>
        <p className="mt-2 text-sm text-muted-foreground">Jetons enregistrés : {settings?.usage ?? 0}. Conversations et recherche utilisent {CONVERSATION_MODEL}. La clé reste sur le serveur.</p>
        <Button type="button" className="mt-4" variant="outline" onClick={() => void prepareCall(session?.access_token)}>Préparer un appel</Button>
      </Panel>
      {settings ? (
        <form className="grid gap-4" onSubmit={(event) => void save(event)}>
          <Panel className="grid gap-3">
            <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={settings.enabled} onChange={(event) => setSettings({ ...settings, enabled: event.target.checked })} /> Autoriser les réponses automatiques sur le WhatsApp central</label>
            <label className="flex items-start gap-2 text-sm"><input className="mt-0.5" type="checkbox" checked={settings.actions_enabled} onChange={(event) => setSettings({ ...settings, actions_enabled: event.target.checked })} /> <span>Autoriser l’IA à enregistrer les commandes et demandes de réservation complètes</span></label>
            <p className="text-sm text-muted-foreground">Chaque écriture est vérifiée par NEXORA : seules les offres publiées sont proposées, les disponibilités sont contrôlées en base et les demandes restent en attente de confirmation de l’établissement.</p>
            <p className="text-sm text-muted-foreground">La session OpenWA doit être connectée. Les appels nécessitent que le compte et la licence autorisent l’audio.</p>
            <label className="grid gap-1 text-sm">Instructions
              <textarea className={fieldClass} rows={6} value={settings.instructions} onChange={(event) => setSettings({ ...settings, instructions: event.target.value })} />
            </label>
            <label className="grid gap-1 text-sm">Ton
              <input className={fieldClass} value={settings.tone} onChange={(event) => setSettings({ ...settings, tone: event.target.value })} />
            </label>
            <label className="grid gap-1 text-sm">Langues
              <input className={fieldClass} value={settings.languages} onChange={(event) => setSettings({ ...settings, languages: event.target.value })} />
            </label>
            <label className="grid gap-1 text-sm">Règles de recherche, de réservation et de commande
              <textarea className={fieldClass} rows={5} value={settings.rules} onChange={(event) => setSettings({ ...settings, rules: event.target.value })} />
            </label>
            <label className="grid gap-1 text-sm">Modèle
              <input className={fieldClass} readOnly value={CONVERSATION_MODEL} />
            </label>
            <label className="grid gap-1 text-sm">Plafond de jetons par jour
              <input className={fieldClass} inputMode="numeric" value={settings.daily_token_limit ?? ""} onChange={(event) => setSettings({ ...settings, daily_token_limit: event.target.value === "" ? null : Number(event.target.value) })} />
            </label>
            <Button type="submit">Enregistrer</Button>
          </Panel>
        </form>
      ) : null}
      <Panel className="mt-6">
        <h2 className="font-semibold">Derniers appels d'outils</h2>
        {(settings?.tools.length ?? 0) === 0 ? <p className="mt-2 text-sm text-muted-foreground">Aucun appel enregistré.</p> : (
          <ul className="mt-3 grid gap-2 text-sm">
            {settings?.tools.map((tool) => <li key={tool.id}>{tool.tool_name} · {tool.ok ? "réussi" : "échoué"}</li>)}
          </ul>
        )}
      </Panel>
    </div>
  );
}
