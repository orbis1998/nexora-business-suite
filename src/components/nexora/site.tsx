import { Link } from "@tanstack/react-router";
import { ArrowRight, Menu, X } from "lucide-react";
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

const mobileGroups = [
  { title: "Explorer", links: links.slice(0, 2) },
  { title: "Pour les professionnels", links: links.slice(2, 5) },
  { title: "Aide", links: links.slice(5) },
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

  useEffect(() => {
    if (!open) return;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    function closeOnEscape(event: KeyboardEvent) {
      if (event.key === "Escape") setOpen(false);
    }
    document.addEventListener("keydown", closeOnEscape);
    return () => {
      document.removeEventListener("keydown", closeOnEscape);
      document.body.style.overflow = previousOverflow;
    };
  }, [open]);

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
        <>
          <button
            type="button"
            tabIndex={-1}
            aria-label="Fermer la navigation"
            className="fixed inset-x-0 bottom-0 top-[4.25rem] z-30 bg-navy/20 backdrop-blur-sm xl:hidden"
            onClick={() => setOpen(false)}
          />
          <nav
            id="site-menu"
            className="fixed inset-x-0 bottom-0 top-[4.25rem] z-40 overflow-y-auto border-t border-border/70 bg-background/95 px-5 pb-8 pt-5 text-foreground backdrop-blur-2xl xl:hidden"
            aria-label="Navigation mobile"
          >
            <div className="mx-auto max-w-2xl">
              <div className="rounded-[1.6rem] bg-navy p-5 text-navy-foreground sm:p-6">
                <p className="text-xs font-medium text-navy-foreground/65">Espace professionnel</p>
                <h2 className="mt-2 max-w-sm font-display text-2xl font-semibold leading-tight">Faites découvrir votre établissement.</h2>
                <AccountCta
                  className="mt-4 min-h-11 w-full justify-between rounded-xl bg-card px-4 font-semibold text-foreground hover:bg-background sm:w-auto sm:min-w-64"
                  onClick={() => setOpen(false)}
                >
                  <span>Référencer mon établissement</span>
                  <ArrowRight className="h-4 w-4" />
                </AccountCta>
              </div>

              <div className="mt-6 grid gap-x-8 gap-y-5 sm:grid-cols-2">
                {mobileGroups.map((group) => (
                  <section key={group.title} aria-label={group.title}>
                    <h3 className="mb-2 px-1 text-xs font-semibold text-muted-foreground">{group.title}</h3>
                    <ul className="divide-y divide-border/70">
                      {group.links.map(([label, hash]) => (
                        <li key={hash}>
                          <Link
                            to="/"
                            hash={hash}
                            className="flex min-h-11 items-center justify-between rounded-lg px-1 text-[0.95rem] font-medium transition-colors hover:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                            onClick={() => setOpen(false)}
                          >
                            {label}
                            <ArrowRight className="h-3.5 w-3.5 text-muted-foreground/60" />
                          </Link>
                        </li>
                      ))}
                    </ul>
                  </section>
                ))}
              </div>

              <Link
                to={signedIn ? "/espace" : "/connexion"}
                className="mt-6 flex min-h-12 items-center justify-between rounded-xl border border-border bg-card px-4 text-sm font-semibold transition-colors hover:bg-secondary"
                onClick={() => setOpen(false)}
              >
                {signedIn ? "Ouvrir mon tableau de bord" : "Connexion à mon espace"}
                <ArrowRight className="h-4 w-4" />
              </Link>
            </div>
          </nav>
        </>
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
    if (!href) return <PageLink to={item.fallback.to} {...(item.fallback.hash ? { hash: item.fallback.hash } : {})} className={className}>{item.fallback.label}</PageLink>;
    return <a href={href} target="_blank" rel="noreferrer" className={className}>{item.label}</a>;
  }
  return <PageLink to={item.to} {...(item.hash ? { hash: item.hash } : {})} className={className}>{item.label}</PageLink>;
}

function PageLink({ to, hash, className, children }: { to: "/" | "/connexion" | "/inscription" | "/espace"; hash?: string; className: string; children: ReactNode }) {
  if (hash) return <Link to={to} hash={hash} className={className}>{children}</Link>;
  return <Link to={to} className={className}>{children}</Link>;
}
