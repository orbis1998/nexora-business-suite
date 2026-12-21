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
  const [draftName, setDraftName] = useState("");
  const [draftTrigger, setDraftTrigger] = useState(triggers[0]!);
  const [draftMessage, setDraftMessage] = useState("Bonjour {{name}}, merci pour votre demande chez {{business}} (réf. {{reference}}).");

  const previewMessage = draftMessage
    .replaceAll("{{name}}", "Jean-Pierre")
    .replaceAll("{{reference}}", "NEX-4821A")
    .replaceAll("{{business}}", "Exotic")
    .replaceAll("{{date}}", "24/12/2026")
    .replaceAll("{{time}}", "19:30")
    .replaceAll("{{guests}}", "4");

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
        <h2 className="mb-2 font-semibold">Automatisations natives (déjà actives par défaut)</h2>
        <p className="mb-3 text-sm text-muted-foreground">
          Vous n’avez pas besoin de créer ces scénarios : NEXORA envoie déjà automatiquement un message WhatsApp au client lors de ces actions métier.
        </p>
        <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
          {[
            ["Confirmation de réservation", "Automatique dès que l’établissement clique sur Confirmer"],
            ["Refus / Annulation de réservation", "Automatique avec référence, date et établissement"],
            ["Modification de réservation", "Automatique avec les nouveaux horaires/couverts"],
            ["Confirmation & suivi de commande", "Automatique dès la validation ou mise à jour de statut"],
          ].map(([title, desc]) => (
            <div key={title} className="rounded-lg border border-border bg-muted/30 p-3 text-sm">
              <div className="flex items-center justify-between gap-2">
                <span className="font-medium">{title}</span>
                <StatusPill value="Active" />
              </div>
              <p className="mt-1 text-xs text-muted-foreground">{desc}</p>
            </div>
          ))}
        </div>
      </Panel>

      <Panel>
        <h2 className="mb-1 font-semibold">Créer une automatisation complémentaire (avec guide & aperçu)</h2>
        <p className="mb-4 text-sm text-muted-foreground">
          Ajoutez ici des messages supplémentaires (ex. accusé de réception personnalisé, message VIP, relance) en cliquant sur les variables disponibles.
        </p>
        <div className="grid gap-6 lg:grid-cols-2">
          <form
            className="grid gap-3"
            onSubmit={(event) => {
              event.preventDefault();
              void callRpc("admin_save_automation", {
                p_id: null,
                p_name: draftName,
                p_trigger: draftTrigger,
                p_actions: [{ type: "whatsapp_message" }],
                p_message_template: draftMessage,
                p_enabled: true,
                p_conditions: {},
              }).then(() => {
                toast.success("Automatisation enregistrée");
                setDraftName("");
                return reload();
              }).catch((caught: unknown) => toast.error(caught instanceof Error ? caught.message : "Échec"));
            }}
          >
            <input
              name="name"
              required
              className={fieldClass}
              placeholder="Nom (ex. Accusé de réception VIP)"
              value={draftName}
              onChange={(event) => setDraftName(event.target.value)}
            />
            <select
              name="trigger"
              className={fieldClass}
              value={draftTrigger}
              onChange={(event) => setDraftTrigger(event.target.value)}
            >
              {triggers.map((item) => <option key={item} value={item}>{item}</option>)}
            </select>
            <div className="flex flex-wrap gap-1.5">
              {["{{name}}", "{{reference}}", "{{business}}", "{{date}}", "{{time}}", "{{guests}}"].map((token) => (
                <button
                  key={token}
                  type="button"
                  className="rounded-md border border-border bg-muted px-2 py-0.5 text-xs hover:bg-secondary"
                  onClick={() => setDraftMessage((prev) => `${prev}${prev.endsWith(" ") || !prev ? "" : " "}${token}`)}
                >
                  + {token}
                </button>
              ))}
            </div>
            <textarea
              name="message"
              className={fieldClass}
              rows={4}
              value={draftMessage}
              onChange={(event) => setDraftMessage(event.target.value)}
              placeholder="Modèle de message WhatsApp…"
            />
            <Button type="submit" className="w-fit">Enregistrer</Button>
          </form>

          <div className="space-y-3 rounded-xl border border-border bg-[#efeae2] p-4 dark:bg-zinc-900">
            <p className="text-xs font-medium uppercase tracking-wide text-zinc-600 dark:text-zinc-400">
              Aperçu WhatsApp en direct ({draftTrigger})
            </p>
            <div className="rounded-2xl rounded-tl-sm bg-white p-3.5 text-sm text-zinc-900 shadow-xs dark:bg-zinc-800 dark:text-zinc-100">
              <p className="whitespace-pre-wrap leading-relaxed">{previewMessage || "Saisissez un modèle à gauche…"}</p>
              <p className="mt-1.5 text-right text-[10px] text-zinc-400">Envoi automatique ✓✓</p>
            </div>
            <p className="text-xs text-zinc-600 dark:text-zinc-400">
              Exemple rendu avec : Jean-Pierre · Exotic · NEX-4821A · 24/12/2026 à 19:30 · 4 pers.
            </p>
          </div>
        </div>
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
            const formEl = event.currentTarget;
            const form = new FormData(formEl);
            void callRpc("admin_save_webhook", {
              p_id: null,
              p_name: String(form.get("name") ?? ""),
              p_url: String(form.get("url") ?? ""),
              p_events: String(form.get("events") ?? "").split(",").map((item) => item.trim()).filter(Boolean),
              p_enabled: true,
              p_secret: String(form.get("secret") ?? "") || null,
            }).then(() => {
              toast.success("Webhook enregistré");
              formEl.reset();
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
