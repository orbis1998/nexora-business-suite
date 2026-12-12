import { createFileRoute, Link, Outlet, useRouterState } from "@tanstack/react-router";
import { AppShell } from "@/components/nexora/app-shell";

export const Route = createFileRoute("/dashboard")({
  head: () => ({
    meta: [
      { title: "Mon établissement — NEXORA" },
      { name: "description", content: "Gestion de l'établissement sur NEXORA." },
    ],
  }),
  component: Shell,
});

const links = [
  ["/dashboard", "Vue d'ensemble"],
  ["/dashboard/statistiques", "Activité"],
  ["/dashboard/conversations", "Conversations"],
  ["/dashboard/abonnement", "Abonnement"],
  ["/dashboard/onboarding", "Profil"],
  ["/dashboard/whatsapp", "Contact"],
] as const;

function Shell() {
  const path = useRouterState({ select: (state) => state.location.pathname });
  return (
    <AppShell>
      <nav className="mb-6 flex gap-2 overflow-x-auto" aria-label="Établissement">
        {links.map(([to, label]) => {
          const active = to === "/dashboard" ? path === "/dashboard" || path === "/dashboard/" : path.startsWith(to);
          return (
            <Link key={to} to={to} className={active ? "shrink-0 rounded-md bg-secondary px-3 py-2 text-sm text-foreground" : "shrink-0 rounded-md px-3 py-2 text-sm text-muted-foreground hover:bg-secondary hover:text-foreground"}>
              {label}
            </Link>
          );
        })}
      </nav>
      <Outlet />
    </AppShell>
  );
}
