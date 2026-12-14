import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { PageHeader, Panel, fieldClass } from "@/components/nexora/ui";
import { Button } from "@/components/ui/button";
import { fetchCentralWhatsapp, fetchRpc, type CentralWhatsappStatus } from "@/lib/nexora/api";
import { useSession } from "@/lib/supabase/session";

export const Route = createFileRoute("/admin/whatsapp")({ component: CentralWhatsappPage });

function CentralWhatsappPage() {
  const { access } = useSession();
  const [status, setStatus] = useState<CentralWhatsappStatus | null>(null);
  const [phone, setPhone] = useState("");
  const [error, setError] = useState<string | null>(null);

  async function load(replacePhone = false) {
    const next = await fetchCentralWhatsapp();
    setStatus(next);
    setPhone((current) => replacePhone || current === "" ? (next.phone ?? "") : current);
  }

  useEffect(() => {
    if (!access?.isAdmin) return;
    let alive = true;
    const tick = () => {
      void load().catch((caught: unknown) => {
        if (alive) setError(caught instanceof Error ? caught.message : "Chargement impossible");
      });
    };
    tick();
    const timer = window.setInterval(tick, 5000);
    return () => {
      alive = false;
      window.clearInterval(timer);
    };
  }, [access?.isAdmin]);

  if (!access?.isAdmin) return <Panel><p className="text-sm">Accès réservé à l'administration.</p></Panel>;

  async function save() {
    try {
      await fetchRpc("save_central_phone", { p_phone: phone });
      toast.success("Numéro enregistré. La session reste non connectée.");
      await load(true);
    } catch (caught) {
      toast.error(caught instanceof Error ? caught.message : "Enregistrement impossible");
    }
  }

  async function restart() {
    try {
      const result = await fetchRpc<{ message: string }>("request_central_restart", {});
      toast.message(result.message);
      await load();
    } catch (caught) {
      toast.error(caught instanceof Error ? caught.message : "Demande impossible");
    }
  }

  const label = status?.connected ? "Connecté" : status?.configured ? "Non connecté" : "En attente de configuration";

  return (
    <div>
      <PageHeader title="WhatsApp central" description="Un seul numéro NEXORA. Les établissements ne connectent pas leur propre ligne à OpenWA." />
      {error ? <p className="mb-4 text-sm text-destructive">{error}</p> : null}
      <div className="grid gap-6 lg:grid-cols-[1.2fr_0.8fr]">
        <Panel>
          <p className="text-sm text-muted-foreground">Statut</p>
          <p className="mt-2 text-3xl font-semibold">{label}</p>
          <dl className="mt-6 grid gap-3 text-sm">
            <div><dt className="text-muted-foreground">Numéro configuré</dt><dd>{status?.phone || "Aucun"}</dd></div>
            <div><dt className="text-muted-foreground">Identifiant de session</dt><dd className="font-mono text-xs">{status?.session_id || "Enregistrez d'abord le numéro"}</dd></div>
            <div><dt className="text-muted-foreground">Session OpenWA</dt><dd>{status?.session_status || "absente"}</dd></div>
            <div><dt className="text-muted-foreground">Dernière connexion</dt><dd>{status?.connected_at ? new Date(status.connected_at).toLocaleString("fr-FR") : "Jamais"}</dd></div>
            <div><dt className="text-muted-foreground">Messages reçus sur WhatsApp</dt><dd>{status?.inbound ?? 0}</dd></div>
            <div><dt className="text-muted-foreground">Messages confirmés par le transporteur</dt><dd>{status?.outbound ?? 0}</dd></div>
            <div><dt className="text-muted-foreground">Diagnostic OpenWA</dt><dd className="whitespace-pre-wrap">{status?.last_error || "Aucune"}</dd></div>
          </dl>
          <form className="mt-6 flex flex-wrap items-end gap-3" onSubmit={(event) => { event.preventDefault(); void save(); }}>
            <label className="grid gap-1 text-sm">Numéro central
              <input className={fieldClass} value={phone} onChange={(event) => setPhone(event.target.value)} inputMode="tel" placeholder="243..." />
            </label>
            <Button type="submit">Enregistrer le numéro</Button>
            <Button type="button" variant="outline" onClick={() => void restart()}>Demander un redémarrage</Button>
          </form>
        </Panel>
        <Panel>
          <h2 className="font-semibold">QR code</h2>
          {status?.qr?.startsWith("data:image/") ? (
            <img src={status.qr} alt="QR de liaison du numéro central NEXORA" className="mt-4 h-56 w-56" />
          ) : status?.qr ? (
            <p className="mt-3 break-all text-xs">{status.qr}</p>
          ) : (
            <p className="mt-3 text-sm text-muted-foreground">
              {status?.session_status === "qr" || status?.session_status === "starting"
                ? "OpenWA prépare le QR ou un code de liaison. La page se rafraîchit toutes les 5 s."
                : "Le QR apparaîtra ici lorsque OpenWA en émet un. Vérifiez que OPENWA_SESSION_ID sur Railway est identique à l'identifiant de session ci-contre."}
            </p>
          )}
          <p className="mt-4 text-sm text-muted-foreground">Moteur IA : les réglages sont dans Assistant. Le worker Redis n'est pas démarré.</p>
        </Panel>
      </div>
    </div>
  );
}
