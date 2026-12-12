import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { PageHeader, Panel, StatusPill, fieldClass } from "@/components/nexora/ui";
import { Button } from "@/components/ui/button";
import { fetchAdminOrders, type OrderRow } from "@/lib/nexora/workspace-api";
import { formatMoney, labelOf, modeLabels, orderLabels } from "@/lib/nexora/labels";
import { useSession } from "@/lib/supabase/session";

export const Route = createFileRoute("/admin/commandes")({ component: OrdersPage });

function OrdersPage() {
  const { access } = useSession();
  const [rows, setRows] = useState<OrderRow[]>([]);
  const [query, setQuery] = useState("");
  const [status, setStatus] = useState("");
  const [offset, setOffset] = useState(0);
  const [openId, setOpenId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function load(nextOffset: number) {
    setRows(await fetchAdminOrders(query, status, nextOffset));
    setOffset(nextOffset);
  }

  useEffect(() => {
    if (!access?.isAdmin) return;
    void load(0).catch((caught: unknown) => setError(caught instanceof Error ? caught.message : "Chargement impossible"));
  }, [access?.isAdmin]);

  if (!access?.isAdmin) return <p className="text-sm text-muted-foreground">Accès réservé à l'administration.</p>;

  return (
    <div>
      <PageHeader title="Commandes" description="Commandes de restaurants enregistrées. Aucun paiement n'est marqué réglé ici." />
      <form className="mb-4 grid gap-3 md:grid-cols-3" onSubmit={(event) => { event.preventDefault(); void load(0).catch((caught: unknown) => setError(caught instanceof Error ? caught.message : "Recherche impossible")); }}>
        <input className={fieldClass} value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Référence, client ou établissement" aria-label="Recherche" />
        <select className={fieldClass} value={status} onChange={(event) => setStatus(event.target.value)} aria-label="Statut">
          <option value="">Tous les statuts</option>
          {Object.entries(orderLabels).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
        </select>
        <Button type="submit">Filtrer</Button>
      </form>
      {error ? <p className="mb-4 text-sm text-destructive">{error}</p> : null}
      <Panel>
        {rows.length === 0 ? <p className="text-sm text-muted-foreground">Aucune commande enregistrée.</p> : rows.map((row) => (
          <article key={row.id} className="border-t border-border py-4 first:border-t-0 first:pt-0">
            <button type="button" className="flex w-full flex-wrap items-center justify-between gap-2 text-left" onClick={() => setOpenId(openId === row.id ? null : row.id)}>
              <span className="font-medium">{row.ref} · {row.customer_name}</span>
              <span className="text-sm text-muted-foreground">{row.business_name} · {labelOf(modeLabels, row.mode)} · {formatMoney(row.total_cents)}</span>
              <StatusPill value={labelOf(orderLabels, row.status)} />
            </button>
            {openId === row.id ? (
              <ul className="mt-3 grid gap-1 text-sm text-muted-foreground">
                {row.items.length === 0 ? <li>Aucun article enregistré.</li> : row.items.map((item, index) => (
                  <li key={`${row.id}-${index}`}>{item.quantity} × {item.name} · {formatMoney(item.unit_price_cents)}</li>
                ))}
              </ul>
            ) : null}
          </article>
        ))}
        <div className="mt-4 flex gap-2">
          <Button type="button" variant="outline" disabled={offset === 0} onClick={() => void load(Math.max(0, offset - 40))}>Précédent</Button>
          <Button type="button" variant="outline" disabled={rows.length < 40} onClick={() => void load(offset + 40)}>Suivant</Button>
        </div>
      </Panel>
    </div>
  );
}
