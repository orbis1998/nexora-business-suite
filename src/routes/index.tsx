import { createFileRoute, Link } from "@tanstack/react-router";
import { ArrowRight } from "lucide-react";
import { type ReactNode } from "react";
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

const waScreens = [
  { src: "/wa/chat-1.png", alt: "Conversation WhatsApp avec NEXORA : recherche d'un restaurant à Gombe pour deux, cuisine africaine." },
  { src: "/wa/chat-2.png", alt: "Suite de la conversation : NEXORA propose une table de cuisine africaine et une table pour deux, à Gombe." },
  { src: "/wa/chat-3.png", alt: "Suite de la conversation : demande de table samedi soir pour deux, transmise et en attente de l'établissement." },
  { src: "/wa/chat-4.png", alt: "Suite de la conversation : commande transmise, puis paiement USSD encore non confirmé." },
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
    text: "Faites découvrir votre établissement grâce à une fiche professionnelle dans le registre NEXORA.",
    points: ["Une fiche établissement.", "Présentation de votre activité.", "Informations et coordonnées.", "Visibilité dans le registre public après approbation.", "Présence dans les recherches correspondantes."],
    price: "Bientôt disponible.",
    cta: "Créer mon compte",
    featured: false,
  },
  {
    id: "offre-business",
    name: "Business",
    hook: "Gérez votre activité au quotidien.",
    text: "Disposez d'un espace de gestion pour organiser vos offres, suivre les demandes et travailler avec votre équipe.",
    points: ["Tous les avantages Starter.", "Gestion des menus, chambres, logements ou prestations.", "Gestion des demandes et des réservations.", "Gestion des commandes selon votre activité.", "Suivi des conversations liées à votre établissement.", "Espace de gestion professionnel.", "Gestion des membres de l'équipe selon les permissions disponibles."],
    price: "Bientôt disponible.",
    cta: "Découvrir l'offre Business",
    featured: true,
  },
  {
    id: "offre-premium",
    name: "Premium",
    hook: "Plusieurs établissements. Une seule organisation.",
    text: "Centralisez la gestion de plusieurs établissements depuis un seul compte professionnel.",
    points: ["Tous les avantages Business.", "Plusieurs fiches établissement.", "Gestion centralisée des établissements.", "Organisation de l'accès aux différents espaces.", "Vision globale de l'activité des établissements."],
    price: "Sur demande.",
    cta: "Contacter l'équipe NEXORA",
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

        <Reveal id="fonctionnement" className="scroll-mt-24">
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

        <Reveal id="demonstration" className="scroll-mt-24">
          <div id="decouvrir" className="relative mx-auto max-w-6xl scroll-mt-24 px-5 py-14 md:py-20">
            <Eyebrow>Découvrez l'expérience NEXORA</Eyebrow>
            <h2 className="mt-3 max-w-2xl font-display text-3xl md:text-4xl">Un besoin. Une conversation. Une demande structurée.</h2>
            <PhoneFlow />
            <div className="mt-8 flex flex-col gap-3 sm:flex-row sm:flex-wrap">
              <WaCta intent="demo" className="w-full sm:w-auto" fallback={{ label: "Explorer les établissements", to: "/", hash: "decouvrir" }}>Essayer sur WhatsApp</WaCta>
              <Button asChild variant="outline" className="w-full sm:w-auto"><Link to="/" hash="fonctionnement">Comprendre le fonctionnement</Link></Button>
            </div>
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

        <Reveal id="clients" className="scroll-mt-24">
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

        <Reveal id="etablissements" className="scroll-mt-24">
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

        <Reveal id="abonnement" className="scroll-mt-24">
          <div className="mx-auto max-w-6xl px-5 py-14 md:py-20">
            <Eyebrow>Des solutions adaptées à votre développement</Eyebrow>
            <h2 className="mt-3 max-w-2xl font-display text-3xl md:text-4xl">Commencez avec votre établissement.</h2>
            <p className="mt-4 max-w-xl text-sm leading-relaxed text-muted-foreground">Les tarifs seront communiqués avant l'activation. Créer un compte ne déclenche aucun paiement.</p>
            <div className="mt-6 border-t border-border">
              {plans.map((plan) => (
                <article id={plan.id} key={plan.id} className="grid scroll-mt-24 gap-3 border-b border-border py-5 md:grid-cols-[7rem_1fr_auto] md:items-center md:gap-8">
                  <p className="text-xs uppercase tracking-[0.16em] text-muted-foreground">{plan.name}</p>
                  <div>
                    <h3 className="font-display text-xl">{plan.hook}</h3>
                    <p className="mt-1 text-sm text-muted-foreground">{plan.points.join(" ")}</p>
                  </div>
                  <div className="flex flex-col items-start gap-2 md:items-end">
                    <p className="text-sm">{plan.price}</p>
                    {plan.name === "Premium" ? (
                      <WaCta intent="pro" variant="outline" className="w-full md:w-auto" fallback={{ label: "Créer mon compte", to: "/inscription" }}>{plan.cta}</WaCta>
                    ) : (
                      <AccountCta variant="outline" className="w-full md:w-auto">{plan.cta}</AccountCta>
                    )}
                  </div>
                </article>
              ))}
            </div>
            <p className="mt-6 text-sm text-muted-foreground">
              Vous hésitez sur la formule ?{" "}
              <WaCta intent="pro" variant="link" className="h-auto px-0" fallback={{ label: "Créer mon compte", to: "/inscription" }}>Parler à NEXORA</WaCta>
            </p>
          </div>
        </Reveal>

        <Reveal id="faq" className="scroll-mt-24">
          <div className="mx-auto max-w-3xl px-5 py-14 md:py-20">
            <Eyebrow>Vous avez des questions ?</Eyebrow>
            <h2 className="mt-3 font-display text-3xl md:text-4xl">Tout ce qu'il faut savoir sur NEXORA.</h2>
            <Accordion type="single" collapsible className="mt-10">
              {faq.map(([question, answer], index) => (
                <AccordionItem key={question} value={`faq-${index}`}>
                  <AccordionTrigger className="text-base">{question}</AccordionTrigger>
                  <AccordionContent className="text-sm leading-relaxed text-muted-foreground">{answer}</AccordionContent>
                </AccordionItem>
              ))}
            </Accordion>
          </div>
        </Reveal>

        <section className="bg-navy text-navy-foreground">
          <div className="mx-auto max-w-6xl px-5 py-14 md:py-16">
            <p className="text-xs uppercase tracking-[0.18em] text-sidebar-foreground">L'expérience NEXORA commence ici</p>
            <h2 className="mt-3 max-w-2xl font-display text-3xl md:text-4xl">Votre prochaine découverte est peut-être à une conversation de vous.</h2>
            <p className="mt-4 max-w-xl text-sm leading-relaxed text-sidebar-foreground">Explorez, posez vos questions, envoyez votre demande. Les professionnels suivent tout depuis leur espace.</p>
            <div className="mt-6 flex flex-col gap-3 sm:flex-row sm:flex-wrap">
              <Button asChild className="w-full bg-background text-foreground hover:bg-background/90 sm:w-auto"><Link to="/" hash="decouvrir">Découvrir NEXORA</Link></Button>
              <WaCta intent="client" variant="outline" className="w-full border-sidebar-foreground/40 bg-transparent text-navy-foreground hover:bg-white/10 sm:w-auto" fallback={{ label: "Explorer les établissements", to: "/", hash: "decouvrir" }}>Parler à NEXORA sur WhatsApp</WaCta>
            </div>
            <p className="mt-6 text-sm text-sidebar-foreground">
              Vous représentez un établissement ?{" "}
              <AccountCta variant="link" className="h-auto px-0 text-navy-foreground underline">Référencer mon activité.</AccountCta>
            </p>
          </div>
        </section>
      </main>
      <SiteFooter />
    </div>
  );
}

