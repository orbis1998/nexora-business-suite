import { createFileRoute, Link } from "@tanstack/react-router";
import {
  ArrowRight, BarChart3, Bell, BedDouble, Building2, CalendarCheck, Check, Globe2, MessageCircle, Scissors,
  Search, ShieldCheck, ShoppingBag, Sparkles, UtensilsCrossed, CalendarRange,
} from "lucide-react";
import { Logo } from "@/components/nexora/Logo";
import { DemoBadge } from "@/components/nexora/ui";
import { Button } from "@/components/ui/button";
import { Accordion, AccordionContent, AccordionItem, AccordionTrigger } from "@/components/ui/accordion";
import { photos } from "@/lib/nexora/demo-data";

export const Route = createFileRoute("/")({
  head: () => ({
    meta: [
      { title: "NEXORA — Trouvez, réservez et commandez via WhatsApp" },
      { name: "description", content: "Plateforme IA africaine de découverte, réservation et commande pour restaurants, hôtels, appartements meublés et salons de beauté." },
      { property: "og:title", content: "NEXORA — Trouvez, réservez et commandez via WhatsApp" },
      { property: "og:description", content: "L'assistant ne recommande que des établissements inscrits et approuvés." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: Home,
});

const nav = [["Fonctionnement", "#fonctionnement"], ["Catégories", "#categories"], ["Fonctionnalités", "#fonctionnalites"], ["Offres", "#offres"], ["FAQ", "#faq"]];

function Home() {
  return (
    <div className="bg-background text-foreground">
      <header className="sticky top-0 z-30 border-b border-border bg-background">
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between px-5">
          <Logo />
          <nav className="hidden gap-7 text-sm text-muted-foreground md:flex" aria-label="Navigation principale">
            {nav.map(([l, h]) => <a key={h} href={h} className="hover:text-foreground">{l}</a>)}
          </nav>
          <div className="flex gap-2">
            <Button asChild variant="ghost" className="hidden sm:inline-flex"><Link to="/dashboard">Espace pro</Link></Button>
            <Button asChild><a href="#inscription">Inscrire mon établissement</a></Button>
          </div>
        </div>
      </header>

      {/* Hero */}
      <section className="mx-auto grid max-w-6xl gap-12 px-5 py-16 md:grid-cols-2 md:items-center md:py-24">
        <div>
          <p className="mb-4 inline-flex items-center gap-2 rounded-full bg-secondary px-3 py-1 text-xs font-medium text-accent-foreground">
            <ShieldCheck className="h-3.5 w-3.5" /> Uniquement des établissements vérifiés
          </p>
          <h1 className="text-4xl font-semibold leading-tight tracking-tight md:text-5xl">
            Vos clients vous trouvent, réservent et commandent — sur WhatsApp.
          </h1>
          <p className="mt-5 max-w-lg text-lg text-muted-foreground">
            NEXORA est la plateforme de découverte, de réservation et de commande assistée par IA, née en Afrique et conçue pour s'étendre partout.
          </p>
          <div className="mt-8 flex flex-wrap gap-3">
            <Button asChild size="lg"><a href="#inscription">Inscrire mon établissement <ArrowRight /></a></Button>
            <Button asChild size="lg" variant="outline"><Link to="/dashboard">Voir la démo du tableau de bord</Link></Button>
          </div>
          <p className="mt-4 text-xs text-muted-foreground">Prototype : WhatsApp et paiements ne sont pas encore connectés.</p>
        </div>
        <div className="relative">
          <img src={photos.hero} alt="Table dressée dans un restaurant" className="aspect-[4/5] w-full rounded-2xl object-cover shadow-card md:aspect-[4/4.6]" fetchPriority="high" />
          <ChatMock />
        </div>
      </section>

      {/* How */}
      <section id="fonctionnement" className="border-y border-border bg-card py-20">
        <div className="mx-auto max-w-6xl px-5">
          <SectionTitle eyebrow="Fonctionnement" title="Quatre étapes, aucune approximation" />
          <ol className="mt-12 grid gap-6 md:grid-cols-4">
            {[
              [MessageCircle, "Le client écrit sur WhatsApp", "« Une table pour 4 à Gombe ce soir ? »"],
              [Search, "L'IA cherche dans le registre", "Uniquement parmi les établissements inscrits, actifs et approuvés. Jamais sur le web."],
              [CalendarCheck, "Le client réserve ou commande", "La disponibilité est vérifiée par des règles serveur, pas devinée par l'IA."],
              [Bell, "L'établissement est notifié", "La demande arrive dans le tableau de bord pour confirmation."],
            ].map(([Icon, t, d], i) => {
              const I = Icon as typeof Search;
              return (
                <li key={i} className="rounded-xl border border-border bg-background p-6">
                  <div className="flex items-center gap-3">
                    <span className="flex h-9 w-9 items-center justify-center rounded-lg bg-secondary text-primary"><I className="h-4.5 w-4.5" /></span>
                    <span className="text-sm font-medium text-muted-foreground">Étape {i + 1}</span>
                  </div>
                  <h3 className="mt-4 font-semibold">{t as string}</h3>
                  <p className="mt-2 text-sm text-muted-foreground">{d as string}</p>
                </li>
              );
            })}
          </ol>
        </div>
      </section>

      {/* Categories */}
      <section id="categories" className="mx-auto max-w-6xl px-5 py-20">
        <SectionTitle eyebrow="Catégories" title="Conçu pour l'hospitalité et les services" />
        <div className="mt-12 grid gap-6 sm:grid-cols-2 lg:grid-cols-4">
          {[
            [UtensilsCrossed, "Restaurants", "Réservations, menus, commandes en livraison, à emporter ou sur place.", photos.restaurant],
            [Building2, "Hôtels", "Types de chambres, tarifs, inventaire, arrivées et départs.", photos.hotel],
            [BedDouble, "Appartements meublés", "Logements, prix à la nuit ou à la semaine, cautions et règlement.", photos.apartment],
            [Scissors, "Salons de beauté", "Prestations, équipe, horaires et créneaux de rendez-vous.", photos.beauty],
          ].map(([Icon, t, d, img]) => {
            const I = Icon as typeof Search;
            return (
              <article key={t as string} className="overflow-hidden rounded-xl border border-border bg-card shadow-card">
                <img src={img as string} alt="" loading="lazy" className="aspect-[4/3] w-full object-cover" />
                <div className="p-5">
                  <I className="h-5 w-5 text-primary" />
                  <h3 className="mt-3 font-semibold">{t as string}</h3>
                  <p className="mt-1.5 text-sm text-muted-foreground">{d as string}</p>
                </div>
              </article>
            );
          })}
        </div>
      </section>

      {/* Features */}
      <section id="fonctionnalites" className="bg-navy py-20 text-navy-foreground">
        <div className="mx-auto max-w-6xl px-5">
          <SectionTitle eyebrow="Fonctionnalités" title="Tout ce qu'il faut pour être trouvé et réservé" inverted />
          <div className="mt-12 grid gap-px overflow-hidden rounded-xl border border-sidebar-border bg-sidebar-border sm:grid-cols-2 lg:grid-cols-4">
            {[
              [Sparkles, "Découverte par IA", "Recommandations basées sur vos données enregistrées."],
              [MessageCircle, "Conversations WhatsApp", "Le canal que vos clients utilisent déjà. (Intégration à venir)"],
              [CalendarRange, "Réservations", "Tables, chambres, logements et rendez-vous."],
              [ShoppingBag, "Commandes de repas", "Livraison, à emporter, sur place."],
              [CalendarCheck, "Disponibilités", "Calendrier et inventaire contrôlés par des règles."],
              [Bell, "Notifications", "Chaque nouvelle demande arrive en temps réel."],
              [BarChart3, "Statistiques", "Impressions, conversations, conversion, recherches."],
              [Globe2, "Prêt pour le multilingue", "Français d'abord, d'autres langues ensuite."],
            ].map(([Icon, t, d]) => {
              const I = Icon as typeof Search;
              return (
                <div key={t as string} className="bg-navy p-6">
                  <I className="h-5 w-5 text-sidebar-foreground" />
                  <h3 className="mt-4 font-semibold">{t as string}</h3>
                  <p className="mt-1.5 text-sm text-sidebar-foreground">{d as string}</p>
                </div>
              );
            })}
          </div>
        </div>
      </section>

      {/* Platform */}
      <section className="mx-auto max-w-6xl px-5 py-20">
        <SectionTitle eyebrow="La plateforme" title="Trois espaces, une seule source de vérité" />
        <div className="mt-12 grid gap-6 md:grid-cols-3">
          {[
            ["Assistant client", "Sur WhatsApp, il répond, recommande et prend les demandes — en s'appuyant uniquement sur les fiches approuvées."],
            ["Tableau de bord établissement", "Vous gérez profil, offres, prix, disponibilités et demandes. Ce que vous saisissez est ce que l'IA dit."],
            ["Administration centrale", "L'équipe NEXORA vérifie et approuve chaque établissement avant qu'il soit visible."],
          ].map(([t, d], i) => (
            <div key={t} className="rounded-xl border border-border bg-card p-6 shadow-card">
              <span className="text-sm font-semibold text-primary">0{i + 1}</span>
              <h3 className="mt-3 text-lg font-semibold">{t}</h3>
              <p className="mt-2 text-sm text-muted-foreground">{d}</p>
            </div>
          ))}
        </div>
      </section>

      {/* Pricing */}
      <section id="offres" className="border-y border-border bg-card py-20">
        <div className="mx-auto max-w-6xl px-5">
          <SectionTitle eyebrow="Modèle économique" title="Des abonnements simples" />
          <PlanGrid />
          <p className="mt-8 text-center text-sm text-muted-foreground">
            En option : commission sur les réservations et commandes, et mise en avant sponsorisée (clairement signalée). Modalités à définir.
          </p>
        </div>
      </section>

      {/* FAQ */}
      <section id="faq" className="mx-auto max-w-3xl px-5 py-20">
        <SectionTitle eyebrow="FAQ" title="Questions fréquentes" />
        <Accordion type="single" collapsible className="mt-10">
          {[
            ["L'IA peut-elle inventer un restaurant ou un prix ?", "Non. L'assistant ne répond qu'à partir des fiches inscrites, actives et approuvées. Sans résultat, il le dit — il ne cherche jamais sur le web."],
            ["Qui confirme la disponibilité ?", "Des règles côté serveur vérifient l'inventaire, les créneaux et les capacités que vous avez saisis. L'IA ne devine jamais."],
            ["WhatsApp est-il déjà connecté ?", "Pas encore. Ce prototype montre l'expérience ; la connexion à WhatsApp Business est une intégration à venir."],
            ["Les paiements sont-ils pris en charge ?", "Pas dans ce prototype. Aucun paiement n'est encaissé ni simulé."],
            ["Combien coûte NEXORA ?", "Les tarifs Starter, Business et Premium sont en cours de définition."],
          ].map(([q, a], i) => (
            <AccordionItem key={i} value={`q${i}`}>
              <AccordionTrigger className="text-left">{q}</AccordionTrigger>
              <AccordionContent className="text-muted-foreground">{a}</AccordionContent>
            </AccordionItem>
          ))}
        </Accordion>
      </section>

      {/* CTA */}
      <section id="inscription" className="mx-auto max-w-6xl px-5 pb-20">
        <div className="grid gap-6 rounded-2xl bg-primary p-10 text-primary-foreground md:grid-cols-[1fr_auto] md:items-center">
          <div>
            <h2 className="text-3xl font-semibold tracking-tight">Inscrivez votre établissement</h2>
            <p className="mt-2 max-w-xl opacity-90">Créez votre fiche en quelques minutes. Elle sera visible par l'assistant après validation par notre équipe.</p>
          </div>
          <Button asChild size="lg" variant="secondary"><Link to="/dashboard/onboarding">Commencer l'inscription <ArrowRight /></Link></Button>
        </div>
      </section>

      <footer id="contact" className="border-t border-border bg-navy text-navy-foreground">
        <div className="mx-auto grid max-w-6xl gap-8 px-5 py-12 md:grid-cols-3">
          <div><Logo inverted /><p className="mt-3 text-sm text-sidebar-foreground">Découverte, réservation et commande. Afrique d'abord, monde ensuite.</p></div>
          <div className="text-sm text-sidebar-foreground"><p className="font-medium text-navy-foreground">Contact</p><p className="mt-2">contact@nexora.example (adresse de démonstration)</p><p>Kinshasa, RD Congo</p></div>
          <div className="text-sm text-sidebar-foreground"><p className="font-medium text-navy-foreground">Prototype</p><p className="mt-2">Données fictives. Intégrations WhatsApp et paiement non connectées.</p></div>
        </div>
        <p className="border-t border-sidebar-border py-5 text-center text-xs text-sidebar-foreground">© 2026 NEXORA</p>
      </footer>
    </div>
  );
}

function SectionTitle({ eyebrow, title, inverted }: { eyebrow: string; title: string; inverted?: boolean }) {
  return (
    <div className="text-center">
      <p className={inverted ? "text-sm font-medium text-sidebar-foreground" : "text-sm font-medium text-primary"}>{eyebrow}</p>
      <h2 className="mt-2 text-3xl font-semibold tracking-tight">{title}</h2>
    </div>
  );
}

function ChatMock() {
  return (
    <div className="absolute -bottom-6 left-4 right-4 rounded-xl border border-border bg-card p-4 shadow-card sm:left-auto sm:w-80">
      <div className="mb-3 flex items-center justify-between"><span className="text-xs font-medium text-muted-foreground">Aperçu de conversation</span><DemoBadge /></div>
      <p className="ml-auto w-fit max-w-[85%] rounded-lg bg-secondary px-3 py-2 text-sm">Table pour 4 ce soir à Gombe ?</p>
      <p className="mt-2 max-w-[90%] rounded-lg bg-muted px-3 py-2 text-sm">Le Jardin du Fleuve (démo) a une table de 4 à 19h30. Je transmets la demande ?</p>
    </div>
  );
}

export function PlanGrid() {
  const plans = [
    ["Starter", "Pour démarrer et être visible.", ["Fiche établissement", "Découverte par l'assistant", "Demandes de réservation", "Statistiques de base"]],
    ["Business", "Pour gérer l'activité au quotidien.", ["Tout Starter", "Commandes et calendrier", "Équipe jusqu'à 5 membres", "Statistiques avancées"]],
    ["Premium", "Pour les groupes et établissements multiples.", ["Tout Business", "Multi-établissements", "Mise en avant prioritaire", "Accompagnement dédié"]],
  ] as const;
  return (
    <div className="mt-12 grid gap-6 md:grid-cols-3">
      {plans.map(([n, d, f], i) => (
        <div key={n} className={i === 1 ? "rounded-xl border-2 border-primary bg-background p-6 shadow-card" : "rounded-xl border border-border bg-background p-6"}>
          <h3 className="text-lg font-semibold">{n}</h3>
          <p className="mt-1 text-sm text-muted-foreground">{d}</p>
          <p className="mt-6 text-2xl font-semibold">À définir</p>
          <ul className="mt-6 space-y-2.5 text-sm">
            {f.map((x) => <li key={x} className="flex gap-2"><Check className="mt-0.5 h-4 w-4 shrink-0 text-primary" />{x}</li>)}
          </ul>
        </div>
      ))}
    </div>
  );
}
