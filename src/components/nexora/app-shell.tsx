import { Link, useNavigate, useRouterState } from "@tanstack/react-router";
import { Building2, CalendarCheck, CreditCard, LayoutDashboard, LogOut, Menu, MessageSquare, Phone, Settings, Store, Users, UtensilsCrossed, X } from "lucide-react";
import type { ReactNode } from "react";
import { useEffect, useState } from "react";
import { Logo } from "@/components/nexora/Logo";
import { SetupHelp } from "@/components/nexora/setup-help";
import { getSupabase } from "@/lib/supabase/client";
import { useSession } from "@/lib/supabase/session";

const itemClass = "flex items-center gap-2 rounded-md px-3 py-2 text-sm text-sidebar-foreground/90 hover:bg-sidebar-accent hover:text-sidebar-accent-foreground";
const activeClass = `${itemClass} bg-sidebar-accent text-sidebar-accent-foreground`;

export function AppShell({ children }: { children: ReactNode }) {
  const { ready, configured, session, access } = useSession();
  const navigate = useNavigate();
  const path = useRouterState({ select: (state) => state.location.pathname });
  const [open, setOpen] = useState(false);

  useEffect(() => {
    if (ready && configured && !session) void navigate({ to: "/connexion" });
  }, [ready, configured, session, navigate]);

  useEffect(() => {
    setOpen(false);
  }, [path]);

  if (!configured) return <main className="p-6"><SetupHelp /></main>;
  if (!ready || !session) {
    return (
      <div className="grid min-h-screen place-items-center bg-navy text-navy-foreground">
        <p className="text-sm">Ouverture du tableau de bord…</p>
      </div>
    );
  }

  const showAdmin = Boolean(access && (access.isAdmin || access.claimOpen));
  const onAdmin = path === "/espace" || path.startsWith("/admin");

  async function signOut() {
    await getSupabase()?.auth.signOut();
    void navigate({ to: "/" });
  }

  return (
    <div className="min-h-screen bg-background md:grid md:grid-cols-[240px_1fr]">
      <header className="flex items-center justify-between bg-navy px-4 py-3 text-navy-foreground md:hidden">
        <Link to="/espace" aria-label="NEXORA"><Logo inverted /></Link>
        <button type="button" className="inline-flex h-10 w-10 items-center justify-center rounded-md border border-sidebar-border" aria-expanded={open} aria-controls="workspace-nav" onClick={() => setOpen((value) => !value)}>
          {open ? <X className="h-4 w-4" /> : <Menu className="h-4 w-4" />}
          <span className="sr-only">{open ? "Fermer le menu" : "Ouvrir le menu"}</span>
        </button>
      </header>
      <aside id="workspace-nav" className={`${open ? "flex" : "hidden"} flex-col bg-sidebar p-4 text-sidebar-foreground md:flex`}>
        <Link to="/espace" className="hidden md:inline-flex" aria-label="NEXORA"><Logo inverted /></Link>
        <p className="mt-6 text-xs font-medium uppercase tracking-wide text-sidebar-foreground/70">Espace de travail</p>
        <nav className="mt-3 grid gap-1" aria-label="Espace de travail">
          {showAdmin ? (
            <>
              <NavItem to="/admin" icon={LayoutDashboard} label="Tableau de bord" exact />
              <NavItem to="/admin/etablissements" icon={Store} label="Établissements" />
              <NavItem to="/admin/clients" icon={Users} label="Clients" />
              <NavItem to="/admin/conversations" icon={MessageSquare} label="Conversations" />
              <NavItem to="/admin/reservations" icon={CalendarCheck} label="Réservations" />
              <NavItem to="/admin/commandes" icon={UtensilsCrossed} label="Commandes" />
              <NavItem to="/admin/abonnements" icon={CreditCard} label="Abonnements" />
              <NavItem to="/admin/whatsapp" icon={Phone} label="WhatsApp central" />
              <NavItem to="/admin/parametres" icon={Settings} label="Paramètres" />
            </>
          ) : null}
          <NavItem to="/dashboard" icon={Store} label="Mon établissement" exact />
          <NavItem to="/dashboard/statistiques" icon={LayoutDashboard} label="Activité" />
          <NavItem to="/dashboard/conversations" icon={MessageSquare} label="Conversations" />
          <NavItem to="/dashboard/abonnement" icon={CreditCard} label="Abonnement" />
          <NavItem to="/dashboard/onboarding" icon={Building2} label="Profil établissement" />
          <NavItem to="/dashboard/whatsapp" icon={Phone} label="Contact WhatsApp" />
        </nav>
        <div className="mt-auto pt-8">
          <p className="truncate text-xs text-sidebar-foreground/70">{session.user.email}</p>
          <p className="mt-1 text-xs text-sidebar-foreground/70">{access?.isAdmin ? "Administrateur" : "Établissement"}</p>
          <button type="button" className={`${itemClass} mt-3 w-full`} onClick={() => void signOut()}>
            <LogOut className="h-4 w-4" /> Se déconnecter
          </button>
        </div>
      </aside>
      <div className="min-w-0">
        <header className="hidden items-center justify-between border-b border-border bg-card px-6 py-3 md:flex">
          <div>
            <p className="text-sm font-medium">{onAdmin ? "Administration NEXORA" : "Établissement"}</p>
            <p className="text-xs text-muted-foreground">{onAdmin ? "Registre, conversations et ligne centrale" : "Fiche, offres et demandes"}</p>
          </div>
          <button type="button" className="inline-flex items-center gap-2 text-sm font-medium" onClick={() => void signOut()}>
            <LogOut className="h-4 w-4" /> Se déconnecter
          </button>
        </header>
        <main className="p-4 sm:p-6">{children}</main>
      </div>
    </div>
  );
}

function NavItem({ to, icon: Icon, label, exact }: { to: "/admin" | "/admin/etablissements" | "/admin/clients" | "/admin/conversations" | "/admin/reservations" | "/admin/commandes" | "/admin/abonnements" | "/admin/whatsapp" | "/admin/parametres" | "/dashboard" | "/dashboard/statistiques" | "/dashboard/conversations" | "/dashboard/abonnement" | "/dashboard/onboarding" | "/dashboard/whatsapp"; icon: typeof Store; label: string; exact?: boolean }) {
  return (
    <Link to={to} className={itemClass} activeOptions={{ exact: Boolean(exact) }} activeProps={{ className: activeClass }}>
      <Icon className="h-4 w-4" /> {label}
    </Link>
  );
}
