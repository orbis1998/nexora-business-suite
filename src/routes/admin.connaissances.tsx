import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { PageHeader, Panel, StatusPill, fieldClass } from "@/components/nexora/ui";
import { WhatsAppPlayground, type PlaygroundBusiness, type PlaygroundMedia, type PlaygroundTurn } from "@/components/nexora/whatsapp-playground";
import { Button } from "@/components/ui/button";
import { callRpc, fetchAdminBusinesses, fetchRpc, type AdminBusiness } from "@/lib/nexora/api";
import { simulateWhatsAppReply } from "@/lib/nexora/assistant.functions";
import { categoryLabels } from "@/lib/nexora/labels";
import type { Category } from "@/lib/nexora/types";
import { useSession } from "@/lib/supabase/session";

export const Route = createFileRoute("/admin/connaissances")({ component: KnowledgePage });

type Doc = {
  id: string;
  scope: string;
  category: string | null;
  business_id: string | null;
  title: string;
  body: string;
  enabled: boolean;
  published_version: number;
  updated_at: string;
};

type Version = { version: number; title: string; body: string; created_at: string };

function KnowledgePage() {
  const { access, session } = useSession();
  const [rows, setRows] = useState<Doc[]>([]);
  const [businesses, setBusinesses] = useState<AdminBusiness[]>([]);
  const [versions, setVersions] = useState<Version[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [editing, setEditing] = useState<Doc | null>(null);
  const [testMessage, setTestMessage] = useState("Je cherche un hôtel à Kinshasa");
  const [testing, setTesting] = useState(false);
  const [chatHistory, setChatHistory] = useState<PlaygroundTurn[]>([]);
  const [simResult, setSimResult] = useState<{
    text: string;
    businesses: PlaygroundBusiness[];
    media: PlaygroundMedia[];
    formCategory: string | null;
    formBusinessId: string | null;
    error: string | null;
  } | null>(null);

  async function runPlayground(prompt = testMessage, resetHistory = false) {
    if (!prompt.trim() || !session?.access_token) return;
    setTesting(true);
    const baseHistory = resetHistory ? [] : chatHistory;
    const previousReply = [...baseHistory].reverse().find((t) => t.role === "assistant")?.body ?? "";
    try {
      const res = await simulateWhatsAppReply({
        data: {
          accessToken: session.access_token,
          message: prompt.trim(),
          previous: previousReply,
          snippet: baseHistory,
        },
      });
      const replyText = res.text || res.error || "Aucune réponse.";
      setChatHistory([...baseHistory, { role: "client", body: prompt.trim() }, { role: "assistant", body: replyText }].slice(-10));
      setSimResult({
        text: replyText,
        businesses: res.businesses ?? [],
        media: res.media ?? [],
        formCategory: res.formCategory ?? null,
        formBusinessId: res.formBusinessId ?? null,
        error: res.error ?? null,
      });
    } catch (caught) {
      toast.error(caught instanceof Error ? caught.message : "Test impossible");
    } finally {
      setTesting(false);
    }
  }

  async function reload() {
    setRows((await fetchRpc<Doc[] | null>("admin_list_knowledge", {})) ?? []);
  }

  useEffect(() => {
    if (!access?.isAdmin) return;
    void reload().catch((caught: unknown) => setError(caught instanceof Error ? caught.message : "Chargement impossible"));
    void fetchAdminBusinesses().then(setBusinesses).catch(() => setBusinesses([]));
  }, [access?.isAdmin]);

  async function showVersions(id: string) {
    setVersions((await fetchRpc<Version[] | null>("admin_list_knowledge_versions", { p_document_id: id })) ?? []);
  }

  if (!access?.isAdmin) return <p className="text-sm text-muted-foreground">Accès réservé à l'administration.</p>;

  return (
    <div className="space-y-8">
      <PageHeader
        title="Intelligence & connaissances"
        description="Instructions globales, par catégorie et par établissement, versionnées et publiables sans redéploiement."
      />
      {error ? <p className="text-sm text-destructive">{error}</p> : null}
      <Panel>
        <h2 className="mb-3 font-semibold">{editing ? "Modifier le document" : "Nouveau document"}</h2>
        <form
          key={`${editing?.id ?? "new"}-${editing?.published_version ?? 0}`}
          className="grid gap-3"
          onSubmit={(event) => {
            event.preventDefault();
            const formEl = event.currentTarget;
            const form = new FormData(formEl);
            const scope = String(form.get("scope") ?? "global");
            void callRpc("admin_save_knowledge", {
              p_id: editing?.id ?? null,
              p_scope: scope,
              p_title: String(form.get("title") ?? ""),
              p_body: String(form.get("body") ?? ""),
              p_enabled: form.get("enabled") === "on",
              p_category: String(form.get("category") ?? "") || null,
              p_business_id: scope === "business" ? String(form.get("business_id") ?? "") || null : null,
              p_publish: true,
            }).then(() => {
              toast.success("Connaissance publiée");
              setEditing(null);
              formEl.reset();
              return reload();
            }).catch((caught: unknown) => toast.error(caught instanceof Error ? caught.message : "Échec"));
          }}
        >
          <div className="grid gap-3 md:grid-cols-3">
            <select name="scope" className={fieldClass} defaultValue={editing?.scope ?? "global"}>
              <option value="global">Global NEXORA</option>
              <option value="category">Par catégorie</option>
              <option value="business">Par établissement</option>
            </select>
            <select name="category" className={fieldClass} defaultValue={editing?.category ?? ""}>
              <option value="">Catégorie (si besoin)</option>
              {(Object.keys(categoryLabels) as Category[]).map((key) => <option key={key} value={key}>{categoryLabels[key]}</option>)}
            </select>
            <label className="flex items-center gap-2 text-sm">
              <input type="checkbox" name="enabled" defaultChecked={editing?.enabled ?? true} />
              Actif
            </label>
          </div>
          <select name="business_id" className={fieldClass} defaultValue={editing?.business_id ?? ""}>
            <option value="">Établissement (si portée établissement)</option>
            {businesses.map((business) => <option key={business.id} value={business.id}>{business.name}</option>)}
          </select>
          <input name="title" required className={fieldClass} placeholder="Titre" defaultValue={editing?.title ?? ""} />
          <textarea name="body" required rows={8} className={fieldClass} placeholder="Instructions / connaissances" defaultValue={editing?.body ?? ""} />
          <div className="flex gap-2">
            <Button type="submit">Publier</Button>
            {editing ? <Button type="button" variant="outline" onClick={() => setEditing(null)}>Annuler</Button> : null}
          </div>
        </form>
      </Panel>
      <Panel className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead><tr>{["Titre", "Portée", "Version", "Statut", "Maj", ""].map((h) => <th key={h} className="py-2 pr-3 text-left text-xs uppercase text-muted-foreground">{h}</th>)}</tr></thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.id} className="border-t border-border">
                <td className="py-3 pr-3">{row.title}</td>
                <td className="py-3 pr-3 text-xs">{row.scope}{row.category ? ` / ${row.category}` : ""}</td>
                <td className="py-3 pr-3">v{row.published_version}</td>
                <td className="py-3 pr-3"><StatusPill value={row.enabled ? "Actif" : "Inactif"} /></td>
                <td className="py-3 pr-3 text-xs">{new Date(row.updated_at).toLocaleString("fr-FR")}</td>
                <td className="py-3 pr-3">
                  <div className="flex gap-2">
                    <Button type="button" size="sm" variant="outline" onClick={() => { setEditing(row); void showVersions(row.id); }}>Éditer</Button>
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {rows.length === 0 ? <p className="mt-3 text-sm text-muted-foreground">Aucune connaissance publiée.</p> : null}
      </Panel>
      {editing ? (
        <Panel>
          <h2 className="mb-3 font-semibold">Versions de « {editing.title} »</h2>
          {versions.length === 0 ? <p className="text-sm text-muted-foreground">Aucune version publiée.</p> : null}
          <ul className="space-y-3">
            {versions.map((version) => (
              <li key={version.version} className="flex flex-wrap items-center justify-between gap-2 border-t border-border pt-3 text-sm">
                <span>v{version.version} — {new Date(version.created_at).toLocaleString("fr-FR")}</span>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={version.version === editing.published_version}
                  onClick={() => {
                    void callRpc("admin_rollback_knowledge", { p_document_id: editing.id, p_version: version.version })
                      .then(async () => {
                        toast.success(`Version ${version.version} restaurée`);
                        await reload();
                        setEditing((current) => current ? { ...current, title: version.title, body: version.body, published_version: version.version } : current);
                      })
                      .catch((caught: unknown) => toast.error(caught instanceof Error ? caught.message : "Échec"));
                  }}
                >
                  {version.version === editing.published_version ? "Version active" : "Restaurer"}
                </Button>
              </li>
            ))}
          </ul>
        </Panel>
      ) : null}

      <Panel>
        <h2 className="mb-1 font-semibold">Playground WhatsApp en direct</h2>
        <p className="mb-4 text-sm text-muted-foreground">
          Testez en réel comment l’IA utilise vos connaissances publiées, filtre par catégorie et prépare les boutons, listes, médias et formulaires OpenWA.
        </p>
        <div className="mb-3 flex flex-wrap gap-1.5">
          {[
            "Je cherche un hôtel à Kinshasa",
            "Je cherche un restaurant à Kinshasa",
            "Montre-moi les photos d'Exotic",
            "Je veux réserver une table chez Exotic",
          ].map((preset) => (
            <Button
              key={preset}
              type="button"
              size="sm"
              variant="outline"
              onClick={() => {
                setTestMessage(preset);
                void runPlayground(preset);
              }}
            >
              {preset}
            </Button>
          ))}
        </div>
        <form
          className="mb-5 flex flex-wrap gap-2"
          onSubmit={(event) => {
            event.preventDefault();
            void runPlayground();
          }}
        >
          <input
            className={`${fieldClass} flex-1 min-w-[240px]`}
            value={testMessage}
            onChange={(event) => setTestMessage(event.target.value)}
            placeholder="Posez une question comme un client WhatsApp…"
          />
          <Button type="submit" disabled={testing}>{testing ? "Test en cours…" : "Envoyer"}</Button>
          {chatHistory.length > 0 ? (
            <Button
              type="button"
              variant="outline"
              onClick={() => {
                setChatHistory([]);
                setSimResult(null);
              }}
            >
              Nouvelle conversation
            </Button>
          ) : null}
        </form>
        <WhatsAppPlayground
          text={simResult?.text ?? "Cliquez sur un exemple ci-dessus ou tapez un message client pour tester la conversation réelle (les boutons, listes et carrousels sont cliquables)."}
          businesses={simResult?.businesses ?? []}
          media={simResult?.media ?? []}
          history={chatHistory.slice(0, -1)}
          loading={testing}
          onSelectAction={(msg) => {
            setTestMessage(msg);
            void runPlayground(msg, false);
          }}
          formCategory={simResult?.formCategory ?? null}
          defaultMode={
            simResult?.media?.length
              ? "carousel"
              : simResult?.formBusinessId
                ? "form"
                : (simResult?.businesses?.length ?? 0) > 1
                  ? "list"
                  : "buttons"
          }
        />
      </Panel>
    </div>
  );
}
