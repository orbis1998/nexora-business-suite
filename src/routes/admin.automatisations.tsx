import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { PageHeader, Panel, StatusPill, fieldClass } from "@/components/nexora/ui";
import { Button } from "@/components/ui/button";
import { callRpc, fetchRpc } from "@/lib/nexora/api";
import { useSession } from "@/lib/supabase/session";

export const Route = createFileRoute("/admin/automatisations")({ component: AutomationsPage });

type Automation = {
  id: string;
  name: string;
  trigger: string;
  message_template: string;
  enabled: boolean;
  actions: unknown;
  created_at: string;
};

type Webhook = {
  id: string;
  name: string;
  url: string;
  events: string[];
  enabled: boolean;
  has_secret: boolean;
  created_at: string;
};

type Delivery = {
  id: string;
  event: string;
  status: string;
  attempts: number;
  last_status_code: number | null;
  last_error: string | null;
  endpoint_name: string;
  created_at: string;
};

const triggers = [
  "reservation.created",
  "reservation.confirmed",
  "reservation.updated",
  "reservation.cancelled",
  "reservation.refused",
  "order.created",
  "order.ready",
  "message.received",
];

type Run = {
  id: string;
  automation_name: string;
  status: string;
  detail: string;
  created_at: string;
  finished_at: string | null;
};

