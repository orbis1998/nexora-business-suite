import { Link } from "@tanstack/react-router";
import { useEffect, useState, type FormEvent } from "react";
import { fieldClass } from "@/components/nexora/ui";
import { Button } from "@/components/ui/button";
import { searchApproved, type PublicEstablishment } from "@/lib/nexora/api";
import { searchEstablishments } from "@/lib/nexora/assistant.functions";
import { categoryLabels } from "@/lib/nexora/labels";
import { photos } from "@/lib/nexora/marketing";
import type { Category } from "@/lib/nexora/types";
import { isSupabaseConfigured } from "@/lib/supabase/env";

const filters = [
  ["", "Toutes les catégories"],
  ["restaurant", "Restaurants"],
  ["hotel", "Hôtels"],
  ["apartment", "Logements meublés"],
  ["beauty", "Salons et bien-être"],
] as const;

const visuals: Record<Category, string> = {
  restaurant: photos.restaurant,
  hotel: photos.hotel,
  apartment: photos.apartment,
  beauty: photos.beauty,
};

export function RegistrySearch() {
  const [query, setQuery] = useState("");
  const [place, setPlace] = useState("");
  const [category, setCategory] = useState("");
  const [rows, setRows] = useState<PublicEstablishment[]>([]);
  const [answer, setAnswer] = useState("");
  const [status, setStatus] = useState<"loading" | "ready" | "error">("loading");
  const [message, setMessage] = useState("");

  useEffect(() => {
    void load("", "", "");
  }, []);

  async function load(nextQuery: string, nextPlace: string, nextCategory: string) {
    if (!isSupabaseConfigured) {
      setRows([]);
      setStatus("error");
      setMessage("Le registre sera consultable lorsque la base NEXORA sera configurée.");
      return;
    }
    setStatus("loading");
    setAnswer("");
    setMessage("");
    try {
      const found = await searchApproved(nextQuery.trim() || nextPlace.trim(), nextCategory);
      const needle = nextPlace.trim().toLowerCase();
      setRows(needle ? found.filter((placeRow) => `${placeRow.city} ${placeRow.commune}`.toLowerCase().includes(needle)) : found);
      setStatus("ready");
    } catch (error) {
      setRows([]);
      setStatus("error");
      setMessage(error instanceof Error ? error.message : "La recherche n'a pas abouti.");
    }
  }

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setStatus("loading");
    setMessage("");
    try {
      const result = await searchEstablishments({ data: { query, place, category } });
      setRows(result.rows);
      setAnswer(result.text);
      setStatus(result.rows.length > 0 || !result.error ? "ready" : "error");
      setMessage(result.error ?? "");
    } catch (error) {
      setRows([]);
      setAnswer("");
      setStatus("error");
      setMessage(error instanceof Error ? error.message : "La recherche n'a pas abouti.");
    }
  }

  return (
    <div>
      <form onSubmit={(event) => void onSubmit(event)} className="grid gap-3 rounded-2xl border border-border bg-card p-4 shadow-sm md:p-5">
        <label className="grid gap-1.5 text-sm">
          <span className="sr-only">Recherche</span>
          <input className={fieldClass} value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Rechercher un établissement, une activité ou une localisation..." />
        </label>
        <div className="grid gap-3 md:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto]">
          <label className="grid gap-1.5 text-sm">
            <span className="sr-only">Catégorie</span>
            <select className={fieldClass} value={category} onChange={(event) => setCategory(event.target.value)}>
              {filters.map(([value, label]) => <option key={value || "all"} value={value}>{label}</option>)}
            </select>
          </label>
          <label className="grid gap-1.5 text-sm">
            <span className="sr-only">Localisation</span>
            <input className={fieldClass} value={place} onChange={(event) => setPlace(event.target.value)} placeholder="Ville, commune ou quartier" />
          </label>
          <Button type="submit" className="h-10">Rechercher</Button>
        </div>
      </form>
      <div className="mt-8" aria-live="polite">
        {answer ? <p className="mb-5 max-w-2xl text-sm leading-relaxed">{answer}</p> : null}
        {status === "ready" && message ? <p className="mb-4 text-sm text-muted-foreground">{message}</p> : null}
        {status === "loading" ? <p className="text-sm text-muted-foreground">Recherche parmi les établissements approuvés.</p> : null}
        {status === "error" ? <p className="text-sm text-muted-foreground">{message}</p> : null}
        {status === "ready" && rows.length === 0 && !answer ? (
          <p className="rounded-2xl border border-dashed border-border px-5 py-10 text-center text-sm text-muted-foreground">Aucun établissement approuvé ne correspond à cette recherche.</p>
        ) : null}
        {status === "ready" && rows.length > 0 ? (
          <ul className="grid gap-5 sm:grid-cols-2 xl:grid-cols-3">
            {rows.map((placeRow) => <PlaceCard key={placeRow.id} place={placeRow} />)}
          </ul>
        ) : null}
      </div>
    </div>
  );
}

function PlaceCard({ place }: { place: PublicEstablishment }) {
  const category = place.category as Category;
  const label = categoryLabels[category] ?? place.category;
  const photo = visuals[category];
  const where = [place.commune, place.city].filter(Boolean).join(", ");
  return (
    <li className="flex flex-col overflow-hidden rounded-2xl border border-border bg-card">
      {photo ? (
        <figure>
          <img src={photo} alt="" className="h-44 w-full object-cover" />
          <figcaption className="sr-only">Illustration de la catégorie {label}. Cette image n'est pas une photo de l'établissement.</figcaption>
        </figure>
      ) : null}
      <div className="flex flex-1 flex-col gap-3 p-5">
        <p className="text-xs uppercase tracking-[0.16em] text-muted-foreground">{label}</p>
        <h3 className="font-display text-2xl">{place.name}</h3>
        <p className="text-sm text-muted-foreground">{where || "Localisation non renseignée."}</p>
        <p className="text-sm leading-relaxed">{place.tagline || "Présentation non publiée."}</p>
        <p className="text-sm text-muted-foreground">{where ? `Informations utiles : ${where}.` : "Informations de localisation non publiées."}</p>
        <Button asChild className="mt-auto w-fit">
          <Link to="/etablissement/$id" params={{ id: place.id }}>Découvrir</Link>
        </Button>
      </div>
    </li>
  );
}
