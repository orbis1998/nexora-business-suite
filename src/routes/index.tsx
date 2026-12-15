import { createFileRoute, Link } from "@tanstack/react-router";
import { ArrowRight, Check, MessageCircle } from "lucide-react";
import { useEffect, useState, type ReactNode } from "react";
import { AccountCta, SiteFooter, SiteHeader } from "@/components/nexora/site";
import { Reveal } from "@/components/nexora/reveal";
import { Button } from "@/components/ui/button";
import { Accordion, AccordionContent, AccordionItem, AccordionTrigger } from "@/components/ui/accordion";
import { photos } from "@/lib/nexora/marketing";
import { nexoraWhatsappUrl, type WhatsappIntent } from "@/lib/nexora/whatsapp";

const title = "NEXORA — Découvrez, réservez et commandez auprès des meilleurs établissements";
const description = "Découvrez des restaurants, hôtels, logements meublés et salons sur NEXORA. Explorez les établissements, échangez avec notre assistant WhatsApp et gérez vos demandes depuis une plateforme connectée.";

export const Route = createFileRoute("/")({
  head: () => ({
    meta: [
      { title },
      { name: "description", content: description },
      { property: "og:title", content: title },
      { property: "og:description", content: description },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
      { name: "twitter:title", content: title },
      { name: "twitter:description", content: description },
    ],
  }),
  component: Home,
});

const conversationSteps = [
  {
    title: "Décrire son besoin",
    src: "/wa/nexora-conversation-1.webp",
    alt: "Téléphone présentant les premiers messages entre un client et NEXORA à propos d’un restaurant à Gombe.",
  },
  {
    title: "Consulter les informations",
    src: "/wa/nexora-conversation-2.webp",
    alt: "Téléphone présentant une conversation sur la consultation des tarifs, de la fiche et des horaires publiés.",
  },
  {
    title: "Envoyer une demande",
    src: "/wa/nexora-conversation-3.webp",
    alt: "Téléphone présentant une demande de réservation transmise à l’établissement et en attente de confirmation.",
  },
] as const;

const reassurances = [
  "Des établissements référencés et approuvés.",
  "Des informations publiées par les professionnels.",
  "Un assistant qui s'appuie sur les données disponibles.",
  "Des demandes suivies depuis un espace de gestion.",
];

const advantages = [
  ["Découvrez plus facilement", "Explorez des établissements à partir de leurs catégories, de leur localisation et des informations publiées sur leurs fiches."],
  ["Échangez naturellement", "Posez vos questions à l'assistant NEXORA directement sur WhatsApp. Pas besoin de chercher le bon interlocuteur ou de multiplier les démarches."],
  ["Des informations fiables", "L'assistant utilise les informations renseignées dans les fiches approuvées. Il ne doit pas inventer un prix, une prestation, un menu ou une disponibilité."],
  ["Des demandes suivies", "Les demandes sont transmises à l'établissement concerné et consultables depuis son espace de gestion."],
];

const steps = [
  ["01", "Découvrez", "Recherchez un restaurant, un hôtel, un logement meublé ou un salon parmi les établissements approuvés."],
  ["02", "Engagez la conversation", "Ouvrez WhatsApp et échangez avec l'assistant central NEXORA. Expliquez votre besoin avec vos propres mots."],
  ["03", "Obtenez les bonnes informations", "L'assistant identifie l'établissement concerné et consulte les informations disponibles : services, tarifs, menus, chambres, horaires et autres détails publiés."],
  ["04", "Envoyez votre demande", "Demandez une réservation, un rendez-vous ou une commande. Les informations et les disponibilités sont contrôlées par le système avant l'enregistrement de la demande."],
  ["05", "Suivez le traitement", "L'établissement reçoit la demande dans son tableau de bord, la vérifie et la traite. Vous êtes informé de son évolution selon les notifications disponibles."],
];

