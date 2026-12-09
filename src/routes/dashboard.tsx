import { createFileRoute, Link, Outlet } from "@tanstack/react-router";
import { Logo } from "@/components/nexora/Logo";
import { DemoBadge } from "@/components/nexora/ui";
import { NexoraProvider, useNexora } from "@/lib/nexora/store";
import { categoryLabels } from "@/lib/nexora/demo-data";

export const Route = createFileRoute("/dashboard")({
  head: () => ({ meta: [{ title: "Tableau de bord — NEXORA" }, { name: "description", content: "Espace établissement NEXORA (démo)." }, { property: "og:title", content: "Tableau de bord — NEXORA" }, { property: "og:description", content: "Espace établissement NEXORA (démo)." }, { property: "og:type", content: "website" }, { name: "twitter:card", content: "summary" }] }),
  component: () => <NexoraProvider><Shell /></NexoraProvider>,
});

function Shell() {
  const { businesses, current, setCurrentId } = useNexora();
  return (
    <div className="min-h-screen bg-background md:grid md:grid-cols-[240px_1fr]">
      <aside className="bg-sidebar p-5 text-sidebar-foreground">
        <Link to="/"><Logo inverted /></Link>
        <nav className="mt-8 grid gap-1 text-sm">
          <Link to="/dashboard" activeOptions={{ exact: true }} className="rounded-md px-3 py-2 hover:bg-sidebar-accent" activeProps={{ className: "bg-sidebar-accent text-sidebar-accent-foreground" }}>Vue d'ensemble</Link>
          <Link to="/dashboard/onboarding" className="rounded-md px-3 py-2 hover:bg-sidebar-accent" activeProps={{ className: "bg-sidebar-accent text-sidebar-accent-foreground" }}>Profil établissement</Link>
        </nav>
      </aside>
      <div>
        <header className="flex flex-wrap items-center justify-between gap-3 border-b border-border bg-card px-6 py-3">
          <label className="flex items-center gap-2 text-sm">Établissement
            <select value={current.id} onChange={(e) => setCurrentId(e.target.value)} className="rounded-md border border-input bg-background px-2 py-1.5">
              {businesses.map((b) => <option key={b.id} value={b.id}>{b.name} · {categoryLabels[b.category]}</option>)}
            </select>
          </label>
          <DemoBadge>Données de démonstration</DemoBadge>
        </header>
        <main className="p-6"><Outlet /></main>
      </div>
    </div>
  );
}
