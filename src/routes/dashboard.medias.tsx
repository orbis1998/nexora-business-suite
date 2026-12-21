import { createFileRoute } from "@tanstack/react-router";
import { ArrowDown, ArrowUp, ExternalLink, ImagePlus, LoaderCircle, Star, Trash2, Video } from "lucide-react";
import { useEffect, useState, type FormEvent } from "react";
import { toast } from "sonner";
import { EmptyState, PageHeader, Panel, fieldClass } from "@/components/nexora/ui";
import { WhatsAppPlayground } from "@/components/nexora/whatsapp-playground";
import { Button } from "@/components/ui/button";
import {
  fetchBusinessMedia,
  fetchMyBusinesses,
  removeBusinessMedia,
  setBusinessMediaCover,
  updateBusinessMedia,
  uploadBusinessMedia,
  type BusinessMedia,
  type BusinessSummary,
} from "@/lib/nexora/api";
import { categoryLabels } from "@/lib/nexora/labels";
import { establishmentWhatsappUrl } from "@/lib/nexora/whatsapp";
import { isListedForCustomers } from "@/lib/nexora/visibility";
import { useSession } from "@/lib/supabase/session";

export const Route = createFileRoute("/dashboard/medias")({ component: MediaPage });

function MediaPage() {
  const { session } = useSession();
  const [businesses, setBusinesses] = useState<BusinessSummary[]>([]);
  const [businessId, setBusinessId] = useState("");
  const [media, setMedia] = useState<BusinessMedia[]>([]);
  const [files, setFiles] = useState<File[]>([]);
  const [caption, setCaption] = useState("");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!session) return;
    let active = true;
    void fetchMyBusinesses().then((rows) => {
      if (!active) return;
      setBusinesses(rows);
      setBusinessId((current) => current && rows.some((row) => row.id === current) ? current : rows[0]?.id ?? "");
      setError(null);
    }).catch((caught: unknown) => {
      if (active) setError(caught instanceof Error ? caught.message : "Les établissements n’ont pas pu être chargés.");
    }).finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [session]);

  async function reload() {
    if (!businessId) return [];
    const next = await fetchBusinessMedia(businessId);
    setMedia(next);
    return next;
  }

  useEffect(() => {
    if (!businessId) { setMedia([]); return; }
    let active = true;
    void fetchBusinessMedia(businessId).then((rows) => { if (active) setMedia(rows); }).catch((caught: unknown) => {
      if (active) setError(caught instanceof Error ? caught.message : "La galerie n’a pas pu être chargée.");
    });
    return () => { active = false; };
  }, [businessId]);

  const current = businesses.find((business) => business.id === businessId) ?? null;
  const whatsapp = current ? establishmentWhatsappUrl(current.phone, current.name) : null;

  async function upload(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!businessId || files.length === 0) return;
    if (files.length > 6) { toast.error("Ajoutez six fichiers maximum par envoi."); return; }
    const formElement = event.currentTarget;
    setSaving(true);
    let savedCount = 0;
    try {
      for (const file of files) {
        await uploadBusinessMedia(businessId, file, caption || file.name);
        savedCount++;
      }
      setFiles([]);
      setCaption("");
      formElement.reset();
      toast.success(files.length > 1 ? "Les médias sont ajoutés à la galerie." : "Le média est ajouté à la galerie.");
      const saved = await reload();
      if (saved.length && !saved.some((item) => item.is_cover)) {
        await setBusinessMediaCover(businessId, saved[0]!.id);
        await reload();
      }
    } catch (caught) {
      const reason = caught instanceof Error ? caught.message : "Envoi impossible.";
      toast.error(savedCount ? `${savedCount} média${savedCount > 1 ? "s" : ""} enregistré${savedCount > 1 ? "s" : ""}. Le reste n’a pas été ajouté : ${reason}` : reason);
      await reload().catch(() => {});
    } finally {
      setSaving(false);
    }
  }

  async function remove(item: BusinessMedia) {
    try {
      await removeBusinessMedia(item);
      toast.success("Média retiré de la galerie.");
      const remaining = await reload();
      if (item.is_cover && remaining[0]) {
        await setBusinessMediaCover(businessId, remaining[0].id);
        await reload();
      }
    } catch (caught) { toast.error(caught instanceof Error ? caught.message : "Suppression impossible."); }
  }

  async function cover(item: BusinessMedia) {
    if (!current) return;
    try {
      await setBusinessMediaCover(current.id, item.id);
      toast.success("Photo de couverture mise à jour.");
      await reload();
    } catch (caught) { toast.error(caught instanceof Error ? caught.message : "Mise à jour impossible."); }
  }

  async function move(item: BusinessMedia, direction: -1 | 1) {
    const from = media.findIndex((row) => row.id === item.id);
    const to = from + direction;
    if (from < 0 || to < 0 || to >= media.length) return;
    const next = [...media];
    [next[from], next[to]] = [next[to]!, next[from]!];
    try {
      await Promise.all(next.map((row, position) => updateBusinessMedia(row.id, { position })));
      await reload();
    } catch (caught) { toast.error(caught instanceof Error ? caught.message : "Ordre impossible à enregistrer."); }
  }

  return (
    <div>
      <PageHeader title="Photos et vidéos" description="Présentez l’expérience de votre établissement dans le registre NEXORA. Les fichiers restent privés tant que la fiche n’est pas approuvée." />
      {error ? <p className="mb-4 text-sm text-destructive" role="alert">{error}</p> : null}
      {loading ? <Panel><div className="flex items-center gap-3 text-sm text-muted-foreground"><LoaderCircle className="h-4 w-4 animate-spin" />Chargement de vos établissements…</div></Panel> : null}
      {!loading && businesses.length === 0 ? <EmptyState title="Créez d’abord votre fiche"><p>Une galerie est rattachée à un établissement précis.</p></EmptyState> : null}
      {current ? (
        <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_19rem]">
          <div className="grid content-start gap-6">
            <Panel className="overflow-hidden p-0 sm:p-0">
              <div className="grid gap-5 bg-secondary/45 p-5 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-end sm:p-6">
                <label className="grid gap-1.5 text-sm font-medium">Établissement
                  <select value={businessId} onChange={(event) => { setBusinessId(event.target.value); setError(null); }} className={fieldClass}>
                    {businesses.map((business) => <option key={business.id} value={business.id}>{business.name}</option>)}
                  </select>
                </label>
                <span className="text-sm text-muted-foreground">{categoryLabels[current.category]} · {media.length} média{media.length > 1 ? "s" : ""}</span>
              </div>
              <form onSubmit={(event) => void upload(event)} className="grid gap-4 p-5 sm:p-6">
                <label className="grid gap-1.5 text-sm font-medium">Fichiers
                  <input
                    type="file"
                    multiple
                    accept="image/jpeg,image/jpg,image/png,image/webp,image/avif,video/mp4,video/webm,.jpg,.jpeg,.png,.webp,.avif,.mp4,.webm"
                    className={`${fieldClass} file:mr-3 file:rounded-md file:border-0 file:bg-secondary file:px-3 file:py-1.5 file:text-xs file:font-medium`}
                    onChange={(event) => setFiles(Array.from(event.currentTarget.files ?? []))}
                  />
                  <span className="text-xs font-normal text-muted-foreground">Images JPG, PNG, WebP ou AVIF; vidéos MP4 ou WebM. 20 Mo maximum par fichier, six fichiers par envoi.</span>
                </label>
                {files.length ? <p className="text-sm text-muted-foreground">{files.map((file) => file.name).join(" · ")}</p> : null}
                <label className="grid gap-1.5 text-sm font-medium">Légende commune
                  <input value={caption} onChange={(event) => setCaption(event.target.value)} maxLength={240} className={fieldClass} placeholder="Ex. Notre salle principale" />
                </label>
                <Button type="submit" className="w-fit" disabled={saving || files.length === 0}>
                  {saving ? <LoaderCircle className="h-4 w-4 animate-spin" /> : <ImagePlus className="h-4 w-4" />}
                  {saving ? "Envoi en cours…" : "Ajouter à la galerie"}
                </Button>
              </form>
            </Panel>

            {media.length === 0 ? <EmptyState title="Votre galerie est encore vide"><p>Ajoutez une photo de couverture, des images de vos espaces ou une courte vidéo de présentation.</p></EmptyState> : (
              <div className="grid gap-4 sm:grid-cols-2 2xl:grid-cols-3">
                {media.map((item, index) => (
                  <article key={item.id} className="overflow-hidden rounded-2xl border border-border bg-card shadow-card">
                    <div className="relative aspect-[4/3] bg-secondary/50">
                      {item.media_type === "video" ? (
                        <video src={item.signed_url} controls playsInline preload="metadata" className="h-full w-full object-cover" aria-label={item.alt_text || "Vidéo de présentation"} />
                      ) : <img src={item.signed_url} alt={item.alt_text || "Photo de l’établissement"} className="h-full w-full object-cover" />}
                      {item.is_cover ? <span className="absolute left-3 top-3 inline-flex items-center gap-1.5 rounded-lg bg-card/95 px-2.5 py-1.5 text-xs font-semibold shadow-sm"><Star className="h-3.5 w-3.5 fill-current text-primary" />Couverture</span> : null}
                    </div>
                    <div className="grid gap-3 p-4">
                      <label className="grid gap-1 text-xs font-medium text-muted-foreground">Légende
                        <input
                          defaultValue={item.alt_text}
                          maxLength={240}
                          className={fieldClass}
                          onBlur={(event) => {
                            const value = event.currentTarget.value.trim();
                            if (value !== item.alt_text) void updateBusinessMedia(item.id, { alt_text: value }).then(reload).catch((caught: unknown) => toast.error(caught instanceof Error ? caught.message : "Enregistrement impossible."));
                          }}
                        />
                      </label>
                      <div className="flex flex-wrap items-center gap-2">
                        <Button type="button" size="sm" variant={item.is_cover ? "secondary" : "outline"} disabled={item.is_cover} onClick={() => void cover(item)}>
                          <Star className="h-3.5 w-3.5" />{item.is_cover ? "Couverture" : "Choisir la couverture"}
                        </Button>
                        <Button type="button" size="icon" variant="ghost" aria-label="Monter dans la galerie" disabled={index === 0} onClick={() => void move(item, -1)}><ArrowUp className="h-4 w-4" /></Button>
                        <Button type="button" size="icon" variant="ghost" aria-label="Descendre dans la galerie" disabled={index === media.length - 1} onClick={() => void move(item, 1)}><ArrowDown className="h-4 w-4" /></Button>
                        <Button type="button" size="icon" variant="ghost" aria-label="Retirer le média" className="ml-auto text-destructive hover:text-destructive" onClick={() => void remove(item)}><Trash2 className="h-4 w-4" /></Button>
                      </div>
                    </div>
                  </article>
                ))}
              </div>
            )}
          </div>

          <aside className="grid content-start gap-4">
            <Panel className="bg-navy text-navy-foreground">
              <p className="text-xs font-semibold uppercase tracking-[0.15em] text-navy-foreground/65">Publication</p>
              <h2 className="mt-3 font-display text-xl font-semibold">{isListedForCustomers(current) ? "Visible dans le registre" : "En attente d’approbation"}</h2>
              <p className="mt-2 text-sm leading-relaxed text-navy-foreground/75">{isListedForCustomers(current) ? "Vos médias apparaissent sur la fiche publique." : "La galerie ne sera publiée qu’après approbation de l’établissement."}</p>
              <p className="mt-5 border-t border-white/15 pt-4 text-sm">{current.phone || "Ajoutez un numéro WhatsApp à votre profil."}</p>
              {whatsapp ? <a href={whatsapp} target="_blank" rel="noreferrer" className="mt-4 inline-flex items-center gap-2 text-sm font-semibold underline underline-offset-4">Tester le lien WhatsApp <ExternalLink className="h-3.5 w-3.5" /></a> : null}
            </Panel>
            <Panel>
              <div className="flex items-center gap-2"><Video className="h-4 w-4 text-primary" /><h2 className="font-semibold">Conseil de présentation</h2></div>
              <p className="mt-3 text-sm leading-relaxed text-muted-foreground">Choisissez une photo nette pour la couverture. Les visiteurs pourront parcourir les autres images et lire les vidéos directement depuis votre fiche.</p>
            </Panel>
          </aside>
        </div>
      ) : null}

      {current ? (
        <Panel className="mt-6">
          <h2 className="mb-1 font-semibold">Aperçu WhatsApp (Playground)</h2>
          <p className="mb-4 text-sm text-muted-foreground">
            Visualisez exactement comment « {current.name} », vos photos/vidéos, boutons, liste et formulaire de réservation s’afficheront pour vos clients sur WhatsApp.
          </p>
          <WhatsAppPlayground
            text={`Voici ${current.name}${current.commune || current.city ? ` (${current.commune || current.city})` : ""}. Souhaitez-vous voir les photos ou réserver ?`}
            businesses={[{ id: current.id, name: current.name, city: current.city, commune: current.commune, category: current.category }]}
            media={media.map((item) => ({ url: item.signed_url, media_type: item.media_type, caption: item.alt_text || current.name }))}
            formCategory={current.category}
            defaultMode={media.length > 0 ? "carousel" : "buttons"}
          />
        </Panel>
      ) : null}
    </div>
  );
}