const solutions = [
  {
    id: "restaurants",
    image: photos.restaurant,
    alt: "Salle de restaurant, illustration de la solution restaurants.",
    kicker: "Restaurants",
    title: "Faites découvrir votre cuisine. Facilitez les commandes.",
    text: "Présentez votre restaurant, publiez votre menu, vos plats, vos tarifs et vos horaires. L'assistant NEXORA répond aux questions des clients et recueille les demandes de réservation et de commande.",
    points: ["Fiche restaurant.", "Menus et catégories.", "Plats, prix et descriptions.", "Informations et horaires.", "Demandes de réservation.", "Gestion des commandes."],
    cta: "Découvrir la solution restaurants",
  },
  {
    id: "hotels",
    image: photos.hotel,
    alt: "Hall d'hôtel, illustration de la solution hôtels.",
    kicker: "Hôtels",
    title: "Présentez votre établissement. Simplifiez les demandes de séjour.",
    text: "Mettez en valeur vos chambres, vos équipements, vos tarifs et vos conditions. NEXORA facilite les échanges avec les voyageurs et centralise les demandes de réservation.",
    points: ["Profil hôtelier.", "Types de chambres.", "Tarifs et informations.", "Équipements.", "Disponibilités renseignées.", "Demandes de séjour."],
    cta: "Découvrir la solution hôtels",
  },
  {
    id: "logements",
    image: photos.apartment,
    alt: "Intérieur d'un logement meublé, illustration de la solution logements.",
    kicker: "Logements meublés",
    title: "Vos logements méritent d'être mieux découverts.",
    text: "Présentez vos appartements et logements meublés avec leurs photos, leurs équipements, leurs tarifs et leurs conditions de location.",
    points: ["Fiches des logements.", "Photos et descriptions.", "Tarifs à la nuit ou à la semaine.", "Informations pratiques.", "Disponibilités renseignées.", "Demandes de location."],
    cta: "Découvrir la solution logements",
  },
  {
    id: "salons",
    image: photos.beauty,
    alt: "Salon de beauté, illustration de la solution salons et bien-être.",
    kicker: "Salons et bien-être",
    title: "Transformez les recherches en rendez-vous.",
    text: "Mettez en avant vos prestations, vos professionnels, vos tarifs et vos horaires. L'assistant NEXORA accompagne les clients dans leurs demandes de rendez-vous.",
    points: ["Catalogue de prestations.", "Descriptions et tarifs.", "Durées des services.", "Informations sur les professionnels.", "Disponibilités.", "Demandes de rendez-vous."],
    cta: "Découvrir la solution salons",
  },
] as const;

const clientSteps = [
  ["01", "Trouvez ce que vous recherchez", "Explorez les établissements par catégorie et par localisation."],
  ["02", "Posez vos questions simplement", "Échangez avec l'assistant NEXORA directement sur WhatsApp, sans multiplier les appels et les messages."],
  ["03", "Faites votre demande", "Demandez une table, une chambre, un logement, un rendez-vous ou un produit disponible dans le catalogue d'un établissement."],
  ["04", "Gardez le fil de vos échanges", "Retrouvez le suivi de votre demande dans la conversation et les notifications associées."],
];

const businessFeatures = [
  ["01", "Votre présence en ligne", "Une fiche à l'image de votre établissement.", "Présentez votre activité avec un profil professionnel : description, photos, localisation, horaires, coordonnées, services et informations utiles."],
  ["02", "Vos offres et prestations", "Gardez vos informations à jour.", "Gérez vos menus, plats, chambres, logements, prestations et tarifs. L'assistant utilise les données publiées et approuvées pour répondre aux clients."],
  ["03", "Vos réservations et commandes", "Toutes vos demandes au même endroit.", "Consultez les demandes reçues, leurs détails et leurs statuts. Confirmez, refusez ou traitez les demandes selon les règles de votre activité."],
  ["04", "Vos conversations", "Gardez une vision claire des échanges.", "Retrouvez les conversations concernant votre établissement, les demandes des clients et les informations nécessaires à leur traitement."],
  ["05", "Votre équipe", "Travaillez avec les bonnes personnes.", "Organisez l'accès de vos collaborateurs et attribuez les rôles et autorisations disponibles dans votre espace."],
  ["06", "Vos performances", "Pilotez votre activité avec vos données.", "Consultez vos demandes, réservations, commandes et indicateurs d'activité pour mieux comprendre les interactions avec vos clients."],
  ["07", "Plusieurs établissements", "Centralisez vos différentes adresses.", "Avec l'offre adaptée, gérez plusieurs établissements à partir d'un même compte et retrouvez une vision organisée de votre activité."],
];

const trust = [
  ["Des établissements contrôlés", "Seules les fiches actives et approuvées sont proposées dans le registre public et utilisées par l'assistant."],
  ["Des informations maîtrisées", "Les prix, les menus, les chambres et les prestations proviennent des données de chaque établissement."],
  ["Des disponibilités vérifiées", "Une demande de réservation ou de commande doit passer par les contrôles prévus par le système avant son enregistrement."],
  ["L'établissement garde le contrôle", "Les demandes sont transmises à l'établissement, qui peut les traiter depuis son tableau de bord. Une demande n'est pas présentée comme confirmée avant validation."],
];

