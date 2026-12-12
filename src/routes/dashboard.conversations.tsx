import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { PageHeader, Panel, StatusPill } from "@/components/nexora/ui";
import { fetchMyBusinesses, type BusinessSummary } from "@/lib/nexora/api";
import { fetchMemberThreads, type MemberThread } from "@/lib/nexora/workspace-api";
import { useSession } from "@/lib/supabase/session";

export const Route = createFileRoute("/dashboard/conversations")({ component: ThreadsPage });

function ThreadsPage() {
  const { session } = useSession();
  const [businesses, setBusinesses] = useState<BusinessSummary[]>([]);
  const [currentId, setCurrentId] = useState("");
  const [rows, setRows] = useState<MemberThread[]>([]);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!session) return;
    void fetchMyBusinesses().then((list) => {
      setBusinesses(list);
      setCurrentId(list[0]?.id ?? "");
    }).catch((caught: unknown) => setError(caught instanceof Error ? caught.message : "Chargement impossible"));
  }, [session]);

  useEffect(() => {
    if (!currentId) return;
    void fetchMemberThreads(currentId).then(setRows).catch((caught: unknown) => setError(caught instanceof Error ? caught.message : "Chargement impossible"));
  }, [currentId]);

  return (
    <div>
      <PageHeader title="Conversations" description="Fils qui concernent cet établissement. La session WhatsApp reste celle de NEXORA." />
      {error ? <p className="mb-4 text-sm text-destructive">{error}</p> : null}
      {businesses.length > 1 ? (
        <select className="mb-4 w-full max-w-sm rounded-md border border-input bg-background px-3 py-2 text-sm" value={currentId} onChange={(event) => setCurrentId(event.target.value)} aria-label="Établissement">
          {businesses.map((business) => <option key={business.id} value={business.id}>{business.name}</option>)}
        </select>
      ) : null}
      <Panel>
        {rows.length === 0 ? <p className="text-sm text-muted-foreground">Aucune conversation ne concerne encore cet établissement.</p> : (
          <ul className="divide-y divide-border">
            {rows.map((row) => (
              <li key={row.id} className="py-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="font-medium">{row.customer_name || "Client"}</p>
                  <StatusPill value={row.mode === "human" ? "Opérateur" : "Agent"} />
                </div>
                <p className="mt-1 text-sm text-muted-foreground">{row.last_body || "Sans message"}</p>
                <p className="mt-1 text-xs text-muted-foreground">{row.source === "sandbox" ? "Bac à sable" : "WhatsApp"} · {row.status}</p>
              </li>
            ))}
          </ul>
        )}
      </Panel>
    </div>
  );
}