function Hero() {
  return (
    <section className="relative overflow-hidden text-white">
      <img src={photos.hero} alt="" className="nx-hero-photo absolute inset-0 h-full w-full object-cover" />
      <div className="absolute inset-0 bg-gradient-to-b from-navy/75 via-navy/55 to-navy/80 sm:bg-gradient-to-r sm:from-navy/80 sm:via-navy/50 sm:to-navy/25" />
      <div className="pointer-events-none absolute -right-16 top-10 hidden h-64 w-64 rounded-full border border-white/15 lg:block" aria-hidden="true" />
      <p className="pointer-events-none absolute bottom-8 left-6 hidden origin-left -rotate-90 text-[0.68rem] tracking-[0.42em] text-white/45 lg:block" aria-hidden="true">KINSHASA</p>
      <div className="relative mx-auto grid max-w-6xl items-center gap-8 px-5 py-12 md:py-16 lg:grid-cols-[minmax(0,1.05fr)_minmax(16rem,0.8fr)] lg:gap-12">
        <div>
          <p className="text-xs uppercase tracking-[0.18em] text-white/75">La découverte locale, simplifiée par l'IA</p>
          <h1 className="mt-4 max-w-xl font-display text-4xl leading-[1.05] md:text-6xl">Les bonnes adresses, à portée de conversation.</h1>
          <p className="mt-4 max-w-md text-base leading-snug text-white/85">Restaurants, hôtels, logements et salons. La demande part sur WhatsApp.</p>
          <div className="mt-6 flex flex-col gap-3 sm:flex-row sm:flex-wrap">
            <Button asChild className="w-full sm:w-auto"><Link to="/" hash="decouvrir">Explorer les établissements <ArrowRight className="h-4 w-4" /></Link></Button>
            <WaCta intent="client" variant="outline" className="w-full border-white/40 bg-white/10 text-white hover:bg-white/20 sm:w-auto" fallback={{ label: "Voir la conversation", to: "/", hash: "demonstration" }}>Discuter avec NEXORA sur WhatsApp</WaCta>
          </div>
          <p className="mt-5 text-sm text-white/75">
            <Link to="/" hash="etablissements" className="underline decoration-white/40 underline-offset-4">Vous gérez un établissement ?</Link>
          </p>
          <AccountCta className="mt-3 w-full bg-white text-foreground hover:bg-white/90 sm:w-auto">Référencer mon établissement</AccountCta>
        </div>
        <HeroDemo />
      </div>
    </section>
  );
}