const plans = [
  {
    id: "offre-starter",
    name: "Starter",
    hook: "Votre présence sur NEXORA.",
    text: "Présentez votre établissement et rendez-le visible après validation de sa fiche.",
    points: ["Une fiche établissement", "Présentation de votre activité", "Informations et coordonnées", "Visibilité après approbation", "Présence dans les recherches"],
    price: "Tarif communiqué avant activation",
    cta: "Créer mon compte",
    featured: false,
  },
  {
    id: "offre-business",
    name: "Business",
    hook: "L'espace de gestion pour votre quotidien.",
    text: "Organisez vos offres, suivez les demandes et travaillez avec votre équipe depuis un seul espace.",
    points: ["Tous les avantages Starter", "Menus, chambres et prestations", "Réservations et demandes", "Commandes selon votre activité", "Conversations avec vos clients", "Espace professionnel", "Équipe et permissions"],
    price: "Tarif communiqué avant activation",
    cta: "Découvrir Business",
    featured: true,
  },
  {
    id: "offre-premium",
    name: "Premium",
    hook: "Plusieurs établissements. Une seule organisation.",
    text: "Pilotez plusieurs établissements depuis un seul compte professionnel.",
    points: ["Tous les avantages Business", "Plusieurs fiches établissement", "Gestion centralisée", "Accès organisé par établissement", "Vue d'ensemble de l'activité"],
    price: "Sur demande.",
    cta: "Contacter NEXORA",
    featured: false,
  },
] as const;

const faq = [
  ["Qu'est-ce que NEXORA ?", "NEXORA est une plateforme de découverte, de réservation et de gestion destinée aux clients et aux établissements. Elle connecte un registre d'établissements à un assistant conversationnel central sur WhatsApp et à des espaces de gestion professionnels."],
  ["Comment un client utilise-t-il NEXORA ?", "Le client explore les établissements sur la plateforme, choisit celui qui l'intéresse puis échange avec l'assistant NEXORA sur WhatsApp pour obtenir des informations, faire une demande de réservation ou passer une commande."],
  ["Le client doit-il installer une application ?", "Non. Le client peut découvrir les établissements depuis le site NEXORA et poursuivre sa conversation sur WhatsApp. Il n'a pas besoin d'installer une application NEXORA pour utiliser ce parcours."],
  ["Quel numéro WhatsApp est utilisé ?", "NEXORA utilise un seul numéro WhatsApp central pour son assistant. Les conversations avec l'IA passent par ce numéro."],
  ["Chaque établissement doit-il connecter son propre WhatsApp ?", "Non. Les établissements peuvent renseigner leur numéro WhatsApp comme coordonnée de contact. Ce numéro n'est pas connecté individuellement à l'assistant NEXORA."],
  ["L'assistant peut-il inventer un prix ou une disponibilité ?", "Non. L'assistant doit s'appuyer sur les informations enregistrées et approuvées. Lorsqu'une information n'est pas disponible, il doit le signaler plutôt que d'inventer une réponse."],
  ["Une réservation est-elle automatiquement confirmée ?", "Non. L'assistant collecte les informations nécessaires et le système contrôle les règles de disponibilité. La demande est ensuite transmise à l'établissement pour traitement. La confirmation définitive dépend de sa validation et des règles applicables."],
  ["Peut-on commander depuis WhatsApp ?", "Oui, pour les restaurants et les établissements dont les catalogues et les fonctionnalités de commande sont activés. La demande est transmise à l'établissement pour traitement."],
  ["NEXORA prend-il directement les paiements ?", "Les modalités de paiement dépendent des moyens effectivement activés. Une commande ne doit jamais être présentée comme payée sans confirmation réelle du système de paiement concerné. À défaut, l'établissement communique les modalités de règlement applicables."],
  ["Quels établissements peuvent rejoindre NEXORA ?", "NEXORA accueille notamment les restaurants, hôtels, logements meublés et salons de beauté et de bien-être."],
  ["Comment inscrire mon établissement ?", "Créez votre compte, renseignez les informations de votre établissement et soumettez votre fiche à validation. Elle sera visible dans le registre après approbation."],
  ["Puis-je gérer plusieurs établissements ?", "Oui, l'offre Premium est prévue pour les professionnels qui souhaitent gérer plusieurs établissements depuis un seul compte, selon les conditions de l'abonnement."],
  ["NEXORA est-il réservé à Kinshasa ?", "NEXORA commence son déploiement à Kinshasa avec l'ambition de connecter progressivement d'autres villes et marchés."],
] as const;

