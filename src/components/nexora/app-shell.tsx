import { Link, useNavigate, useRouterState } from "@tanstack/react-router";
import {
  Activity,
  Bot,
  Building2,
  CalendarCheck,
  CreditCard,
  ExternalLink,
  Images,
  LayoutDashboard,
  LogOut,
  Menu,
  MessageSquare,
  Phone,
  Settings,
  Store,
  Users,
  UtensilsCrossed,
  Workflow,
  BookOpen,
  X,
  type LucideIcon,
} from "lucide-react";
import type { ReactNode } from "react";
import { useEffect, useState } from "react";
import { Logo } from "@/components/nexora/Logo";
import { SetupHelp } from "@/components/nexora/setup-help";
import { getSupabase } from "@/lib/supabase/client";
import { useSession } from "@/lib/supabase/session";

type WorkspacePath =
  | "/admin"
  | "/admin/etablissements"
  | "/admin/clients"
  | "/admin/conversations"
  | "/admin/reservations"
  | "/admin/commandes"
  | "/admin/abonnements"
  | "/admin/assistant"
  | "/admin/connaissances"
  | "/admin/automatisations"
  | "/admin/supervision"
  | "/admin/whatsapp"
  | "/admin/operateurs"
  | "/admin/parametres"
  | "/dashboard"
  | "/dashboard/statistiques"
  | "/dashboard/reservations"
  | "/dashboard/conversations"
  | "/dashboard/abonnement"
  | "/dashboard/onboarding"
  | "/dashboard/medias"
  | "/dashboard/whatsapp";

type NavLink = {
  to: WorkspacePath;
  icon: LucideIcon;
  label: string;
  exact?: boolean;
};

const adminGroups: { title: string; items: NavLink[] }[] = [
  { title: "Pilotage", items: [
    { to: "/admin", icon: LayoutDashboard, label: "Vue d’ensemble", exact: true },
  ] },
  { title: "À traiter", items: [
    { to: "/admin/etablissements", icon: Store, label: "Établissements" },
    { to: "/admin/reservations", icon: CalendarCheck, label: "Réservations" },
    { to: "/admin/commandes", icon: UtensilsCrossed, label: "Commandes" },
  ] },
  { title: "Relations", items: [
    { to: "/admin/conversations", icon: MessageSquare, label: "Conversations" },
    { to: "/admin/clients", icon: Users, label: "Clients" },
  ] },
  { title: "Plateforme", items: [
    { to: "/admin/assistant", icon: Bot, label: "Assistant" },
    { to: "/admin/connaissances", icon: BookOpen, label: "Connaissances" },
    { to: "/admin/automatisations", icon: Workflow, label: "Automatisations" },
    { to: "/admin/supervision", icon: Activity, label: "Supervision" },
    { to: "/admin/whatsapp", icon: Phone, label: "WhatsApp central" },
    { to: "/admin/abonnements", icon: CreditCard, label: "Abonnements" },
    { to: "/admin/operateurs", icon: Users, label: "Opérateurs" },
    { to: "/admin/parametres", icon: Settings, label: "Paramètres" },
  ] },
];

const businessGroups: { title: string; items: NavLink[] }[] = [
  { title: "Activité", items: [
    { to: "/dashboard", icon: Store, label: "Vue d’ensemble", exact: true },
    { to: "/dashboard/reservations", icon: CalendarCheck, label: "Réservations" },
    { to: "/dashboard/statistiques", icon: LayoutDashboard, label: "Statistiques" },
    { to: "/dashboard/conversations", icon: MessageSquare, label: "Conversations" },
  ] },
  { title: "Établissement et compte", items: [
    { to: "/dashboard/onboarding", icon: Building2, label: "Profil établissement" },
    { to: "/dashboard/medias", icon: Images, label: "Photos et vidéos" },
    { to: "/dashboard/whatsapp", icon: Phone, label: "Contact WhatsApp" },
    { to: "/dashboard/abonnement", icon: CreditCard, label: "Abonnement" },
  ] },
];

