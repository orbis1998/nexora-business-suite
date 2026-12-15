import { createFileRoute, Link } from "@tanstack/react-router";
import { ArrowLeft, ArrowRight, ArrowUpRight } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { RegistrySearch } from "@/components/nexora/registry-search";
import { SiteFooter, SiteHeader } from "@/components/nexora/site";
import { Button } from "@/components/ui/button";
import { fetchPublicPlace } from "@/lib/nexora/api";
import { categoryLabels, formatMoney } from "@/lib/nexora/labels";
import type { Category } from "@/lib/nexora/types";
import { establishmentWhatsappUrl, nexoraWhatsappUrl } from "@/lib/nexora/whatsapp";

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
            <MediaCarousel media={place.media} />
            <Catalog place={place} />
            <p className="mt-10 text-sm leading-relaxed text-muted-foreground">Les tarifs affichés sont ceux publiés par l'établissement. Une demande n'est pas une réservation confirmée : l'établissement la traite depuis son espace.</p>
            <PlaceAssistant phone={place.phone} name={place.name} />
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

function PlaceAssistant({ phone, name }: { phone: string; name: string }) {
  const businessHref = establishmentWhatsappUrl(phone, name);
  const assistantHref = nexoraWhatsappUrl("client");
  return (
    <div className="mt-8 flex flex-wrap items-center gap-3">
      {businessHref ? (
        <Button asChild><a href={businessHref} target="_blank" rel="noreferrer">Écrire à l’établissement sur WhatsApp <ArrowUpRight className="h-4 w-4" /></a></Button>
      ) : null}
      {assistantHref ? (
        <Button asChild variant="outline"><a href={assistantHref} target="_blank" rel="noreferrer">Demander à NEXORA</a></Button>
      ) : null}
      {!businessHref && !assistantHref ? (
        <Button asChild variant="outline"><Link to="/" hash="decouvrir">Explorer les établissements</Link></Button>
      ) : null}
    </div>
  );
}

function MediaCarousel({ media }: { media: Place["media"] }) {
  const track = useRef<HTMLDivElement>(null);
  const [index, setIndex] = useState(0);
  if (!media.length) return null;

  function move(direction: -1 | 1) {
    const element = track.current;
    if (!element) return;
    const next = Math.min(media.length - 1, Math.max(0, index + direction));
    element.scrollTo({ left: next * element.clientWidth, behavior: "smooth" });
    setIndex(next);
  }

  return (
    <section className="mt-8 overflow-hidden rounded-[1.75rem] border border-border bg-card shadow-card" aria-label="Photos et vidéos de l’établissement">
      <div
        ref={track}
        className="flex snap-x snap-mandatory overflow-x-auto scroll-smooth [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
        onScroll={(event) => {
          const element = event.currentTarget;
          setIndex(Math.round(element.scrollLeft / Math.max(element.clientWidth, 1)));
        }}
      >
        {media.map((item) => (
          <figure key={item.id} className="relative min-w-full snap-center bg-secondary/40">
            {item.media_type === "video" ? (
              <video src={item.signed_url} controls playsInline preload="metadata" className="aspect-[16/10] w-full object-cover" aria-label={item.alt_text || `Vidéo de ${nameForAlt(item)}`} />
            ) : (
              <img src={item.signed_url} alt={item.alt_text || "Photo de l’établissement"} className="aspect-[16/10] w-full object-cover" />
            )}
            {item.alt_text ? <figcaption className="px-4 py-3 text-sm text-muted-foreground">{item.alt_text}</figcaption> : null}
          </figure>
        ))}
      </div>
      {media.length > 1 ? (
        <div className="flex items-center justify-between border-t border-border/70 px-4 py-3">
          <p className="text-xs tabular-nums text-muted-foreground">{String(index + 1).padStart(2, "0")} / {String(media.length).padStart(2, "0")}</p>
          <div className="flex gap-2">
            <button type="button" aria-label="Média précédent" disabled={index === 0} onClick={() => move(-1)} className="grid h-9 w-9 place-items-center rounded-lg border border-border transition hover:bg-secondary disabled:opacity-40"><ArrowLeft className="h-4 w-4" /></button>
            <button type="button" aria-label="Média suivant" disabled={index >= media.length - 1} onClick={() => move(1)} className="grid h-9 w-9 place-items-center rounded-lg border border-border transition hover:bg-secondary disabled:opacity-40"><ArrowRight className="h-4 w-4" /></button>
          </div>
        </div>
      ) : null}
    </section>
  );
}

function nameForAlt(item: Place["media"][number]) {
  return item.alt_text || "l’établissement";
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