function Home() {
  return (
    <div className="min-h-screen bg-background text-foreground">
      <SiteHeader />
      <main>
        <Hero />
        <section className="border-b border-border" aria-label="Réassurances">
          <ul className="mx-auto flex max-w-6xl flex-col gap-2 px-5 py-5 text-sm text-muted-foreground sm:flex-row sm:flex-wrap sm:gap-x-6">
            {reassurances.map((item) => (
              <li key={item}>{item}</li>
            ))}
          </ul>
        </section>

        <Reveal className="scroll-mt-24">
          <div className="mx-auto max-w-6xl px-5 py-14 md:py-20">
            <Eyebrow>Une nouvelle façon de connecter clients et professionnels</Eyebrow>
            <h2 className="mt-3 max-w-2xl font-display text-3xl md:text-4xl">De la découverte à la demande, sans parcours compliqué.</h2>
            <p className="mt-4 max-w-xl text-sm leading-relaxed text-muted-foreground">NEXORA relie la découverte, la conversation WhatsApp et la demande.</p>
            <ol className="mt-8 divide-y divide-border border-y border-border">
              {advantages.map(([titleText, text]) => (
                <li key={titleText} className="grid gap-1 py-4 sm:grid-cols-[14rem_1fr] sm:items-baseline sm:gap-8">
                  <h3 className="font-display text-xl">{titleText}</h3>
                  <p className="text-sm leading-relaxed text-muted-foreground">{text}</p>
                </li>
              ))}
            </ol>
          </div>
        </Reveal>

        <Reveal id="fonctionnement" className="scroll-mt-24 bg-whatsapp-soft/25">
          <div className="mx-auto max-w-6xl px-5 py-14 md:py-20">
            <Eyebrow>Comment ça marche ?</Eyebrow>
            <h2 className="mt-3 max-w-2xl font-display text-3xl md:text-4xl">Une expérience simple. Un parcours maîtrisé.</h2>
            <ol className="mt-8">
              {steps.map(([index, titleText, text]) => (
                <li key={index} className="grid gap-1 border-t border-border py-4 sm:grid-cols-[3rem_12rem_1fr] sm:items-baseline sm:gap-4">
                  <p className="font-display text-lg text-primary">{index}</p>
                  <h3 className="font-display text-xl">{titleText}</h3>
                  <p className="text-sm leading-relaxed text-muted-foreground">{text}</p>
                </li>
              ))}
            </ol>
            <WaCta intent="demo" className="mt-8" fallback={{ label: "Voir la démonstration", to: "/", hash: "demonstration" }}>Découvrir l'expérience sur WhatsApp</WaCta>
          </div>
        </Reveal>

        <Reveal id="demonstration" className="scroll-mt-24 bg-whatsapp-soft/35">
          <div id="decouvrir" className="mx-auto grid max-w-7xl scroll-mt-24 gap-8 px-5 py-16 md:py-20 lg:grid-cols-[minmax(15rem,0.72fr)_minmax(0,1.28fr)] lg:items-center lg:gap-10">
            <div className="max-w-xl">
              <Eyebrow>Découvrez l'expérience NEXORA</Eyebrow>
              <h2 className="mt-3 font-display text-3xl md:text-4xl">Un échange clair, du premier message à la demande.</h2>
              <p className="mt-4 text-sm leading-relaxed text-muted-foreground">Parcourez le fil de conversation : l'assistant consulte les informations approuvées, puis transmet votre demande à l'établissement.</p>
              <div className="mt-7 flex flex-col gap-3 sm:flex-row sm:flex-wrap">
                <WaCta intent="demo" className="w-full sm:w-auto" fallback={{ label: "Explorer les établissements", to: "/", hash: "decouvrir" }}>Essayer sur WhatsApp</WaCta>
                <Button asChild variant="outline" className="w-full sm:w-auto"><Link to="/" hash="fonctionnement">Comprendre le fonctionnement</Link></Button>
              </div>
            </div>
            <PhoneFlow />
          </div>
        </Reveal>

        <Reveal id="solutions" className="scroll-mt-24">
          <div className="mx-auto max-w-6xl px-5 py-14 md:py-20">
            <Eyebrow>Une plateforme, plusieurs métiers</Eyebrow>
            <h2 className="mt-3 max-w-2xl font-display text-3xl md:text-4xl">Pensé pour les établissements qui accueillent, servent et accompagnent leurs clients.</h2>
            <div className="mt-8 grid gap-8 sm:grid-cols-2">
              {solutions.map((solution) => (
                <article id={solution.id} key={solution.id} className="scroll-mt-24">
                  <img src={solution.image} alt={solution.alt} className="h-36 w-full rounded-lg object-cover sm:h-40" />
                  <p className="mt-3 text-xs uppercase tracking-[0.16em] text-muted-foreground">{solution.kicker}</p>
                  <h3 className="mt-1 font-display text-2xl">{solution.title}</h3>
                  <p className="mt-2 text-sm leading-relaxed text-muted-foreground">{solution.text}</p>
                  <Link to="/" hash="etablissements" className="mt-3 inline-block text-sm text-primary underline-offset-4 hover:underline">{solution.cta}</Link>
                </article>
              ))}
            </div>
          </div>
        </Reveal>

        <Reveal id="clients" className="scroll-mt-24 bg-whatsapp-soft/25">
          <div className="mx-auto max-w-6xl px-5 py-14 md:py-20">
            <Eyebrow>L'expérience client</Eyebrow>
            <h2 className="mt-3 max-w-2xl font-display text-3xl md:text-4xl">Moins de recherches. Plus de bonnes découvertes.</h2>
            <ol className="mt-8 divide-y divide-border border-y border-border">
              {clientSteps.map(([index, titleText, text]) => (
                <li key={index} className="grid gap-1 py-4 sm:grid-cols-[3rem_1fr] sm:gap-4">
                  <p className="font-display text-lg text-primary">{index}</p>
                  <div>
                    <h3 className="font-display text-xl">{titleText}</h3>
                    <p className="mt-1 text-sm leading-relaxed text-muted-foreground">{text}</p>
                  </div>
                </li>
              ))}
            </ol>
            <WaCta intent="client" className="mt-8" fallback={{ label: "Explorer les établissements", to: "/", hash: "decouvrir" }}>Parler à NEXORA sur WhatsApp</WaCta>
          </div>
        </Reveal>

        <Reveal id="etablissements" className="scroll-mt-24 bg-whatsapp-soft/30">
          <div className="mx-auto max-w-6xl px-5 py-14 md:py-20">
            <Eyebrow>NEXORA Business</Eyebrow>
            <h2 className="mt-3 max-w-2xl font-display text-3xl md:text-4xl">Votre établissement mérite plus qu'une simple présence en ligne.</h2>
            <p className="mt-4 max-w-xl text-sm leading-relaxed text-muted-foreground">Vous gérez l'activité. NEXORA facilite la découverte et les demandes.</p>
            <ol className="mt-8 grid gap-x-10 sm:grid-cols-2">
              {businessFeatures.map(([index, , titleText, text]) => (
                <li key={index} className="border-t border-border py-4">
                  <h3 className="font-display text-xl">{titleText}</h3>
                  <p className="mt-1 text-sm leading-relaxed text-muted-foreground">{text}</p>
                </li>
              ))}
            </ol>
            <div className="mt-8 flex flex-col gap-3 sm:flex-row sm:flex-wrap">
              <AccountCta className="w-full sm:w-auto">Créer mon espace professionnel</AccountCta>
              <Button asChild variant="outline" className="w-full sm:w-auto"><Link to="/" hash="abonnement">Découvrir les abonnements</Link></Button>
            </div>
          </div>
        </Reveal>

        <Reveal id="whatsapp" className="scroll-mt-24">
          <div className="mx-auto max-w-6xl px-5 py-14 md:py-20">
            <Eyebrow>Un seul point de contact</Eyebrow>
            <h2 className="mt-3 max-w-2xl font-display text-3xl md:text-4xl">Un assistant central. Une expérience connectée.</h2>
            <p className="mt-4 max-w-xl text-sm leading-relaxed text-muted-foreground">Un numéro WhatsApp central suffit. NEXORA reconnaît l'établissement et lit sa fiche. Le numéro de l'établissement reste une coordonnée, il n'est pas relié à l'assistant.</p>
            <WaCta intent="client" className="mt-6 w-full sm:w-auto" fallback={{ label: "Explorer les établissements", to: "/", hash: "decouvrir" }}>Ouvrir WhatsApp</WaCta>
          </div>
        </Reveal>

        <Reveal className="scroll-mt-24">
          <div className="mx-auto max-w-6xl px-5 py-14 md:py-20">
            <Eyebrow>Une IA qui s'appuie sur des informations concrètes</Eyebrow>
            <h2 className="mt-3 max-w-2xl font-display text-3xl md:text-4xl">L'intelligence doit faciliter les décisions, pas inventer les réponses.</h2>
            <div className="mt-8 divide-y divide-border border-y border-border">
              {trust.map(([titleText, text]) => (
                <article key={titleText} className="grid gap-1 py-4 sm:grid-cols-[16rem_1fr] sm:gap-8">
                  <h3 className="font-display text-xl">{titleText}</h3>
                  <p className="text-sm leading-relaxed text-muted-foreground">{text}</p>
                </article>
              ))}
            </div>
          </div>
        </Reveal>

        <Reveal id="abonnement" className="scroll-mt-24 bg-whatsapp-soft/30">
          <div className="mx-auto max-w-7xl px-5 py-14 md:py-16">
            <div className="max-w-3xl">
              <Eyebrow>Abonnements professionnels</Eyebrow>
              <h2 className="mt-3 max-w-2xl font-display text-3xl text-balance md:text-4xl">Une formule claire pour chaque étape de votre activité.</h2>
              <p className="mt-4 max-w-2xl text-sm leading-relaxed text-muted-foreground">Choisissez les outils dont votre établissement a besoin. Les tarifs sont communiqués avant activation ; créer un compte ne déclenche aucun paiement.</p>
            </div>
            <div className="mt-7 grid gap-4 md:grid-cols-3 lg:gap-5">
              {plans.map((plan) => <PlanCard key={plan.id} plan={plan} />)}
            </div>
            <p className="mt-7 text-sm text-muted-foreground">
              Vous hésitez sur la formule ?{" "}
              <WaCta intent="pro" variant="link" className="h-auto px-0 font-semibold text-primary" fallback={{ label: "Créer mon compte", to: "/inscription" }}>Parler à NEXORA</WaCta>
            </p>
          </div>
        </Reveal>

        <Reveal id="faq" className="scroll-mt-24 bg-whatsapp-soft/35">
          <div className="mx-auto grid max-w-7xl gap-8 px-5 py-16 md:py-20 lg:grid-cols-[minmax(14rem,0.72fr)_minmax(0,1.28fr)] lg:gap-14">
            <div className="max-w-md">
              <Eyebrow>Questions fréquentes</Eyebrow>
              <h2 className="mt-3 font-display text-3xl md:text-4xl">Les réponses, sans détour.</h2>
              <p className="mt-4 text-sm leading-relaxed text-muted-foreground">Tout ce qu'il faut savoir pour découvrir NEXORA, parler avec l'assistant ou référencer un établissement.</p>
              <WaCta intent="client" className="mt-6 w-full sm:w-auto" fallback={{ label: "Explorer les établissements", to: "/", hash: "decouvrir" }}>Poser une question sur WhatsApp</WaCta>
            </div>
            <Accordion type="single" collapsible className="space-y-2.5">
              {faq.map(([question, answer], index) => (
                <AccordionItem key={question} value={`faq-${index}`} className="overflow-hidden rounded-[1.15rem] border-0 bg-card px-4 shadow-[0_14px_36px_-32px_oklch(0.215_0.019_235.1_/_0.38)] sm:px-5">
                  <AccordionTrigger className="py-4 text-left text-sm font-semibold leading-snug hover:no-underline sm:py-5 sm:text-base">{question}</AccordionTrigger>
                  <AccordionContent className="max-w-prose pb-5 text-sm leading-relaxed text-muted-foreground">{answer}</AccordionContent>
                </AccordionItem>
              ))}
            </Accordion>
          </div>
        </Reveal>

        <Reveal className="bg-whatsapp-soft/50">
          <div className="mx-auto grid max-w-7xl gap-8 px-5 py-16 md:py-20 lg:grid-cols-[minmax(0,1fr)_minmax(18rem,0.72fr)] lg:items-center lg:gap-14">
            <div className="max-w-2xl">
              <Eyebrow>L'expérience NEXORA commence ici</Eyebrow>
              <h2 className="mt-3 font-display text-3xl md:text-4xl">Votre prochaine découverte commence par une conversation.</h2>
              <p className="mt-4 max-w-xl text-sm leading-relaxed text-muted-foreground">Explorez les établissements, posez vos questions et envoyez votre demande. Les professionnels en suivent le traitement depuis leur espace.</p>
            </div>
            <div className="rounded-[1.5rem] border border-border/60 bg-card p-5 shadow-[0_24px_60px_-46px_oklch(0.215_0.019_235.1_/_0.34)] sm:p-6">
              <p className="font-display text-lg">Choisissez la suite</p>
              <div className="mt-4 grid gap-2.5">
                <WaCta intent="client" className="min-h-12 w-full justify-between rounded-xl px-4" fallback={{ label: "Explorer les établissements", to: "/", hash: "decouvrir" }}>
                  <span>Parler à NEXORA</span><PlanArrow />
                </WaCta>
                <Button asChild variant="outline" className="min-h-12 w-full justify-between rounded-xl px-4"><Link to="/" hash="decouvrir"><span>Découvrir les établissements</span><PlanArrow /></Link></Button>
              </div>
              <p className="mt-4 text-sm text-muted-foreground">Vous représentez un établissement ?{" "}
                <AccountCta variant="link" className="h-auto px-0 font-semibold text-foreground">Référencer mon activité</AccountCta>
              </p>
            </div>
          </div>
        </Reveal>
      </main>
      <SiteFooter />
    </div>
  );
}

