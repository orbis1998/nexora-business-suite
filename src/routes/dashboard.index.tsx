import { createFileRoute } from "@tanstack/react-router";
import { PageHeader, Panel, StatusPill } from "@/components/nexora/ui";
import { useNexora } from "@/lib/nexora/store";
import { kpisByCategory } from "@/lib/nexora/demo-data";

export const Route = createFileRoute("/dashboard/")({ component: Overview });

function Overview() {
  const { current, modules, updateRow } = useNexora();
  return (
    <div>
      <PageHeader title={current.name} description={`${current.tagline} · ${current.address}`} />
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {kpisByCategory[current.category].map((k) => <Panel key={k.label}><p className="text-sm text-muted-foreground">{k.label} (démo)</p><p className="mt-2 text-2xl font-semibold">{k.value}</p><p className="text-xs text-success">{k.delta}</p></Panel>)}
      </div>
      {modules.map((m) => (
        <Panel key={m.id} className="mt-6 overflow-x-auto">
          <h2 className="font-semibold">{m.label}</h2><p className="mb-3 text-sm text-muted-foreground">{m.description}</p>
          <table className="w-full text-sm"><thead><tr>{m.columns.map((c) => <th key={c.key} className="py-2 text-left font-medium text-muted-foreground">{c.label}</th>)}</tr></thead>
            <tbody>{m.rows.map((r) => <tr key={r.id} className="border-t border-border">{m.columns.map((c) => <td key={c.key} className="py-2">
              {c.format === "status" && m.statuses ? <button type="button" title="Changer le statut" onClick={() => { const s = m.statuses!; const i = s.indexOf(String(r[c.key])); updateRow(m.id, r.id, { [c.key]: s[(i + 1) % s.length]! }); }}><StatusPill value={String(r[c.key])} /></button>
                : c.format === "money" ? `${r[c.key]} USD` : r[c.key]}</td>)}</tr>)}</tbody></table>
        </Panel>
      ))}
    </div>
  );
}