function isCurrent(path: string, item: NavLink) {
  if (item.exact) return path === item.to || (item.to === "/dashboard" && path === "/dashboard/");
  return path === item.to || path.startsWith(`${item.to}/`);
}

export function AppShell({ children }: { children: ReactNode }) {
  const { ready, configured, session, access } = useSession();
  const navigate = useNavigate();
  const path = useRouterState({ select: (state) => state.location.pathname });
  const [open, setOpen] = useState(false);
  const showAdmin = Boolean(access && (access.isAdmin || access.claimOpen));

  useEffect(() => {
    if (ready && configured && !session) void navigate({ to: "/connexion" });
  }, [ready, configured, session, navigate]);

  useEffect(() => {
    setOpen(false);
  }, [path]);

  useEffect(() => {
    if (!ready || !session || !access) return;
    if (showAdmin && path.startsWith("/dashboard")) void navigate({ to: "/admin" });
    else if (!showAdmin && path.startsWith("/admin")) void navigate({ to: "/dashboard" });
  }, [ready, session, access, showAdmin, path, navigate]);

  if (!configured) return <main className="p-6"><SetupHelp /></main>;
  if (!ready || !session) {
    return (
      <div className="grid min-h-screen place-items-center bg-navy text-navy-foreground">
        <p className="text-sm">Ouverture de votre espace…</p>
      </div>
    );
  }
  if (!access) {
    return <div className="grid min-h-screen place-items-center bg-background text-sm text-muted-foreground">Vérification de votre accès…</div>;
  }
  if ((showAdmin && path.startsWith("/dashboard")) || (!showAdmin && path.startsWith("/admin"))) {
    return <div className="grid min-h-screen place-items-center bg-background text-sm text-muted-foreground">Ouverture de votre espace…</div>;
  }

  const onAdmin = path === "/espace" || path.startsWith("/admin");
  const visibleGroups = showAdmin ? adminGroups : businessGroups;
  const currentPage = visibleGroups.flatMap((group) => group.items).find((item) => isCurrent(path, item));

  async function signOut() {
    await getSupabase()?.auth.signOut();
    void navigate({ to: "/" });
  }

  return (
    <div className="min-h-screen bg-background lg:grid lg:grid-cols-[264px_minmax(0,1fr)]">
      <header className="sticky top-0 z-40 flex h-[68px] items-center justify-between border-b border-border/70 bg-card/95 px-4 text-foreground backdrop-blur-xl lg:hidden">
        <Link to="/espace" aria-label="NEXORA"><Logo /></Link>
        <button
          type="button"
          className="inline-flex h-10 w-10 items-center justify-center rounded-xl border border-border bg-background transition-colors hover:bg-secondary focus-visible:ring-2 focus-visible:ring-ring"
          aria-expanded={open}
          aria-controls="workspace-nav"
          onClick={() => setOpen((value) => !value)}
        >
          {open ? <X className="h-4 w-4" /> : <Menu className="h-4 w-4" />}
          <span className="sr-only">{open ? "Fermer le menu" : "Ouvrir le menu"}</span>
        </button>
      </header>

      {open ? (
        <button
          type="button"
          aria-label="Fermer le menu"
          className="fixed inset-x-0 bottom-0 top-[68px] z-20 bg-foreground/20 backdrop-blur-[2px] lg:hidden"
          onClick={() => setOpen(false)}
        />
      ) : null}

      <aside
        id="workspace-nav"
        className={`${open ? "fixed inset-x-0 top-[68px] z-30 flex max-h-[calc(100dvh-68px)]" : "hidden"} flex-col overflow-y-auto border-r border-sidebar-border bg-sidebar px-3 pb-4 pt-5 text-sidebar-foreground lg:sticky lg:top-0 lg:flex lg:h-screen lg:max-h-screen lg:min-h-screen lg:px-4 lg:py-6`}
      >
        <div className="px-2">
          <Link to="/espace" className="inline-flex" aria-label="NEXORA, accueil de l’espace">
            <Logo inverted />
          </Link>
          <p className="mt-2 text-xs text-sidebar-foreground/60">Le quotidien de votre activité</p>
        </div>

        <nav className="mt-7 grid gap-5" aria-label="Espace de travail">
          {showAdmin ? (
            adminGroups.map((group) => <NavGroup key={group.title} title={group.title} items={group.items} path={path} />)
          ) : businessGroups.map((group) => <NavGroup key={group.title} title={group.title} items={group.items} path={path} />)}
        </nav>

        <div className="mt-auto pt-8">
          <div className="rounded-2xl border border-sidebar-border bg-sidebar-accent/70 p-3">
            <div className="flex min-w-0 items-center gap-3">
              <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-sidebar-primary font-semibold text-sidebar-primary-foreground">
                {(session.user.email?.[0] ?? "N").toUpperCase()}
              </span>
              <div className="min-w-0">
                <p className="truncate text-sm font-medium">{session.user.email ?? "Compte NEXORA"}</p>
                <p className="mt-0.5 text-xs text-sidebar-foreground/60">{access?.isAdmin ? "Administration" : "Espace établissement"}</p>
              </div>
            </div>
            <button
              type="button"
              className="mt-3 inline-flex min-h-10 w-full items-center gap-2 rounded-xl px-3 text-sm text-sidebar-foreground/75 transition-colors hover:bg-sidebar-accent hover:text-sidebar-accent-foreground focus-visible:ring-2 focus-visible:ring-sidebar-ring"
              onClick={() => void signOut()}
            >
              <LogOut className="h-4 w-4" strokeWidth={1.8} />
              Se déconnecter
            </button>
          </div>
        </div>
      </aside>

      <div className="min-w-0">
        <header className="sticky top-0 z-10 hidden h-[72px] items-center justify-between border-b border-border/70 bg-background/90 px-8 backdrop-blur-xl lg:flex">
          <div>
            <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-muted-foreground">{onAdmin ? "Administration" : "Espace établissement"}</p>
            <p className="mt-0.5 text-sm font-medium text-foreground">{currentPage?.label ?? "Espace de travail"}</p>
          </div>
          <Link to="/" className="inline-flex min-h-10 items-center gap-2 rounded-xl px-3 text-sm font-medium text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground">
            Voir le registre public
            <ExternalLink className="h-3.5 w-3.5" strokeWidth={1.8} />
          </Link>
        </header>
        <main className="mx-auto w-full max-w-[1600px] p-4 sm:p-6 lg:p-8">{children}</main>
      </div>
    </div>
  );
}

