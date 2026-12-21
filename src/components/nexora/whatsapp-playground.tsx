import { useEffect, useState } from "react";
import { Image as ImageIcon, List, MessageSquare, MousePointerClick, FileText, Code2, Send } from "lucide-react";
import { Button } from "@/components/ui/button";
import { categoryLabels } from "@/lib/nexora/labels";
import type { Category } from "@/lib/nexora/types";

export type PlaygroundBusiness = {
  id: string;
  name: string;
  city?: string | null;
  commune?: string | null;
  category?: string | null;
  imageUrl?: string | null;
};

export type PlaygroundMedia = {
  url: string;
  media_type: "image" | "video" | string;
  caption?: string;
};

export type PlaygroundTurn = {
  role: "client" | "assistant";
  body: string;
};

export type PlaygroundMode = "buttons" | "list" | "carousel" | "form";

type Props = {
  text: string;
  businesses?: PlaygroundBusiness[];
  media?: PlaygroundMedia[];
  history?: PlaygroundTurn[];
  formCategory?: string | null;
  formUrl?: string | null;
  defaultMode?: PlaygroundMode;
  showModeTabs?: boolean;
  loading?: boolean;
  onSelectAction?: (message: string) => void;
};

const formFieldsByCategory: Record<string, string[]> = {
  restaurant: ["Nom complet", "Date & heure", "Personnes", "Type de table & placement", "Occasion", "Demandes"],
  hotel: ["Nom complet", "Chambre", "Arrivée & départ", "Demandes particulières"],
  apartment: ["Nom complet", "Logement", "Arrivée & départ", "Demandes particulières"],
  beauty: ["Nom complet", "Prestation", "Professionnel", "Date & heure", "Demandes"],
};