function AutomationsPage() {
  const { access } = useSession();
  const [automations, setAutomations] = useState<Automation[]>([]);
  const [webhooks, setWebhooks] = useState<Webhook[]>([]);
  const [deliveries, setDeliveries] = useState<Delivery[]>([]);
  const [runs, setRuns] = useState<Run[]>([]);
  const [error, setError] = useState<string | null>(null);

  async function reload() {
    const [a, w, d, r] = await Promise.all([
      fetchRpc<Automation[] | null>("admin_list_automations", {}),
      fetchRpc<Webhook[] | null>("admin_list_webhooks", {}),
      fetchRpc<Delivery[] | null>("admin_list_webhook_deliveries", { p_limit: 40 }),
      fetchRpc<Run[] | null>("admin_list_automation_runs", { p_limit: 40 }),
    ]);
    setAutomations(a ?? []);
    setWebhooks(w ?? []);
    setDeliveries(d ?? []);
    setRuns(r ?? []);
  }

  useEffect(() => {
    if (!access?.isAdmin) return;
    void reload().catch((caught: unknown) => setError(caught instanceof Error ? caught.message : "Chargement impossible"));
  }, [access?.isAdmin]);

  if (!access?.isAdmin) return <p className="text-sm text-muted-foreground">Accès réservé à l'administration.</p>;

  return (
    <div className="space-y-8">
      <PageHeader title="Automatisations" description="Scénarios et webhooks pilotés depuis l’administration, sans redéploiement." />
      {error ? <p className="text-sm text-destructive">{error}</p> : null}

      <Panel>
        <h2 className="mb-3 font-semibold">Créer une automatisation</h2>
        <form
          className="grid gap-3 md:grid-cols-2"
          onSubmit={(event) => {
            event.preventDefault();
            const form = new FormData(event.currentTarget);
            void callRpc("admin_save_automation", {
              p_id: null,
              p_name: String(form.get("name") ?? ""),
              p_trigger: String(form.get("trigger") ?? ""),
              p_actions: [{ type: "whatsapp_message" }],
              p_message_template: String(form.get("message") ?? ""),
              p_enabled: true,
              p_conditions: {},
            }).then(() => {
              toast.success("Automatisation enregistrée");
              event.currentTarget.reset();
              return reload();
            }).catch((caught: unknown) => toast.error(caught instanceof Error ? caught.message : "Échec"));
          }}
        >
          <input name="name" required className={fieldClass} placeholder="Nom" />
          <select name="trigger" className={fieldClass} defaultValue={triggers[0]}>
            {triggers.map((item) => <option key={item} value={item}>{item}</option>)}
          </select>
          <textarea name="message" className={`${fieldClass} md:col-span-2`} rows={3} placeholder="Modèle de message WhatsApp (variables : {{name}}, {{reference}}, {{business}})" />
          <Button type="submit" className="w-fit">Enregistrer</Button>
        </form>
        <div className="mt-6 overflow-x-auto">
          <table className="w-full text-sm">
            <thead><tr>{["Nom", "Déclencheur", "Statut", "Créée"].map((h) => <th key={h} className="py-2 pr-3 text-left text-xs uppercase text-muted-foreground">{h}</th>)}</tr></thead>
            <tbody>
              {automations.map((row) => (
                <tr key={row.id} className="border-t border-border">
                  <td className="py-3 pr-3">{row.name}</td>
                  <td className="py-3 pr-3">{row.trigger}</td>
                  <td className="py-3 pr-3">
                    <div className="flex items-center gap-2">
                      <StatusPill value={row.enabled ? "Active" : "Inactive"} />
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        onClick={() => {
                          void callRpc("admin_set_automation_enabled", { p_id: row.id, p_enabled: !row.enabled })
                            .then(() => reload())
                            .catch((caught: unknown) => toast.error(caught instanceof Error ? caught.message : "Échec"));
                        }}
                      >
                        {row.enabled ? "Désactiver" : "Activer"}
                      </Button>
                    </div>
                  </td>
                  <td className="py-3 pr-3 text-xs">{new Date(row.created_at).toLocaleString("fr-FR")}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {automations.length === 0 ? <p className="mt-3 text-sm text-muted-foreground">Aucune automatisation pour le moment.</p> : null}
        </div>
      </Panel>

      <Panel>
        <h2 className="mb-3 font-semibold">Webhooks</h2>
        <form
          className="grid gap-3 md:grid-cols-2"
          onSubmit={(event) => {
            event.preventDefault();
            const form = new FormData(event.currentTarget);
            void callRpc("admin_save_webhook", {
              p_id: null,
              p_name: String(form.get("name") ?? ""),
              p_url: String(form.get("url") ?? ""),
              p_events: String(form.get("events") ?? "").split(",").map((item) => item.trim()).filter(Boolean),
              p_enabled: true,
              p_secret: String(form.get("secret") ?? "") || null,
            }).then(() => {
              toast.success("Webhook enregistré");
              event.currentTarget.reset();
              return reload();
            }).catch((caught: unknown) => toast.error(caught instanceof Error ? caught.message : "Échec"));
          }}
        >
          <input name="name" required className={fieldClass} placeholder="Nom" />
          <input name="url" required className={fieldClass} placeholder="https://…" />
          <input name="events" className={fieldClass} placeholder="reservation.confirmed, order.ready" />
          <input name="secret" className={fieldClass} placeholder="Secret HMAC (stocké haché)" />
          <Button type="submit" className="w-fit">Ajouter le webhook</Button>
        </form>
        <div className="mt-6 overflow-x-auto">
          <table className="w-full text-sm">
            <thead><tr>{["Nom", "URL", "Événements", "Secret", "Statut"].map((h) => <th key={h} className="py-2 pr-3 text-left text-xs uppercase text-muted-foreground">{h}</th>)}</tr></thead>
            <tbody>
              {webhooks.map((row) => (
                <tr key={row.id} className="border-t border-border">
                  <td className="py-3 pr-3">{row.name}</td>
                  <td className="py-3 pr-3 text-xs">{row.url}</td>
                  <td className="py-3 pr-3 text-xs">{(row.events ?? []).join(", ") || "—"}</td>
                  <td className="py-3 pr-3">{row.has_secret ? "Oui" : "Non"}</td>
                  <td className="py-3 pr-3">
                    <div className="flex flex-wrap items-center gap-2">
                      <StatusPill value={row.enabled ? "Actif" : "Inactif"} />
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        onClick={() => {
                          void callRpc("admin_test_webhook", { p_id: row.id })
                            .then(() => {
                              toast.success("Test enfilé");
                              return reload();
                            })
                            .catch((caught: unknown) => toast.error(caught instanceof Error ? caught.message : "Échec"));
                        }}
                      >
                        Tester
                      </Button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {webhooks.length === 0 ? <p className="mt-3 text-sm text-muted-foreground">Aucun webhook configuré.</p> : null}
        </div>
      </Panel>

      <Panel className="overflow-x-auto">
        <h2 className="mb-3 font-semibold">Historique des livraisons</h2>
        <table className="w-full text-sm">
          <thead>
            <tr>
              {["Quand", "Webhook", "Événement", "Statut", "HTTP", "Erreur"].map((h) => (
                <th key={h} className="py-2 pr-3 text-left text-xs uppercase text-muted-foreground">{h}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {deliveries.map((row) => (
              <tr key={row.id} className="border-t border-border">
                <td className="py-3 pr-3 text-xs">{new Date(row.created_at).toLocaleString("fr-FR")}</td>
                <td className="py-3 pr-3">{row.endpoint_name}</td>
                <td className="py-3 pr-3 text-xs">{row.event}</td>
                <td className="py-3 pr-3"><StatusPill value={row.status} /></td>
                <td className="py-3 pr-3 text-xs">{row.last_status_code ?? "—"}</td>
                <td className="py-3 pr-3 text-xs text-muted-foreground">
                  <div className="flex flex-wrap items-center gap-2">
                    <span>{row.last_error || "—"}</span>
                    {row.status === "dead" ? (
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        onClick={() => {
                          void callRpc("admin_retry_webhook_delivery", { p_id: row.id })
                            .then(() => {
                              toast.success("Livraison relancée");
                              return reload();
                            })
                            .catch((caught: unknown) => toast.error(caught instanceof Error ? caught.message : "Échec"));
                        }}
                      >
                        Relancer
                      </Button>
                    ) : null}
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {deliveries.length === 0 ? <p className="mt-3 text-sm text-muted-foreground">Aucune livraison pour le moment.</p> : null}
      </Panel>

      <Panel className="overflow-x-auto">
        <h2 className="mb-3 font-semibold">Historique des automatisations</h2>
        <table className="w-full text-sm">
          <thead>
            <tr>
              {["Quand", "Scénario", "Statut", "Détail"].map((h) => (
                <th key={h} className="py-2 pr-3 text-left text-xs uppercase text-muted-foreground">{h}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {runs.map((row) => (
              <tr key={row.id} className="border-t border-border">
                <td className="py-3 pr-3 text-xs">{new Date(row.created_at).toLocaleString("fr-FR")}</td>
                <td className="py-3 pr-3">{row.automation_name}</td>
                <td className="py-3 pr-3"><StatusPill value={row.status} /></td>
                <td className="py-3 pr-3 text-xs text-muted-foreground">{row.detail || "—"}</td>
              </tr>
            ))}
          </tbody>
        </table>
        {runs.length === 0 ? <p className="mt-3 text-sm text-muted-foreground">Aucune exécution pour le moment.</p> : null}
      </Panel>
    </div>
  );
}
