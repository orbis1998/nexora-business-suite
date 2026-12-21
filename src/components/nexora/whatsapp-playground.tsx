import { useState } from "react";
import { Image as ImageIcon, List, MessageSquare, MousePointerClick, FileText, Video, Code2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { categoryLabels } from "@/lib/nexora/labels";
import type { Category } from "@/lib/nexora/types";

export type PlaygroundBusiness = {
  id: string;
  name: string;
  city?: string | null;
  commune?: string | null;
  category?: string | null;
};

export type PlaygroundMedia = {
  url: string;
  media_type: "image" | "video" | string;
  caption?: string;
};

export type PlaygroundMode = "buttons" | "list" | "carousel" | "form";

type Props = {
  text: string;
  businesses?: PlaygroundBusiness[];
  media?: PlaygroundMedia[];
  formCategory?: string | null;
  formUrl?: string | null;
  defaultMode?: PlaygroundMode;
  showModeTabs?: boolean;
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
  formCategory,
  formUrl,
  defaultMode = "buttons",
  showModeTabs = true,
}: Props) {
  const [mode, setMode] = useState<PlaygroundMode>(defaultMode);
  const [showJson, setShowJson] = useState(false);

  const primary = businesses[0];
  const cat = (formCategory || primary?.category || "restaurant") as Category;
  const catLabel = categoryLabels[cat] ?? cat;
  const fields = formFieldsByCategory[cat] ?? formFieldsByCategory["restaurant"]!;

  const samplePayload =
    mode === "buttons"
      ? {
          type: "buttons",
          version: 1,
          body: text,
          actions: [
            { type: "reply", id: `book_${primary?.id?.slice(0, 8) ?? "demo"}`, label: "Réserver" },
            { type: "reply", id: `media_${primary?.id?.slice(0, 8) ?? "demo"}`, label: "Voir les photos" },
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
                  description: [categoryLabels[(b.category as Category)] ?? b.category, b.commune || b.city].filter(Boolean).join(" · "),
                })),
              },
            ],
          }
        : mode === "carousel"
          ? {
              type: "carousel",
              version: 1,
              body: text,
              cards: media.slice(0, 4).map((m, idx) => ({
                media_type: m.media_type,
                caption: m.caption || primary?.name || `Média ${idx + 1}`,
                actions: [{ type: "reply", id: `pick_${idx}`, label: "Choisir" }],
              })),
            }
          : {
              type: "web_form_link",
              category: cat,
              url: formUrl || "https://votre-domaine.com/r/<token-temporaire>",
              fields,
            };

  return (
    <div className="space-y-3">
      {showModeTabs ? (
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap gap-1.5">
            {([
              ["buttons", "Boutons", MousePointerClick],
              ["list", "Liste", List],
              ["carousel", "Carrousel / Médias", ImageIcon],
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
      <div className="mx-auto max-w-md overflow-hidden rounded-2xl border border-border bg-[#efeae2] shadow-sm dark:bg-zinc-900">
        <div className="flex items-center gap-2.5 bg-[#075e54] px-4 py-2.5 text-white">
          <div className="flex h-8 w-8 items-center justify-center rounded-full bg-white/15 text-xs font-semibold">NX</div>
          <div className="min-w-0">
            <p className="truncate text-sm font-medium">NEXORA WhatsApp</p>
            <p className="text-[11px] text-white/75">Aperçu client en temps réel</p>
          </div>
        </div>

        <div className="space-y-2.5 p-3.5">
          {/* Media preview in carousel mode or whenever media exist */}
          {mode === "carousel" ? (
            media.length > 0 ? (
              <div className="grid grid-cols-2 gap-2">
                {media.slice(0, 4).map((item, idx) => (
                  <div key={`${item.url}-${idx}`} className="overflow-hidden rounded-xl border border-black/10 bg-white shadow-xs dark:bg-zinc-800">
                    {item.media_type === "video" ? (
                      <div className="relative flex aspect-video items-center justify-center bg-zinc-950 text-white">
                        <Video className="h-6 w-6 opacity-80" />
                        <span className="absolute bottom-1 right-1.5 rounded bg-black/70 px-1.5 py-0.5 text-[10px]">Vidéo</span>
                      </div>
                    ) : (
                      <img src={item.url} alt={item.caption || "Aperçu"} className="aspect-video w-full object-cover" />
                    )}
                    <div className="p-2">
                      <p className="truncate text-xs font-medium text-zinc-900 dark:text-zinc-100">{item.caption || primary?.name || "Photo"}</p>
                      <div className="mt-1.5 rounded-md border border-[#00a884]/30 py-1 text-center text-[11px] font-medium text-[#008069] dark:text-[#25d366]">
                        Choisir
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <div className="rounded-xl bg-white p-3 text-xs text-zinc-500 shadow-xs dark:bg-zinc-800 dark:text-zinc-300">
                Aucun média publié pour le moment. Ajoutez des photos ou vidéos pour voir le carrousel WhatsApp.
              </div>
            )
          ) : null}

          {/* Main bot bubble */}
          <div className="max-w-[92%] rounded-2xl rounded-tl-sm bg-white p-3 text-sm text-zinc-900 shadow-xs dark:bg-zinc-800 dark:text-zinc-100">
            <p className="whitespace-pre-wrap leading-relaxed">{text || "Réponse de l’assistant NEXORA…"}</p>

            {mode === "form" ? (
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
              {["Réserver", "Voir les photos"].map((label, i) => (
                <div
                  key={label}
                  className={`flex items-center justify-center gap-1.5 py-2 text-xs font-medium text-[#008069] dark:text-[#25d366] ${i > 0 ? "border-t border-zinc-100 dark:border-zinc-700" : ""}`}
                >
                  <MessageSquare className="h-3.5 w-3.5" />
                  {label}
                </div>
              ))}
            </div>
          ) : null}

          {/* Interactive List */}
          {mode === "list" ? (
            <div className="max-w-[92%] overflow-hidden rounded-xl bg-white shadow-xs dark:bg-zinc-800">
              <div className="flex items-center justify-center gap-1.5 border-b border-zinc-100 py-2 text-xs font-medium text-[#008069] dark:border-zinc-700 dark:text-[#25d366]">
                <List className="h-3.5 w-3.5" />
                Voir les établissements
              </div>
              <div className="divide-y divide-zinc-100 dark:divide-zinc-700">
                {(businesses.length
                  ? businesses
                  : [{ id: "demo", name: "Aucun établissement correspondant", city: "", commune: "", category: "" }]
                )
                  .slice(0, 5)
                  .map((b) => (
                    <div key={b.id} className="px-3 py-2">
                      <p className="text-xs font-medium text-zinc-900 dark:text-zinc-100">{b.name}</p>
                      {(b.category || b.commune || b.city) ? (
                        <p className="text-[11px] text-zinc-500 dark:text-zinc-400">
                          {[categoryLabels[b.category as Category] ?? b.category, b.commune || b.city].filter(Boolean).join(" · ")}
                        </p>
                      ) : null}
                    </div>
                  ))}
              </div>
            </div>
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
