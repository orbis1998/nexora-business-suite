import { ArrowDown, ArrowUp, CreditCard, Eye, Plus, Settings2, Trash2 } from "lucide-react";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import {
  MOBILE_MONEY_OPERATORS,
  defaultFormSchemaForCategory,
  type FormField,
  type FormFieldType,
  type FormSchema,
  type FormSection,
  type OfferGroup,
  type UnifiedCatalogOffer,
} from "../../../packages/nexora-protocol/src/journey";
import { Panel, StatusPill, fieldClass } from "@/components/nexora/ui";
import { Button } from "@/components/ui/button";
import { callRpc, fetchRpc } from "@/lib/nexora/api";
import type { Category } from "@/lib/nexora/types";

const FIELD_TYPES: { value: FormFieldType; label: string }[] = [
  { value: "text", label: "Texte court" },
  { value: "textarea", label: "Zone de commentaire" },
  { value: "number", label: "Nombre / Quantité" },
  { value: "date", label: "Sélecteur de date" },
  { value: "time", label: "Sélecteur d'heure" },
  { value: "select", label: "Liste déroulante" },
  { value: "multiselect", label: "Sélection multiple" },
  { value: "checkbox", label: "Case à cocher" },
  { value: "phone", label: "Numéro de téléphone" },
  { value: "email", label: "Adresse e-mail" },
];

const PAYMENT_POLICY_OPTIONS = [
  { value: "pay_at_establishment", label: "Paiement sur place (sans paiement préalable)" },
  { value: "fixed_deposit", label: "Acompte fixe par Mobile Money" },
  { value: "percent_deposit", label: "Acompte en pourcentage (%) par Mobile Money" },
  { value: "full", label: "Paiement intégral par Mobile Money" },
] as const;

const OFFER_GROUPS_BY_CATEGORY: Record<Category, { value: OfferGroup; label: string }[]> = {
  hotel: [
    { value: "room", label: "Chambres d'hôtel" },
    { value: "space", label: "Espaces & salles réservables" },
  ],
  restaurant: [{ value: "menu", label: "Commandes / Menu" }],
  apartment: [{ value: "listing", label: "Logements meublés" }],
  beauty: [{ value: "service", label: "Prestations salon" }],
};

function slugifyKey(label: string): string {
  const base = label
    .toLowerCase()
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_|_$/g, "");
  return base || `champ_${Math.random().toString(36).slice(2, 6)}`;
}

