import { createFileRoute, Link, Outlet, useRouterState } from "@tanstack/react-router";
import { AppShell } from "@/components/nexora/app-shell";
import { useSession } from "@/lib/supabase/session";

export const Route = createFileRoute("/admin")({
  head: () => ({ meta: [{ title: "Administration — NEXORA" }] }),
  component: AdminLayout,
});

const linkClass = "shrink-0 rounded-md px-3 py-2 text-sm text-muted-foreground hover:bg-secondary hover:text-foreground";

function AdminLayout() {
  const { access } = useSession();
  const path = useRouterState({ select: (state) => state.location.pathname });
  return (
    <AppShell>
      {access?.isAdmin ? (
        <nav className="mb-6 flex gap-2 overflow-x-auto">
          <AdminLink to="/admin" current={path} label="Vue d'ensemble" exact />
          <AdminLink to="/admin/etablissements" current={path} label="Établissements" />
          <AdminLink to="/admin/clients" current={path} label="Clients" />
          <AdminLink to="/admin/conversations" current={path} label="Conversations" />
          <AdminLink to="/admin/reservations" current={path} label="Réservations" />
          <AdminLink to="/admin/commandes" current={path} label="Commandes" />
          <AdminLink to="/admin/abonnements" current={path} label="Abonnements" />
          <AdminLink to="/admin/assistant" current={path} label="Assistant" />
          <AdminLink to="/admin/whatsapp" current={path} label="WhatsApp central" />
          <AdminLink to="/admin/operateurs" current={path} label="Opérateurs" />
          <AdminLink to="/admin/parametres" current={path} label="Paramètres" />
        </nav>
      ) : null}
      <Outlet />
    </AppShell>
  );
}

function AdminLink({ to, label, current, exact }: { to: "/admin" | "/admin/etablissements" | "/admin/clients" | "/admin/conversations" | "/admin/reservations" | "/admin/commandes" | "/admin/abonnements" | "/admin/assistant" | "/admin/whatsapp" | "/admin/operateurs" | "/admin/parametres"; label: string; current: string; exact?: boolean }) {
  const active = exact ? current === to : current === to || current.startsWith(`${to}/`);
  return (
    <Link to={to} className={active ? `${linkClass} bg-secondary text-foreground` : linkClass}>
      {label}
    </Link>
  );
}