type Plan = (typeof plans)[number];

function PlanCard({ plan }: { plan: Plan }) {
  const premium = plan.name === "Premium";
  const cardTone = plan.featured
    ? "border-navy bg-navy text-navy-foreground shadow-[0_24px_60px_-42px_oklch(0.215_0.019_235.1_/_0.62)]"
    : premium
      ? "border-whatsapp/20 bg-whatsapp-soft text-foreground"
      : "border-border/70 bg-card text-card-foreground shadow-[0_20px_56px_-44px_oklch(0.215_0.019_235.1_/_0.3)]";
  return (
    <article id={plan.id} className={`scroll-mt-24 flex h-full flex-col rounded-[1.4rem] border p-5 transition duration-300 hover:-translate-y-0.5 md:p-6 ${cardTone}`}>
      <header>
        <p className={`text-xs font-semibold uppercase tracking-[0.16em] ${plan.featured ? "text-navy-foreground/65" : "text-muted-foreground"}`}>{plan.name}</p>
        <h3 className="mt-2 font-display text-lg text-balance md:text-xl">{plan.hook}</h3>
        <p className={`mt-3 text-[0.82rem] leading-relaxed ${plan.featured ? "text-navy-foreground/75" : "text-muted-foreground"}`}>{plan.text}</p>
      </header>
      <PlanFeatures points={plan.points} className="mt-5 grid gap-y-2.5" featured={plan.featured} />
      <div className={`mt-auto flex flex-col gap-3 border-t pt-4 ${plan.featured ? "mt-5 border-navy-foreground/15" : "mt-5 border-border/70"}`}>
        <p className={`text-[0.72rem] font-medium leading-snug ${plan.featured ? "text-navy-foreground/75" : "text-muted-foreground"}`}>{plan.price}</p>
        {premium ? (
          <WaCta intent="pro" variant="outline" className="h-11 w-full justify-between gap-3 rounded-xl border-foreground/15 bg-card px-3.5 font-semibold" fallback={{ label: "Créer mon compte", to: "/inscription" }}>
            <span>{plan.cta}</span><PlanArrow />
          </WaCta>
        ) : (
          <AccountCta
            variant={plan.featured ? "default" : "outline"}
            className={plan.featured
              ? "h-11 w-full justify-between gap-3 rounded-xl bg-card px-3.5 font-semibold text-foreground hover:bg-background/90"
              : "h-11 w-full justify-between gap-3 rounded-xl px-3.5 font-semibold"}
          >
            <span>{plan.cta}</span><PlanArrow />
          </AccountCta>
        )}
      </div>
    </article>
  );
}