export function FormBuilderPanel({ businessId, category }: { businessId: string; category: Category }) {
  const [schemas, setSchemas] = useState<FormSchema[]>([]);
  const [catalog, setCatalog] = useState<UnifiedCatalogOffer[]>([]);
  const [draft, setDraft] = useState<FormSchema>(() => defaultFormSchemaForCategory(businessId, category));
  const [showPreview, setShowPreview] = useState(false);
  const [saving, setSaving] = useState(false);
  const [loading, setLoading] = useState(true);

  async function reload() {
    setLoading(true);
    try {
      const [savedSchemas, offers] = await Promise.all([
        fetchRpc<FormSchema[]>("member_list_form_schemas", { p_business_id: businessId }).catch(() => []),
        fetchRpc<UnifiedCatalogOffer[]>("get_public_business_catalog", { p_business_id: businessId, p_offer_group: null }).catch(() => []),
      ]);
      const list = Array.isArray(savedSchemas) ? savedSchemas : [];
      setSchemas(list);
      setCatalog(Array.isArray(offers) ? offers : []);
      if (list.length > 0 && !draft.id) {
        setDraft(normalizeSchema(list[0], businessId));
      } else if (list.length === 0) {
        setDraft(defaultFormSchemaForCategory(businessId, category));
      }
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void reload();
  }, [businessId, category]);

  function selectSchema(schema: FormSchema) {
    setDraft(normalizeSchema(schema, businessId));
  }

  function startNewSchema(scope: "business" | "offer_group" | "offer", offerGroup: OfferGroup = "") {
    const template = defaultFormSchemaForCategory(businessId, category, offerGroup);
    setDraft({
      ...template,
      id: undefined,
      scope,
      offer_group: offerGroup,
      offer_id: null,
    });
  }

  function addSection() {
    const nextSec: FormSection = {
      id: `sec_${crypto.randomUUID().slice(0, 6)}`,
      title: `Section ${draft.sections.length + 1}`,
      description: "",
      fields: [],
    };
    setDraft((prev) => ({ ...prev, sections: [...prev.sections, nextSec] }));
  }

  function updateSection(secId: string, patch: Partial<FormSection>) {
    setDraft((prev) => ({
      ...prev,
      sections: prev.sections.map((s) => (s.id === secId ? { ...s, ...patch } : s)),
    }));
  }

  function removeSection(secId: string) {
    setDraft((prev) => ({ ...prev, sections: prev.sections.filter((s) => s.id !== secId) }));
  }

  function addField(secId: string) {
    const newField: FormField = {
      id: `fld_${crypto.randomUUID().slice(0, 6)}`,
      key: `champ_${Math.random().toString(36).slice(2, 6)}`,
      label: "Nouveau champ",
      type: "text",
      required: false,
      enabled: true,
      placeholder: "",
      options: [],
      show_if: null,
    };
    setDraft((prev) => ({
      ...prev,
      sections: prev.sections.map((s) => (s.id === secId ? { ...s, fields: [...s.fields, newField] } : s)),
    }));
  }

  function updateField(secId: string, fieldId: string, patch: Partial<FormField>) {
    setDraft((prev) => ({
      ...prev,
      sections: prev.sections.map((s) =>
        s.id === secId
          ? {
              ...s,
              fields: s.fields.map((f) => (f.id === fieldId ? { ...f, ...patch } : f)),
            }
          : s,
      ),
    }));
  }

  function moveField(secId: string, index: number, direction: -1 | 1) {
    setDraft((prev) => ({
      ...prev,
      sections: prev.sections.map((s) => {
        if (s.id !== secId) return s;
        const target = index + direction;
        if (target < 0 || target >= s.fields.length) return s;
        const copy = [...s.fields];
        const [item] = copy.splice(index, 1);
        copy.splice(target, 0, item);
        return { ...s, fields: copy };
      }),
    }));
  }

  function removeField(secId: string, fieldId: string) {
    setDraft((prev) => ({
      ...prev,
      sections: prev.sections.map((s) =>
        s.id === secId ? { ...s, fields: s.fields.filter((f) => f.id !== fieldId) } : s,
      ),
    }));
  }

  function toggleOperator(opId: string) {
    setDraft((prev) => {
      const exists = prev.mobile_money_operators.includes(opId);
      const next = exists
        ? prev.mobile_money_operators.filter((x) => x !== opId)
        : [...prev.mobile_money_operators, opId];
      return { ...prev, mobile_money_operators: next };
    });
  }

  async function saveSchema() {
    setSaving(true);
    try {
      const savedId = await fetchRpc<string>("member_save_form_schema", {
        p_id: draft.id ?? null,
        p_business_id: businessId,
        p_scope: draft.scope,
        p_offer_group: draft.scope === "offer_group" ? draft.offer_group : "",
        p_offer_id: draft.scope === "offer" ? draft.offer_id : null,
        p_title: draft.title,
        p_description: draft.description,
        p_sections: draft.sections,
        p_payment_policy: draft.payment_policy,
        p_deposit_amount_cents: draft.deposit_amount_cents,
        p_deposit_percent: draft.deposit_percent,
        p_mobile_money_operators: draft.mobile_money_operators,
        p_enabled: draft.enabled,
      });
      toast.success("Formulaire dynamique enregistré");
      setDraft((prev) => ({ ...prev, id: savedId || prev.id }));
      await reload();
    } catch (caught) {
      toast.error(caught instanceof Error ? caught.message : "Enregistrement impossible");
    } finally {
      setSaving(false);
    }
  }

  async function deleteSchema(id: string) {
    try {
      await callRpc("member_delete_form_schema", { p_id: id, p_business_id: businessId });
      toast.success("Formulaire supprimé");
      setDraft(defaultFormSchemaForCategory(businessId, category));
      await reload();
    } catch (caught) {
      toast.error(caught instanceof Error ? caught.message : "Suppression impossible");
    }
  }

  const allFieldKeys = draft.sections.flatMap((s) => s.fields.map((f) => ({ key: f.key, label: f.label })));

  return (
    <Panel className="space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="flex items-center gap-2 text-base font-semibold">
            <Settings2 className="h-4 w-4 text-primary" />
            Form Builder dynamique & Paiement Mobile Money
          </h2>
          <p className="mt-1 text-sm text-muted-foreground">
            Construisez le formulaire ouvert après la sélection d’une offre. Personnalisez les sections, champs, règles conditionnelles et options Mobile Money par établissement, catégorie ou offre spécifique.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button type="button" variant="outline" size="sm" onClick={() => setShowPreview((v) => !v)}>
            <Eye className="mr-1.5 h-4 w-4" />
            {showPreview ? "Masquer l'aperçu" : "Prévisualiser"}
          </Button>
          <Button type="button" size="sm" onClick={() => void saveSchema()} disabled={saving}>
            {saving ? "Enregistrement…" : "Enregistrer le formulaire"}
          </Button>
        </div>
      </div>

      {/* Formulaires enregistrés + création par portée */}
      <div className="flex flex-wrap items-center gap-2 rounded-xl border border-border bg-secondary/20 p-3">
        <span className="text-xs font-medium uppercase tracking-wide text-muted-foreground">Formulaires :</span>
        {loading ? <span className="text-xs text-muted-foreground">Chargement…</span> : null}
        {schemas.map((s) => (
          <button
            key={s.id}
            type="button"
            onClick={() => selectSchema(s)}
            className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-medium transition ${
              draft.id === s.id
                ? "border-primary bg-primary text-primary-foreground"
                : "border-border bg-background hover:bg-muted"
            }`}
          >
            {s.title}
            <span className="opacity-75">
              ({s.scope === "business" ? "Global" : s.scope === "offer_group" ? s.offer_group : "Offre"})
            </span>
          </button>
        ))}
        <Button type="button" variant="outline" size="sm" className="h-7 text-xs" onClick={() => startNewSchema("business")}>
          <Plus className="mr-1 h-3.5 w-3.5" />Nouveau formulaire
        </Button>
        {draft.id ? (
          <Button type="button" variant="ghost" size="sm" className="ml-auto h-7 text-xs text-destructive" onClick={() => void deleteSchema(draft.id!)}>
            <Trash2 className="mr-1 h-3.5 w-3.5" />Supprimer ce modèle
          </Button>
        ) : null}
      </div>

      {/* Métadonnées & portée */}
      <div className="grid gap-3 md:grid-cols-3">
        <label className="grid gap-1 text-sm">
          <span>Titre du formulaire</span>
          <input
            className={fieldClass}
            value={draft.title}
            onChange={(e) => setDraft((p) => ({ ...p, title: e.target.value }))}
          />
        </label>
        <label className="grid gap-1 text-sm">
          <span>Portée d’application</span>
          <select
            className={fieldClass}
            value={draft.scope}
            onChange={(e) => setDraft((p) => ({ ...p, scope: e.target.value as FormSchema["scope"] }))}
          >
            <option value="business">Tout l’établissement (par défaut)</option>
            <option value="offer_group">Catégorie d’offres spécifique</option>
            <option value="offer">Une offre spécifique</option>
          </select>
        </label>
        {draft.scope === "offer_group" ? (
          <label className="grid gap-1 text-sm">
            <span>Catégorie d’offres</span>
            <select
              className={fieldClass}
              value={draft.offer_group}
              onChange={(e) => setDraft((p) => ({ ...p, offer_group: e.target.value as OfferGroup }))}
            >
              <option value="">Choisir…</option>
              {(OFFER_GROUPS_BY_CATEGORY[category] ?? []).map((g) => (
                <option key={g.value} value={g.value}>{g.label}</option>
              ))}
            </select>
          </label>
        ) : draft.scope === "offer" ? (
          <label className="grid gap-1 text-sm">
            <span>Offre ciblée</span>
            <select
              className={fieldClass}
              value={draft.offer_id ?? ""}
              onChange={(e) => setDraft((p) => ({ ...p, offer_id: e.target.value || null }))}
            >
              <option value="">Choisir une offre…</option>
              {catalog.map((offer) => (
                <option key={offer.id} value={offer.id}>
                  {offer.name} ({offer.category})
                </option>
              ))}
            </select>
          </label>
        ) : (
          <label className="flex items-center gap-2 self-end pb-2 text-sm font-medium">
            <input
              type="checkbox"
              checked={draft.enabled}
              onChange={(e) => setDraft((p) => ({ ...p, enabled: e.target.checked }))}
            />
            Formulaire actif
          </label>
        )}
      </div>

      <label className="grid gap-1 text-sm">
        <span>Description / Consignes affichées au client</span>
        <input
          className={fieldClass}
          value={draft.description}
          onChange={(e) => setDraft((p) => ({ ...p, description: e.target.value }))}
          placeholder="Ex. Merci de préciser vos horaires ou demandes particulières."
        />
      </label>

      {/* Sections & champs */}
      <div className="space-y-4">
        <div className="flex items-center justify-between">
          <h3 className="text-sm font-semibold">Sections & Champs personnalisés</h3>
          <Button type="button" variant="outline" size="sm" onClick={addSection}>
            <Plus className="mr-1.5 h-3.5 w-3.5" />Ajouter une section
          </Button>
        </div>

        {draft.sections.map((section) => (
          <div key={section.id} className="space-y-3 rounded-xl border border-border bg-card/70 p-4">
            <div className="flex flex-wrap items-center gap-2">
              <input
                className={`${fieldClass} max-w-xs font-medium`}
                value={section.title}
                onChange={(e) => updateSection(section.id, { title: e.target.value })}
                placeholder="Titre de section"
              />
              <input
                className={`${fieldClass} flex-1`}
                value={section.description ?? ""}
                onChange={(e) => updateSection(section.id, { description: e.target.value })}
                placeholder="Sous-titre optionnel"
              />
              <Button type="button" variant="outline" size="sm" onClick={() => addField(section.id)}>
                <Plus className="mr-1 h-3.5 w-3.5" />Champ
              </Button>
              <Button type="button" variant="ghost" size="sm" className="text-destructive" onClick={() => removeSection(section.id)}>
                <Trash2 className="h-4 w-4" />
              </Button>
            </div>

            {section.fields.length === 0 ? (
              <p className="text-xs text-muted-foreground">Aucun champ dans cette section. Cliquez sur « + Champ ».</p>
            ) : (
              <div className="space-y-2.5">
                {section.fields.map((field, idx) => (
                  <div key={field.id} className="grid gap-2 rounded-lg border border-border/80 bg-background p-3 md:grid-cols-12">
                    <div className="md:col-span-3">
                      <label className="grid gap-1 text-xs text-muted-foreground">
                        Libellé
                        <input
                          className={fieldClass}
                          value={field.label}
                          onChange={(e) => updateField(section.id, field.id, { label: e.target.value, key: slugifyKey(e.target.value) })}
                        />
                      </label>
                    </div>
                    <div className="md:col-span-3">
                      <label className="grid gap-1 text-xs text-muted-foreground">
                        Type
                        <select
                          className={fieldClass}
                          value={field.type}
                          onChange={(e) => updateField(section.id, field.id, { type: e.target.value as FormFieldType })}
                        >
                          {FIELD_TYPES.map((t) => <option key={t.value} value={t.value}>{t.label}</option>)}
                        </select>
                      </label>
                    </div>
                    <div className="md:col-span-3">
                      {field.type === "select" || field.type === "multiselect" ? (
                        <label className="grid gap-1 text-xs text-muted-foreground">
                          Options (séparées par virgule)
                          <input
                            className={fieldClass}
                            value={(field.options ?? []).join(", ")}
                            onChange={(e) => updateField(section.id, field.id, {
                              options: e.target.value.split(",").map((x) => x.trim()).filter(Boolean),
                            })}
                            placeholder="Option 1, Option 2…"
                          />
                        </label>
                      ) : (
                        <label className="grid gap-1 text-xs text-muted-foreground">
                          Aide / Placeholder
                          <input
                            className={fieldClass}
                            value={field.placeholder ?? ""}
                            onChange={(e) => updateField(section.id, field.id, { placeholder: e.target.value })}
                          />
                        </label>
                      )}
                    </div>
                    <div className="flex flex-wrap items-end justify-between gap-2 md:col-span-3">
                      <div className="flex flex-col gap-1 text-xs">
                        <label className="flex items-center gap-1.5">
                          <input
                            type="checkbox"
                            checked={field.required}
                            onChange={(e) => updateField(section.id, field.id, { required: e.target.checked })}
                          />
                          Obligatoire
                        </label>
                        <label className="flex items-center gap-1.5">
                          <input
                            type="checkbox"
                            checked={field.enabled}
                            onChange={(e) => updateField(section.id, field.id, { enabled: e.target.checked })}
                          />
                          Actif
                        </label>
                      </div>
                      <div className="flex items-center gap-1">
                        <button type="button" title="Monter" className="rounded p-1 hover:bg-muted" onClick={() => moveField(section.id, idx, -1)}>
                          <ArrowUp className="h-3.5 w-3.5" />
                        </button>
                        <button type="button" title="Descendre" className="rounded p-1 hover:bg-muted" onClick={() => moveField(section.id, idx, 1)}>
                          <ArrowDown className="h-3.5 w-3.5" />
                        </button>
                        <button type="button" title="Supprimer" className="rounded p-1 text-destructive hover:bg-destructive/10" onClick={() => removeField(section.id, field.id)}>
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>

                    {/* Règle conditionnelle facultative */}
                    <div className="flex flex-wrap items-center gap-2 border-t border-border/50 pt-2 text-xs text-muted-foreground md:col-span-12">
                      <span>Condition d’affichage (optionnel) : afficher si</span>
                      <select
                        className="rounded border border-input bg-background px-2 py-1 text-xs"
                        value={field.show_if?.field_key ?? ""}
                        onChange={(e) => {
                          const key = e.target.value;
                          updateField(section.id, field.id, {
                            show_if: key ? { field_key: key, equals: field.show_if?.equals ?? "" } : null,
                          });
                        }}
                      >
                        <option value="">Toujours afficher</option>
                        <option value="mode">Mode commande (delivery / pickup / dine_in)</option>
                        {allFieldKeys.filter((k) => k.key !== field.key).map((k) => (
                          <option key={k.key} value={k.key}>{k.label}</option>
                        ))}
                      </select>
                      {field.show_if ? (
                        <>
                          <span>vaut</span>
                          <input
                            className="w-36 rounded border border-input bg-background px-2 py-1 text-xs"
                            value={field.show_if.equals}
                            onChange={(e) => updateField(section.id, field.id, {
                              show_if: { field_key: field.show_if!.field_key, equals: e.target.value },
                            })}
                            placeholder="ex. delivery ou true"
                          />
                        </>
                      ) : null}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        ))}
      </div>

      {/* Politique de paiement Mobile Money */}
      <div className="space-y-3 rounded-xl border border-border bg-secondary/20 p-4">
        <div className="flex items-center gap-2 text-sm font-semibold">
          <CreditCard className="h-4 w-4 text-primary" />
          Paiement Mobile Money post-formulaire
        </div>
        <div className="grid gap-3 md:grid-cols-3">
          <label className="grid gap-1 text-sm md:col-span-2">
            <span>Politique de règlement</span>
            <select
              className={fieldClass}
              value={draft.payment_policy}
              onChange={(e) => setDraft((p) => ({ ...p, payment_policy: e.target.value as FormSchema["payment_policy"] }))}
            >
              {PAYMENT_POLICY_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>{opt.label}</option>
              ))}
            </select>
          </label>
          {draft.payment_policy === "fixed_deposit" ? (
            <label className="grid gap-1 text-sm">
              <span>Montant acompte (USD)</span>
              <input
                type="number"
                min="0"
                step="0.5"
                className={fieldClass}
                value={(draft.deposit_amount_cents / 100).toFixed(2)}
                onChange={(e) => setDraft((p) => ({ ...p, deposit_amount_cents: Math.round((Number(e.target.value) || 0) * 100) }))}
              />
            </label>
          ) : draft.payment_policy === "percent_deposit" ? (
            <label className="grid gap-1 text-sm">
              <span>Pourcentage d’acompte (%)</span>
              <input
                type="number"
                min="1"
                max="100"
                className={fieldClass}
                value={draft.deposit_percent}
                onChange={(e) => setDraft((p) => ({ ...p, deposit_percent: Number(e.target.value) || 0 }))}
              />
            </label>
          ) : null}
        </div>
        {draft.payment_policy !== "pay_at_establishment" ? (
          <div className="flex flex-wrap items-center gap-3 pt-1">
            <span className="text-xs text-muted-foreground">Opérateurs acceptés :</span>
            {MOBILE_MONEY_OPERATORS.map((op) => (
              <label key={op.id} className="inline-flex items-center gap-1.5 rounded-full border border-border bg-background px-2.5 py-1 text-xs">
                <input
                  type="checkbox"
                  checked={draft.mobile_money_operators.includes(op.id)}
                  onChange={() => toggleOperator(op.id)}
                />
                {op.label}
              </label>
            ))}
          </div>
        ) : null}
      </div>

      {/* Prévisualisation live */}
      {showPreview ? (
        <div className="space-y-4 rounded-2xl border-2 border-dashed border-primary/40 bg-background p-5">
          <div className="flex items-center justify-between">
            <div>
              <p className="text-xs font-medium uppercase tracking-wide text-primary">Aperçu mobile client</p>
              <h4 className="text-lg font-semibold">{draft.title}</h4>
              {draft.description ? <p className="text-sm text-muted-foreground">{draft.description}</p> : null}
            </div>
            <StatusPill value={draft.payment_policy === "pay_at_establishment" ? "Sans paiement requis" : "Mobile Money actif"} />
          </div>
          {draft.sections.map((section) => (
            <div key={section.id} className="space-y-2.5 rounded-xl border border-border p-3.5">
              <p className="text-sm font-semibold">{section.title}</p>
              <div className="grid gap-3 sm:grid-cols-2">
                {section.fields.filter((f) => f.enabled).map((f) => (
                  <label key={f.id} className="grid gap-1 text-xs font-medium">
                    <span>
                      {f.label} {f.required ? <span className="text-destructive">*</span> : null}
                    </span>
                    {f.type === "textarea" ? (
                      <textarea rows={2} disabled placeholder={f.placeholder} className={fieldClass} />
                    ) : f.type === "select" ? (
                      <select disabled className={fieldClass}>
                        <option>Sélectionner…</option>
                        {(f.options ?? []).map((opt) => <option key={opt}>{opt}</option>)}
                      </select>
                    ) : f.type === "checkbox" ? (
                      <span className="inline-flex items-center gap-2 text-xs text-muted-foreground">
                        <input type="checkbox" disabled /> Oui
                      </span>
                    ) : (
                      <input type={f.type === "multiselect" ? "text" : f.type} disabled placeholder={f.placeholder || (f.options ?? []).join(", ")} className={fieldClass} />
                    )}
                  </label>
                ))}
              </div>
            </div>
          ))}
        </div>
      ) : null}
    </Panel>
  );
}

function normalizeSchema(raw: FormSchema, businessId: string): FormSchema {
  return {
    id: raw.id,
    business_id: raw.business_id || businessId,
    scope: raw.scope || "business",
    offer_group: raw.offer_group || "",
    offer_id: raw.offer_id ?? null,
    title: raw.title || "Formulaire de demande",
    description: raw.description || "",
    sections: Array.isArray(raw.sections) ? raw.sections : [],
    payment_policy: raw.payment_policy || "pay_at_establishment",
    deposit_amount_cents: Number(raw.deposit_amount_cents ?? 0),
    deposit_percent: Number(raw.deposit_percent ?? 0),
    mobile_money_operators: Array.isArray(raw.mobile_money_operators) ? raw.mobile_money_operators : ["mpesa", "airtel_money", "orange_money"],
    enabled: raw.enabled !== false,
  };
}
