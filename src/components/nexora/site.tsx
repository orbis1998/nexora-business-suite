import { Link } from "@tanstack/react-router";
import { Menu, X } from "lucide-react";
import { useEffect, useState, type ReactNode } from "react";
import { Logo } from "@/components/nexora/Logo";
import { Button } from "@/components/ui/button";
import { nexoraWhatsappUrl, type WhatsappIntent } from "@/lib/nexora/whatsapp";
import { useSession } from "@/lib/supabase/session";

const links = [
  ["Découvrir", "decouvrir"],
  ["Fonctionnement", "fonctionnement"],
  ["Pour les établissements", "etablissements"],
  ["Nos solutions", "solutions"],
  ["Abonnements", "abonnement"],
  ["FAQ", "faq"],
] as const;

function useSignedIn() {
  const { session } = useSession();
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);
  return mounted && Boolean(session);
}

export function AccountCta({
  children,
  variant = "default",
  className,
  onClick,
}: {
  children: ReactNode;
  variant?: "default" | "secondary" | "outline" | "ghost" | "link";
  className?: string;
  onClick?: () => void;
}) {
  const signedIn = useSignedIn();
  return (
    <Button asChild variant={variant} className={className}>
      {signedIn ? (
        <Link to="/dashboard/onboarding" onClick={onClick}>{children}</Link>
      ) : (
        <Link to="/inscription" onClick={onClick}>{children}</Link>
      )}
    </Button>
  );
}

export function SiteHeader() {
  const signedIn = useSignedIn();
  const [open, setOpen] = useState(false);

  return (
    <header className="sticky top-0 z-30 border-b border-border bg-background/95 backdrop-blur-sm">
      <div className="mx-auto flex h-[4.25rem] max-w-7xl items-center justify-between gap-4 px-5">
        <Link to="/" aria-label="NEXORA, accueil"><Logo /></Link>
        <nav className="hidden items-center gap-5 font-sans text-[0.78rem] tracking-wide text-muted-foreground xl:flex" aria-label="Navigation principale">
          {links.map(([label, hash]) => (
            <Link key={hash} to="/" hash={hash} className="rounded-sm hover:text-foreground">{label}</Link>
          ))}
        </nav>
        <div className="hidden items-center gap-2 lg:flex">
          {signedIn ? (
            <Button asChild variant="ghost"><Link to="/espace">Tableau de bord</Link></Button>
          ) : (
            <Button asChild variant="ghost"><Link to="/connexion">Connexion</Link></Button>
          )}
          <AccountCta>Référencer mon établissement</AccountCta>
        </div>
        <button
          type="button"
          className="inline-flex h-10 w-10 items-center justify-center rounded-md border border-border xl:hidden"
          aria-expanded={open}
          aria-controls="site-menu"
          onClick={() => setOpen((value) => !value)}
        >
          {open ? <X className="h-4 w-4" /> : <Menu className="h-4 w-4" />}
          <span className="sr-only">{open ? "Fermer le menu" : "Ouvrir le menu"}</span>
        </button>
      </div>
      {open ? (
        <nav id="site-menu" className="grid gap-1 border-t border-border px-5 py-3 text-sm xl:hidden" aria-label="Navigation mobile">
          <AccountCta className="mb-2 w-full" onClick={() => setOpen(false)}>Référencer mon établissement</AccountCta>
          {links.map(([label, hash]) => (
            <Link key={hash} to="/" hash={hash} className="rounded-md px-2 py-2.5 hover:bg-secondary" onClick={() => setOpen(false)}>{label}</Link>
          ))}
          {signedIn ? (
            <Link to="/espace" className="rounded-md px-2 py-2.5 hover:bg-secondary" onClick={() => setOpen(false)}>Tableau de bord</Link>
          ) : (
            <Link to="/connexion" className="rounded-md px-2 py-2.5 hover:bg-secondary" onClick={() => setOpen(false)}>Connexion</Link>
          )}
        </nav>
      ) : null}
    </header>
  );
}

