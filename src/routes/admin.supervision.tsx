import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { PageHeader, Panel, StatusPill } from "@/components/nexora/ui";
import { fetchRpc } from "@/lib/nexora/api";
import { useSession } from "@/lib/supabase/session";

export const Route = createFileRoute("/admin/supervision")({ component: SupervisionPage });

type Board = {
  auto_reservations: number;
  incomplete_reservations: number;
  outbound_dead: number;
  outbound_queued: number;
  webhook_dead: number;
  forms_used_24h: number;
  human_conversations: number;
  recent_events: { id: string; kind: string; severity: string; detail: string; created_at: string }[];
  recent_dead_outbound: { id: string; kind: string; chat: string; attempts: number; last_error: string | null; updated_at: string }[];
};

function SupervisionPage() {
  const { access } = useSession();
  const [board, setBoard] = useState<Board | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!access?.isAdmin) return;
    void fetchRpc<Board>("admin_supervision_board", {})
      .then(setBoard)
      .catch((caught: unknown) => setError(caught instanceof Error ? caught.message : "Chargement impossible"));
  }, [access?.isAdmin]);

  if (!access?.isAdmin) return <p className="text-sm text-muted-foreground">Accès réservé à l'administration.</p>;

  const cards = board ? [
    ["Réservations auto", board.auto_reservations],
    ["Infos incomplètes", board.incomplete_reservations],
    ["Outbound en file", board.outbound_queued],
    ["Outbound en échec", board.outbound_dead],
    ["Webhooks en échec", board.webhook_dead],
    ["Formulaires 24 h", board.forms_used_24h],
    ["Conversations humaines", board.human_conversations],
  ] as const : [];

  return (
    <div className="space-y-8">
      <PageHeader title="Centre de supervision" description="Ce que fait réellement l’IA : réservations, formulaires, notifications et erreurs." />
      {error ? <p className="text-sm text-destructive">{error}</p> : null}
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {cards.map(([label, value]) => (
          <Panel key={label}>
            <p className="text-xs uppercase tracking-wide text-muted-foreground">{label}</p>
            <p className="mt-2 text-2xl font-semibold">{value}</p>
          </Panel>
        ))}
      </div>
      <Panel className="overflow-x-auto">
        <h2 className="mb-3 font-semibold">Événements récents</h2>
        <table className="w-full text-sm">
          <thead><tr>{["Quand", "Type", "Sévérité", "Détail"].map((h) => <th key={h} className="py-2 pr-3 text-left text-xs uppercase text-muted-foreground">{h}</th>)}</tr></thead>
          <tbody>
            {(board?.recent_events ?? []).map((row) => (
              <tr key={row.id} className="border-t border-border">
                <td className="py-3 pr-3 text-xs">{new Date(row.created_at).toLocaleString("fr-FR")}</td>
                <td className="py-3 pr-3">{row.kind}</td>
                <td className="py-3 pr-3"><StatusPill value={row.severity} /></td>
                <td className="py-3 pr-3">{row.detail}</td>
              </tr>
            ))}
          </tbody>
        </table>
        {(board?.recent_events?.length ?? 0) === 0 ? <p className="mt-3 text-sm text-muted-foreground">Aucun événement.</p> : null}
      </Panel>
      <Panel className="overflow-x-auto">
        <h2 className="mb-3 font-semibold">Notifications WhatsApp en échec</h2>
        <table className="w-full text-sm">
          <thead><tr>{["Quand", "Kind", "Chat", "Tentatives", "Erreur"].map((h) => <th key={h} className="py-2 pr-3 text-left text-xs uppercase text-muted-foreground">{h}</th>)}</tr></thead>
          <tbody>
            {(board?.recent_dead_outbound ?? []).map((row) => (
              <tr key={row.id} className="border-t border-border">
                <td className="py-3 pr-3 text-xs">{new Date(row.updated_at).toLocaleString("fr-FR")}</td>
                <td className="py-3 pr-3">{row.kind}</td>
                <td className="py-3 pr-3 text-xs">{row.chat}</td>
                <td className="py-3 pr-3">{row.attempts}</td>
                <td className="py-3 pr-3 text-xs">{row.last_error || "—"}</td>
              </tr>
            ))}
          </tbody>
        </table>
        {(board?.recent_dead_outbound?.length ?? 0) === 0 ? <p className="mt-3 text-sm text-muted-foreground">Aucun envoi mort.</p> : null}
      </Panel>
    </div>
  );
}