export function WhatsAppPlayground({
  text,
  businesses = [],
  media = [],
  history = [],
  formCategory,
  formUrl,
  defaultMode = "buttons",
  showModeTabs = true,
  loading = false,
  onSelectAction,
}: Props) {
  const [mode, setMode] = useState<PlaygroundMode>(defaultMode);
  const [showJson, setShowJson] = useState(false);

  useEffect(() => {
    setMode(defaultMode);
  }, [defaultMode]);

  const primary = businesses[0];
  const cat = (formCategory || primary?.category || "restaurant") as Category;
  const catLabel = categoryLabels[cat] ?? cat;
  const fields = formFieldsByCategory[cat] ?? formFieldsByCategory["restaurant"]!;

  const carouselItems: { url: string; media_type: string; title: string; subtitle?: string; businessName?: string }[] =
    media.length > 0
      ? media.slice(0, 6).map((m, idx) => ({
          url: m.url,
          media_type: m.media_type,
          title: m.caption || primary?.name || `Média ${idx + 1}`,
          businessName: primary?.name,
        }))
      : businesses
          .filter((b) => Boolean(b.imageUrl))
          .slice(0, 6)
          .map((b) => ({
            url: b.imageUrl || "",
            media_type: "image",
            title: b.name,
            subtitle: [categoryLabels[b.category as Category] ?? b.category, b.commune || b.city].filter(Boolean).join(" · "),
            businessName: b.name,
          }));

  const samplePayload =
    mode === "buttons"
      ? {
          type: "buttons",
          version: 1,
          body: text,
          actions: [
            { type: "reply", id: `book_${primary?.id?.slice(0, 8) ?? "demo"}`, label: "Réserver" },
            { type: "reply", id: `media_${primary?.id?.slice(0, 8) ?? "demo"}`, label: "Voir les photos" },
            { type: "reply", id: `info_${primary?.id?.slice(0, 8) ?? "demo"}`, label: "Menu & tarifs" },
          ],
        }
      : mode === "list"
        ? {
            type: "list",
            version: 1,
            body: text,
            buttonLabel: "Voir les établissements",
            sections: [
              {
                rows: (businesses.length ? businesses : [{ id: "demo", name: "Votre établissement", city: "Kinshasa", commune: "Gombe", category: cat }]).map((b) => ({
                  id: b.id,
                  title: b.name,
                  description: [categoryLabels[b.category as Category] ?? b.category, b.commune || b.city].filter(Boolean).join(" · "),
                })),
              },
            ],
          }
        : mode === "carousel"
          ? {
              type: "carousel",
              version: 1,
              body: text,
              cards: carouselItems.map((item, idx) => ({
                media_type: item.media_type,
                header: { type: "image", source: item.url ? "<signed-https-url>" : "" },
                body: item.title,
                actions: [
                  { type: "reply", id: `book_${idx}`, label: "Réserver" },
                  { type: "reply", id: `media_${idx}`, label: "Voir les photos" },
                ],
              })),
            }
          : {
              type: "web_form_link",
              category: cat,
              url: formUrl || "https://votre-domaine.com/r/<token-temporaire>",
              fields,
            };

  function trigger(message: string) {
    if (!onSelectAction || loading) return;
    onSelectAction(message);
  }

  return (
    <div className="space-y-3">
      {showModeTabs ? (
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap gap-1.5">
            {([
              ["buttons", "Boutons", MousePointerClick],
              ["list", "Liste", List],
              ["carousel", `Carrousel / Médias${carouselItems.length ? ` (${carouselItems.length})` : ""}`, ImageIcon],
              ["form", "Formulaire", FileText],
            ] as const).map(([key, label, Icon]) => (
              <Button
                key={key}
                type="button"
                size="sm"
                variant={mode === key ? "default" : "outline"}
                onClick={() => setMode(key)}
              >
                <Icon className="mr-1.5 h-3.5 w-3.5" />
                {label}
              </Button>
            ))}
          </div>
          <Button type="button" size="sm" variant="ghost" onClick={() => setShowJson((v) => !v)}>
            <Code2 className="mr-1.5 h-3.5 w-3.5" />
            {showJson ? "Masquer payload" : "Payload OpenWA"}
          </Button>
        </div>
      ) : null}

      {/* WhatsApp phone frame */}
      <div className="mx-auto max-w-md overflow-hidden rounded-2xl border border-border bg-[#efeae2] shadow-md dark:bg-zinc-900">
        <div className="flex items-center justify-between bg-[#075e54] px-4 py-2.5 text-white">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-white/15 text-xs font-semibold">NX</div>
            <div className="min-w-0">
              <p className="truncate text-sm font-medium">NEXORA WhatsApp</p>
              <p className="text-[11px] text-white/75">{loading ? "En train d’écrire…" : onSelectAction ? "Interactif — cliquez les boutons" : "Aperçu client"}</p>
            </div>
          </div>
        </div>

        <div className="max-h-[460px] space-y-2.5 overflow-y-auto p-3.5">
          {/* Previous conversation turns */}
          {history.slice(-6).map((turn, idx) => (
            <div key={`${turn.role}-${idx}`} className={`flex ${turn.role === "client" ? "justify-end" : "justify-start"}`}>
              <div
                className={`max-w-[85%] rounded-2xl px-3 py-2 text-xs leading-relaxed shadow-xs ${
                  turn.role === "client"
                    ? "rounded-tr-sm bg-[#d9fdd3] text-zinc-900 dark:bg-emerald-900 dark:text-emerald-50"
                    : "rounded-tl-sm bg-white text-zinc-900 dark:bg-zinc-800 dark:text-zinc-100"
                }`}
              >
                <p className="whitespace-pre-wrap">{turn.body}</p>
              </div>
            </div>
          ))}

          {/* Main bot bubble */}
          <div className="max-w-[92%] rounded-2xl rounded-tl-sm bg-white p-3 text-sm text-zinc-900 shadow-xs dark:bg-zinc-800 dark:text-zinc-100">
            <p className="whitespace-pre-wrap leading-relaxed">{text || "Réponse de l’assistant NEXORA…"}</p>

            {mode === "form" || formUrl ? (
              <div className="mt-2.5 rounded-lg border border-emerald-200 bg-emerald-50/70 p-2.5 text-xs dark:border-emerald-900 dark:bg-emerald-950/40">
                <p className="font-medium text-emerald-900 dark:text-emerald-200">
                  Formulaire sécurisé ({catLabel})
                </p>
                <p className="mt-1 truncate text-[11px] text-emerald-700 underline dark:text-emerald-300">
                  {formUrl || "https://votre-domaine.com/r/a8f3c9…"}
                </p>
                <div className="mt-2 flex flex-wrap gap-1">
                  {fields.map((f) => (
                    <span key={f} className="rounded bg-white/90 px-1.5 py-0.5 text-[10px] text-zinc-700 dark:bg-zinc-800 dark:text-zinc-300">
                      {f}
                    </span>
                  ))}
                </div>
              </div>
            ) : null}

            <p className="mt-1.5 text-right text-[10px] text-zinc-400">Maintenant ✓✓</p>
          </div>

          {/* Interactive Buttons */}
          {mode === "buttons" ? (
            <div className="max-w-[92%] overflow-hidden rounded-xl bg-white shadow-xs dark:bg-zinc-800">
              {[
                { label: "Réserver", msg: primary ? `Je veux réserver chez ${primary.name}` : "Réserver" },
                { label: "Voir les photos", msg: primary ? `Voir les photos de ${primary.name}` : "Voir les photos" },
                { label: "Menu & tarifs", msg: primary ? `Quel est le menu et les tarifs de ${primary.name} ?` : "Menu & tarifs" },
              ].map((btn, i) => (
                <button
                  key={btn.label}
                  type="button"
                  disabled={!onSelectAction || loading}
                  onClick={() => trigger(btn.msg)}
                  className={`flex w-full items-center justify-center gap-1.5 py-2.5 text-xs font-medium text-[#008069] transition hover:bg-emerald-50 disabled:cursor-default disabled:hover:bg-transparent dark:text-[#25d366] dark:hover:bg-zinc-700/60 ${i > 0 ? "border-t border-zinc-100 dark:border-zinc-700" : ""}`}
                >
                  <MessageSquare className="h-3.5 w-3.5" />
                  {btn.label}
                </button>
              ))}
            </div>
          ) : null}

          {/* Interactive List */}
          {mode === "list" ? (
            <div className="max-w-[92%] overflow-hidden rounded-xl bg-white shadow-xs dark:bg-zinc-800">
              <div className="flex items-center justify-center gap-1.5 border-b border-zinc-100 py-2 text-xs font-medium text-[#008069] dark:border-zinc-700 dark:text-[#25d366]">
                <List className="h-3.5 w-3.5" />
                Voir les établissements ({businesses.length})
              </div>
              <div className="divide-y divide-zinc-100 dark:divide-zinc-700">
                {(businesses.length
                  ? businesses
                  : [{ id: "demo", name: "Aucun établissement correspondant", city: "", commune: "", category: "" }]
                )
                  .slice(0, 6)
                  .map((b) => (
                    <button
                      key={b.id}
                      type="button"
                      disabled={!onSelectAction || loading || b.id === "demo"}
                      onClick={() => trigger(`Je choisis ${b.name}`)}
                      className="flex w-full items-center justify-between px-3 py-2 text-left transition hover:bg-zinc-50 disabled:cursor-default disabled:hover:bg-transparent dark:hover:bg-zinc-700/50"
                    >
                      <div className="min-w-0">
                        <p className="truncate text-xs font-medium text-zinc-900 dark:text-zinc-100">{b.name}</p>
                        {(b.category || b.commune || b.city) ? (
                          <p className="truncate text-[11px] text-zinc-500 dark:text-zinc-400">
                            {[categoryLabels[b.category as Category] ?? b.category, b.commune || b.city].filter(Boolean).join(" · ")}
                          </p>
                        ) : null}
                      </div>
                      {onSelectAction && b.id !== "demo" ? <Send className="h-3 w-3 shrink-0 text-[#008069]" /> : null}
                    </button>
                  ))}
              </div>
            </div>
          ) : null}

          {/* Carousel / Media stream */}
          {(mode === "carousel" || media.length > 0) ? (
            carouselItems.length > 0 ? (
              <div className="flex gap-2.5 overflow-x-auto pb-1">
                {carouselItems.map((item, idx) => (
                  <div key={`${item.url}-${idx}`} className="w-56 shrink-0 overflow-hidden rounded-xl border border-black/10 bg-white shadow-xs dark:bg-zinc-800">
                    {item.media_type === "video" ? (
                      <video
                        src={item.url}
                        controls
                        playsInline
                        preload="metadata"
                        className="aspect-video w-full bg-black object-cover"
                      />
                    ) : item.url ? (
                      <img src={item.url} alt={item.title} className="aspect-video w-full object-cover" />
                    ) : (
                      <div className="flex aspect-video items-center justify-center bg-zinc-100 text-xs text-zinc-400 dark:bg-zinc-900">
                        Image indisponible
                      </div>
                    )}
                    <div className="p-2.5">
                      <p className="truncate text-xs font-medium text-zinc-900 dark:text-zinc-100">{item.title}</p>
                      {item.subtitle ? <p className="truncate text-[11px] text-zinc-500 dark:text-zinc-400">{item.subtitle}</p> : null}
                      <div className="mt-2 grid grid-cols-2 gap-1.5">
                        <button
                          type="button"
                          disabled={!onSelectAction || loading}
                          onClick={() => trigger(`Je veux réserver chez ${item.businessName || item.title}`)}
                          className="rounded-md border border-[#00a884]/35 py-1 text-center text-[11px] font-medium text-[#008069] hover:bg-emerald-50 disabled:cursor-default dark:text-[#25d366]"
                        >
                          Réserver
                        </button>
                        <button
                          type="button"
                          disabled={!onSelectAction || loading}
                          onClick={() => trigger(`Voir les photos de ${item.businessName || item.title}`)}
                          className="rounded-md border border-zinc-200 py-1 text-center text-[11px] font-medium text-zinc-700 hover:bg-zinc-50 disabled:cursor-default dark:border-zinc-700 dark:text-zinc-200"
                        >
                          Photos
                        </button>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            ) : mode === "carousel" ? (
              <div className="rounded-xl bg-white p-3 text-xs text-zinc-500 shadow-xs dark:bg-zinc-800 dark:text-zinc-300">
                Aucun média publié pour cet établissement dans le registre.
              </div>
            ) : null
          ) : null}
        </div>
      </div>

      {showJson ? (
        <pre className="max-h-60 overflow-auto rounded-lg border border-border bg-muted/60 p-3 text-xs">
          {JSON.stringify(samplePayload, null, 2)}
        </pre>
      ) : null}
    </div>
  );
}