function PlanArrow() {
  return (
    <span className="grid h-7 w-7 shrink-0 place-items-center rounded-full bg-muted" aria-hidden="true">
      <ArrowRight size={14} />
    </span>
  );
}

function PlanFeatures({ points, className, featured = false }: { points: readonly string[]; className?: string; featured?: boolean }) {
  return (
    <ul className={className}>
      {points.map((point) => (
        <li key={point} className={`flex items-start gap-2 text-[0.8rem] leading-[1.45] ${featured ? "text-navy-foreground/85" : "text-foreground/85"}`}>
          <Check size={14} strokeWidth={1.8} className={`mt-0.5 shrink-0 ${featured ? "text-navy-foreground/65" : "text-muted-foreground"}`} aria-hidden="true" />
          <span>{point}</span>
        </li>
      ))}
    </ul>
  );
}

function Hero() {
  return (
    <section className="relative overflow-hidden bg-whatsapp-soft/35 text-foreground">
      <div className="relative mx-auto grid max-w-7xl items-center gap-8 px-5 py-12 sm:py-16 lg:min-h-[min(760px,calc(100dvh-5rem))] lg:grid-cols-[0.95fr_1.05fr] lg:gap-12 lg:py-20">
        <div className="relative z-10 max-w-2xl py-2">
          <h1 className="max-w-[12ch] font-display text-[clamp(3.2rem,6vw,5.25rem)] font-semibold leading-[0.94] tracking-[-0.055em] text-foreground">
            Les bonnes adresses, à portée de conversation.
          </h1>
          <p className="mt-5 max-w-md text-lg leading-relaxed text-muted-foreground">Restaurants, hôtels, logements et salons. La demande part sur WhatsApp.</p>
          <div className="mt-7 flex flex-col items-start gap-3.5 sm:flex-row sm:items-center">
            <WaCta
              intent="client"
              className="nx-press min-h-12 w-full rounded-xl bg-whatsapp px-5 text-whatsapp-foreground shadow-[0_12px_28px_-18px_var(--whatsapp)] hover:bg-whatsapp/90 sm:w-auto"
            >
              <MessageCircle className="h-4 w-4" strokeWidth={1.8} />
              Discuter avec NEXORA sur WhatsApp
            </WaCta>
            <Link to="/" hash="decouvrir" className="inline-flex min-h-11 items-center gap-2 text-sm font-semibold text-foreground transition-colors hover:text-muted-foreground">
              Explorer les établissements
              <ArrowRight className="h-4 w-4" strokeWidth={1.8} />
            </Link>
          </div>
        </div>
        <HeroDemo />
      </div>
    </section>
  );
}