function HeroDemo() {
  const screen = waScreens[0];
  if (!screen) return null;
  return (
    <figure className="relative mx-auto w-full max-w-[15rem] sm:max-w-[17rem]" aria-label="Conversation WhatsApp avec NEXORA">
      <img src={screen.src} alt={screen.alt} className="nx-phone relative h-auto w-full" />
    </figure>
  );
}

function PhoneFlow() {
  return (
    <ul className="mt-8 flex snap-x snap-mandatory gap-4 overflow-x-auto pb-4 [-ms-overflow-style:none] [scrollbar-width:none] sm:gap-6 [&::-webkit-scrollbar]:hidden">
      {waScreens.slice(1).map((screen) => (
        <li key={screen.src} className="w-[13.5rem] shrink-0 snap-center sm:w-[15.5rem]">
          <img src={screen.src} alt={screen.alt} className="nx-phone h-auto w-full" />
        </li>
      ))}
    </ul>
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
  fallback: { label: string; to: "/" | "/inscription"; hash?: string };
  variant?: "default" | "secondary" | "outline" | "ghost" | "link";
  className?: string;
}) {
  const href = nexoraWhatsappUrl(intent);
  if (!href) {
    return <Button asChild variant={variant} className={className}><Link to={fallback.to} hash={fallback.hash}>{fallback.label}</Link></Button>;
  }
  return <Button asChild variant={variant} className={className}><a href={href} target="_blank" rel="noreferrer">{children}</a></Button>;
}
