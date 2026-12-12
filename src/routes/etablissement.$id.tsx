import { createFileRoute, Link } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { RegistrySearch } from "@/components/nexora/registry-search";
import { SiteFooter, SiteHeader } from "@/components/nexora/site";
import { Button } from "@/components/ui/button";
import { fetchPublicPlace } from "@/lib/nexora/api";
import { categoryLabels, formatMoney } from "@/lib/nexora/labels";
import type { Category } from "@/lib/nexora/types";
import { nexoraWhatsappUrl } from "@/lib/nexora/whatsapp";

export const Route = createFileRoute("/etablissement/$id")({
  head: () => ({ meta: [{ title: "Établissement — NEXORA" }] }),
  component: PublicPlace,
});

type Place = NonNullable<Awaited<ReturnType<typeof fetchPublicPlace>>>;

function PublicPlace() {
  const { id } = Route.useParams();
  const [place, setPlace] = useState<Place | null>(null);
  const [status, setStatus] = useState<"loading" | "ready" | "missing" | "error">("loading");
  const [message, setMessage] = useState("");

  useEffect(() => {
    let active = true;
    setStatus("loading");
    fetchPublicPlace(id)
      .then((row) => {
        if (!active) return;
        setPlace(row);
        setStatus(row ? "ready" : "missing");
      })
      .catch((error: unknown) => {
        if (!active) return;
        setStatus("error");
        setMessage(error instanceof Error ? error.message : "La fiche n'a pas pu être chargée.");
      });
    return () => {
      active = false;
    };
  }, [id]);

  const label = place ? categoryLabels[place.category as Category] ?? place.category : "";
  const where = place ? [place.address, place.commune, place.city, place.country].filter(Boolean).join(", ") : "";

  return (
    <div className="min-h-screen bg-background text-foreground">
      <SiteHeader />
      <main className="mx-auto max-w-3xl px-5 py-16">
        <Link to="/" hash="decouvrir" className="text-sm text-muted-foreground hover:text-foreground">Retour au registre</Link>
        {status === "loading" ? <p className="mt-8 text-sm text-muted-foreground">Chargement de la fiche approuvée.</p> : null}
        {status === "missing" ? <p className="mt-8 text-sm text-muted-foreground">Cet établissement n'est pas disponible dans le registre public.</p> : null}
        {status === "error" ? <p className="mt-8 text-sm text-muted-foreground">{message}</p> : null}
        {place && status === "ready" ? (
          <article className="mt-8">
            <p className="text-xs uppercase tracking-[0.16em] text-muted-foreground">{label}</p>
            <h1 className="mt-3 font-display text-4xl md:text-5xl">{place.name}</h1>
            <p className="mt-4 text-lg leading-relaxed">{place.tagline || "Présentation non publiée."}</p>
            <p className="mt-3 text-sm text-muted-foreground">{where || "Localisation non renseignée."}</p>
            <Catalog place={place} />
            <p className="mt-10 text-sm leading-relaxed text-muted-foreground">Les tarifs affichés sont ceux publiés par l'établissement. Une demande n'est pas une réservation confirmée : l'établissement la traite depuis son espace.</p>
            <PlaceAssistant />
          </article>
        ) : null}
        <section className="mt-16">
          <h2 className="font-display text-3xl">Rechercher un établissement</h2>
          <p className="mt-3 max-w-xl text-sm leading-relaxed text-muted-foreground">La recherche lit les fiches actives et approuvées, puis formule la réponse avec le même assistant que les conversations.</p>
          <div className="mt-6">
            <RegistrySearch />
          </div>
        </section>
      </main>
      <SiteFooter />
    </div>
  );
}

function PlaceAssistant() {
  const href = nexoraWhatsappUrl("client");
  if (!href) return <Button asChild className="mt-6"><Link to="/" hash="decouvrir">Explorer les établissements</Link></Button>;
  return <Button asChild className="mt-6"><a href={href} target="_blank" rel="noreferrer">Discuter avec NEXORA sur WhatsApp</a></Button>;
}

function Catalog({ place }: { place: Place }) {
  if (place.category === "restaurant") {
    return <OfferList title="Menu publié" empty="Aucun plat publié pour le moment." rows={place.menu.map((item) => ({ id: item.id, name: item.name, detail: item.category, price: formatMoney(item.price_cents) }))} />;
  }
  if (place.category === "hotel") {
    return <OfferList title="Chambres publiées" empty="Aucune chambre publiée pour le moment." rows={place.rooms.map((item) => ({ id: item.id, name: item.name, detail: item.amenities || "Équipements non renseignés.", price: `${formatMoney(item.nightly_cents)} / nuit` }))} />;
  }
  if (place.category === "apartment") {
    return <OfferList title="Logements publiés" empty="Aucun logement publié pour le moment." rows={place.listings.map((item) => ({ id: item.id, name: item.name, detail: `${item.capacity} personne${item.capacity > 1 ? "s" : ""}`, price: `${formatMoney(item.nightly_cents)} / nuit · ${formatMoney(item.weekly_cents)} / semaine` }))} />;
  }
  return <OfferList title="Prestations publiées" empty="Aucune prestation publiée pour le moment." rows={place.services.map((item) => ({ id: item.id, name: item.name, detail: `${item.duration_minutes} min`, price: formatMoney(item.price_cents) }))} />;
}

function OfferList({ title, empty, rows }: { title: string; empty: string; rows: { id: string; name: string; detail: string; price: string }[] }) {
  return (
    <section className="mt-10">
      <h2 className="font-display text-2xl">{title}</h2>
      {rows.length === 0 ? <p className="mt-3 text-sm text-muted-foreground">{empty}</p> : (
        <ul className="mt-4 divide-y divide-border border-y border-border">
          {rows.map((row) => (
            <li key={row.id} className="flex flex-col gap-1 py-4 sm:flex-row sm:items-baseline sm:justify-between">
              <div>
                <p className="font-medium">{row.name}</p>
                <p className="text-sm text-muted-foreground">{row.detail}</p>
              </div>
              <p className="text-sm">{row.price}</p>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