function HeroDemo() {
  return (
    <PhoneConversationPreview className="mx-auto w-full max-w-[33rem]" />
  );
}

function PhoneFlow() {
  return (
    <ul className="grid gap-4 sm:grid-cols-3 sm:gap-3 lg:gap-4">
      {conversationSteps.map((step) => (
        <li key={step.title} className="min-w-0">
          <figure className="overflow-hidden rounded-[1.5rem] border border-foreground/5 bg-whatsapp-soft/35 shadow-[0_18px_42px_-34px_oklch(0.215_0.019_235.1_/_0.42)]">
            <img
              src={step.src}
              alt={step.alt}
              loading="lazy"
              className="aspect-[2/3] w-full object-cover"
            />
            <figcaption className="border-t border-foreground/5 bg-card px-4 py-3 text-sm font-semibold text-foreground">
              {step.title}
            </figcaption>
          </figure>
        </li>
      ))}
    </ul>
  );
}

function PhoneConversationPreview({ className = "" }: { className?: string }) {
  const [activeStep, setActiveStep] = useState(0);

  useEffect(() => {
    const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");
    if (reducedMotion.matches) return;
    const timer = window.setInterval(() => {
      setActiveStep((current) => (current + 1) % conversationSteps.length);
    }, 5600);
    return () => window.clearInterval(timer);
  }, []);

  const currentStep = conversationSteps[activeStep] ?? conversationSteps[0];

  return (
    <figure className={`w-full ${className}`} aria-label="Aperçu animé de la conversation WhatsApp NEXORA">
      <div className="overflow-hidden rounded-[1.75rem]">
        <div className="relative aspect-[2/3] w-full">
          {conversationSteps.map((step, index) => (
            <img
              key={step.src}
              src={step.src}
              alt={index === activeStep ? step.alt : ""}
              aria-hidden={index !== activeStep}
              fetchPriority={index === 0 ? "high" : "auto"}
              className={`absolute inset-0 h-full w-full object-cover transition-opacity duration-700 motion-reduce:transition-none ${index === activeStep ? "opacity-100" : "opacity-0"}`}
            />
          ))}
        </div>
      </div>
      <figcaption className="mt-3 flex items-center justify-between gap-4">
        <span className="text-sm font-semibold">{currentStep.title}</span>
        <div className="flex items-center gap-1.5" role="group" aria-label="Étapes de la conversation">
          {conversationSteps.map((step, index) => (
            <button
              key={step.title}
              type="button"
              aria-label={step.title}
              aria-pressed={index === activeStep}
              className="grid h-8 w-8 place-items-center rounded-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              onClick={() => setActiveStep(index)}
            >
              <span className={`h-1.5 rounded-full transition-[width,background-color] duration-300 motion-reduce:transition-none ${index === activeStep ? "w-5 bg-foreground" : "w-1.5 bg-foreground/30"}`} />
            </button>
          ))}
        </div>
      </figcaption>
      <span className="sr-only" aria-live="polite" aria-atomic="true">
        Conversation en démonstration : étape {activeStep + 1} sur {conversationSteps.length}, {currentStep.title}.
      </span>
    </figure>
  );
}

