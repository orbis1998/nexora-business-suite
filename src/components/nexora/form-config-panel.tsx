import { FileText, Upload } from "lucide-react";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { Panel, fieldClass } from "@/components/nexora/ui";
import { Button } from "@/components/ui/button";
import { callRpc, fetchRpc } from "@/lib/nexora/api";
import type { Category } from "@/lib/nexora/types";
import { getSupabase } from "@/lib/supabase/client";

type SavedConfig = {
  form_config?: {
    occasions?: string[];
    seating_options?: string[];
    instructions?: string;
    allow_orders?: boolean;
  };
  menu_pdf_path?: string;
};

export function FormCustomizationPanel({ businessId, category }: { businessId: string; category: Category }) {
  const [occasions, setOccasions] = useState("Dîner, Déjeuner, Anniversaire, Dîner romantique, Affaires, Famille");
  const [seating, setSeating] = useState("Intérieur, Terrasse / Extérieur, VIP, Près de la fenêtre");
  const [instructions, setInstructions] = useState("");
  const [allowOrders, setAllowOrders] = useState(true);
  const [menuPdfPath, setMenuPdfPath] = useState("");
  const [saving, setSaving] = useState(false);
  const [uploadingPdf, setUploadingPdf] = useState(false);

  useEffect(() => {
    let active = true;
    void fetchRpc<SavedConfig>("member_get_business_form_config", { p_business_id: businessId })
      .then((res) => {
        if (!active || !res) return;
        const cfg = res.form_config ?? {};
        if (Array.isArray(cfg.occasions) && cfg.occasions.length > 0) setOccasions(cfg.occasions.join(", "));
        if (Array.isArray(cfg.seating_options) && cfg.seating_options.length > 0) setSeating(cfg.seating_options.join(", "));
        setInstructions(cfg.instructions ?? "");
        setAllowOrders(cfg.allow_orders !== false);
        setMenuPdfPath(res.menu_pdf_path ?? "");
      })
      .catch(() => undefined);
    return () => { active = false; };
  }, [businessId]);

  async function save(nextPdfPath?: string) {
    setSaving(true);
    try {
      const formConfig = {
        occasions: occasions.split(",").map((s) => s.trim()).filter(Boolean),
        seating_options: seating.split(",").map((s) => s.trim()).filter(Boolean),
        instructions: instructions.trim(),
        allow_orders: allowOrders,
      };
      await callRpc("member_update_business_form_config", {
        p_business_id: businessId,
        p_form_config: formConfig,
        p_menu_pdf_path: nextPdfPath ?? null,
      });
      if (nextPdfPath !== undefined) setMenuPdfPath(nextPdfPath);
      toast.success("Paramètres du formulaire enregistrés");
    } catch (caught) {
      toast.error(caught instanceof Error ? caught.message : "Enregistrement impossible");
    } finally {
      setSaving(false);
    }
  }

  async function uploadMenuPdf(file: File) {
    if (file.type !== "application/pdf") {
      toast.error("Veuillez sélectionner un fichier PDF.");
      return;
    }
    if (file.size > 15 * 1024 * 1024) {
      toast.error("Le fichier PDF ne doit pas dépasser 15 Mo.");
      return;
    }
    setUploadingPdf(true);
    try {
      const supabase = getSupabase();
      if (!supabase) throw new Error("Stockage Supabase non configuré.");
      const path = `${businessId}/menu-${crypto.randomUUID()}.pdf`;
      const { error } = await supabase.storage.from("business-media").upload(path, file, {
        contentType: "application/pdf",
        cacheControl: "3600",
        upsert: false,
      });
      if (error) throw error;
      await save(path);
      toast.success("Menu PDF enregistré");
    } catch (caught) {
      toast.error(caught instanceof Error ? caught.message : "Téléversement PDF impossible");
    } finally {
      setUploadingPdf(false);
    }
  }

  return (
    <Panel className="space-y-4">
      <div>
        <h2 className="font-semibold">Personnalisation du formulaire client & Menu PDF</h2>
        <p className="mt-1 text-sm text-muted-foreground">
          Ces options s’affichent automatiquement lorsque vos clients cliquent sur « Réserver » ou « Commander » depuis WhatsApp.
        </p>
      </div>

      {category === "restaurant" ? (
        <div className="grid gap-3 md:grid-cols-2">
          <label className="grid gap-1 text-sm">
            <span>Types de réservation / Occasions (séparés par virgule)</span>
            <input
              className={fieldClass}
              value={occasions}
              onChange={(event) => setOccasions(event.target.value)}
              placeholder="Anniversaire, Dîner romantique, Affaires, Famille…"
            />
          </label>
          <label className="grid gap-1 text-sm">
            <span>Préférences de placement (séparées par virgule)</span>
            <input
              className={fieldClass}
              value={seating}
              onChange={(event) => setSeating(event.target.value)}
              placeholder="Intérieur, Terrasse, VIP…"
            />
          </label>
        </div>
      ) : null}

      <label className="grid gap-1 text-sm">
        <span>Message ou conditions affichés en haut du formulaire</span>
        <textarea
          rows={2}
          className={fieldClass}
          value={instructions}
          onChange={(event) => setInstructions(event.target.value)}
          placeholder="Ex. Confirmation sous 15 min · Pour les groupes > 8 pers., merci de préciser l'occasion."
        />
      </label>

      {category === "restaurant" ? (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-secondary/30 p-3">
          <label className="flex items-center gap-2 text-sm font-medium">
            <input type="checkbox" checked={allowOrders} onChange={(event) => setAllowOrders(event.target.checked)} />
            Activer la prise de commande depuis le menu dans le formulaire
          </label>
          <div className="flex flex-wrap items-center gap-2">
            {menuPdfPath ? (
              <span className="inline-flex items-center gap-1 rounded-md bg-emerald-100 px-2.5 py-1 text-xs font-medium text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300">
                <FileText className="h-3.5 w-3.5" />Menu PDF enregistré
              </span>
            ) : null}
            <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-md border border-input bg-background px-3 py-1.5 text-xs font-medium hover:bg-muted">
              <Upload className="h-3.5 w-3.5" />
              {uploadingPdf ? "Envoi PDF…" : menuPdfPath ? "Remplacer le Menu PDF" : "Ajouter un Menu PDF"}
              <input
                type="file"
                accept="application/pdf"
                className="sr-only"
                disabled={uploadingPdf}
                onChange={(event) => {
                  const file = event.currentTarget.files?.[0];
                  if (file) void uploadMenuPdf(file);
                  event.currentTarget.value = "";
                }}
              />
            </label>
          </div>
        </div>
      ) : null}

      <Button type="button" onClick={() => void save()} disabled={saving}>
        {saving ? "Enregistrement…" : "Enregistrer la personnalisation"}
      </Button>
    </Panel>
  );
}