function NavGroup({ title, items, path }: { title: string; items: NavLink[]; path: string }) {
  return (
    <div>
      <p className="px-3 text-[10px] font-semibold uppercase tracking-[0.18em] text-sidebar-foreground/50">{title}</p>
      <div className="mt-2 grid gap-1">
        {items.map((item) => <NavItem key={item.to} item={item} active={isCurrent(path, item)} />)}
      </div>
    </div>
  );
}

function NavItem({ item, active }: { item: NavLink; active: boolean }) {
  const Icon = item.icon;
  return (
    <Link
      to={item.to}
      aria-current={active ? "page" : undefined}
      className={`group relative flex min-h-10 items-center gap-3 rounded-xl px-3 text-[13px] font-medium transition-colors duration-200 focus-visible:ring-2 focus-visible:ring-sidebar-ring ${active ? "bg-sidebar-accent text-sidebar-accent-foreground" : "text-sidebar-foreground/75 hover:bg-sidebar-accent/70 hover:text-sidebar-accent-foreground"}`}
    >
      <span aria-hidden="true" className={`absolute bottom-2 left-0 top-2 w-0.5 rounded-full ${active ? "bg-sidebar-primary" : "bg-transparent"}`} />
      <Icon className="h-[17px] w-[17px] shrink-0" strokeWidth={1.8} />
      <span>{item.label}</span>
    </Link>
  );
}