function Eyebrow({ children }: { children: ReactNode }) {
  return <p className="text-xs uppercase tracking-[0.18em] text-muted-foreground">{children}</p>;
}

function WaCta({
  intent,
  children,
  fallback,
  variant = "default",
  className,
}: {
  intent: WhatsappIntent;
  children: ReactNode;
  fallback?: { label: string; to: "/" | "/inscription"; hash?: string };
  variant?: "default" | "secondary" | "outline" | "ghost" | "link";
  className?: string;
}) {
  const href = nexoraWhatsappUrl(intent);
  const whatsappClassName = variant === "default"
    ? `bg-whatsapp text-whatsapp-foreground hover:bg-whatsapp/90 ${className ?? ""}`
    : className;
  if (!href) {
    if (!fallback) {
      return <Button type="button" variant={variant} className={whatsappClassName} disabled title="Le numéro WhatsApp central n'est pas configuré.">{children}</Button>;
    }
    return <Button asChild variant={variant} className={whatsappClassName}><Link to={fallback.to} {...(fallback.hash ? { hash: fallback.hash } : {})}>{fallback.label}</Link></Button>;
  }
  return <Button asChild variant={variant} className={whatsappClassName}><a href={href} target="_blank" rel="noreferrer">{children}</a></Button>;
}