type FooterItem =
  | { label: string; to: "/" | "/connexion" | "/inscription" | "/espace"; hash?: string }
  | { label: string; intent: WhatsappIntent; fallback: { label: string; to: "/" | "/inscription"; hash?: string } };

const produit: FooterItem[] = [
  { label: "Découvrir les établissements", to: "/", hash: "decouvrir" },
  { label: "Fonctionnement", to: "/", hash: "fonctionnement" },
  { label: "Assistant NEXORA", to: "/", hash: "whatsapp" },
  { label: "Nos solutions", to: "/", hash: "solutions" },
  { label: "Abonnements", to: "/", hash: "abonnement" },
];

const pros: FooterItem[] = [
  { label: "Référencer mon établissement", to: "/inscription" },
  { label: "Restaurants", to: "/", hash: "restaurants" },
  { label: "Hôtels", to: "/", hash: "hotels" },
  { label: "Logements meublés", to: "/", hash: "logements" },
  { label: "Salons et bien-être", to: "/", hash: "salons" },
  { label: "Connexion à mon espace", to: "/connexion" },
];

const help: FooterItem[] = [
  { label: "Centre d'aide", to: "/", hash: "faq" },
  { label: "Questions fréquentes", to: "/", hash: "faq" },
  { label: "Contacter NEXORA", intent: "pro", fallback: { label: "Créer un compte", to: "/inscription" } },
  { label: "Parler sur WhatsApp", intent: "client", fallback: { label: "Explorer les établissements", to: "/", hash: "decouvrir" } },
];

export function SiteFooter() {
  return (
    <footer className="border-t border-sidebar-border bg-navy text-navy-foreground">
      <div className="mx-auto grid max-w-7xl gap-10 px-5 py-14 sm:grid-cols-2 lg:grid-cols-4">
        <div>
          <Logo inverted />
          <p className="mt-4 font-display text-lg">Discover. Connect. Experience.</p>
          <p className="mt-3 max-w-xs text-sm leading-relaxed text-sidebar-foreground">NEXORA rapproche les clients des établissements grâce à la découverte intelligente, aux échanges sur WhatsApp et à des outils de gestion conçus pour les professionnels.</p>
        </div>
        <FooterGroup title="Produit" links={produit} />
        <FooterGroup title="Pour les professionnels" links={pros} />
        <FooterGroup title="Accompagnement" links={help} />
      </div>
      <div className="border-t border-sidebar-border px-5 py-5 text-center text-xs leading-relaxed text-sidebar-foreground">
        <p>© 2026 NEXORA. Tous droits réservés.</p>
        <p>Kinshasa, République démocratique du Congo.</p>
      </div>
    </footer>
  );
}

function FooterGroup({ title, links }: { title: string; links: FooterItem[] }) {
  return (
    <div>
      <p className="text-sm font-medium">{title}</p>
      <ul className="mt-3 grid gap-2 text-sm text-sidebar-foreground">
        {links.map((item) => (
          <li key={item.label}><FooterAnchor item={item} /></li>
        ))}
      </ul>
    </div>
  );
}

function FooterAnchor({ item }: { item: FooterItem }) {
  const className = "hover:text-navy-foreground";
  if ("intent" in item) {
    const href = nexoraWhatsappUrl(item.intent);
    if (!href) return <PageLink to={item.fallback.to} hash={item.fallback.hash} className={className}>{item.fallback.label}</PageLink>;
    return <a href={href} target="_blank" rel="noreferrer" className={className}>{item.label}</a>;
  }
  return <PageLink to={item.to} hash={item.hash} className={className}>{item.label}</PageLink>;
}

function PageLink({ to, hash, className, children }: { to: "/" | "/connexion" | "/inscription" | "/espace"; hash?: string; className: string; children: ReactNode }) {
  if (hash) return <Link to={to} hash={hash} className={className}>{children}</Link>;
  return <Link to={to} className={className}>{children}</Link>;
}
