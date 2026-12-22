import { useEffect, useMemo, useState } from "react";
import {
  Camera,
  Check,
  ChevronLeft,
  ChevronRight,
  Eye,
  Plus,
  Settings2,
  Sliders,
  Sparkles,
  Star,
  Trash2,
  X,
} from "lucide-react";
import type {
  OfferAttributes,
  OfferOption,
  OfferOptionKind,
  OptionPricingMode,
} from "@nexora/protocol";
import { calculateBookingPrice } from "@nexora/protocol";
import {
  insertRow,
  signStoragePaths,
  updateRow,
  uploadOfferImageFile,
} from "../../lib/nexora/api";
import {
  ALL_AMENITY_LIST,
  Bath,
  BedDouble,
  Clock,
  Home,
  Maximize2,
  Users,
  extractAmenityKeys,
  getAmenityIcon,
} from "./amenity-icons";

export type OfferBuilderKind =
  | "room"
  | "space"
  | "apartment"
  | "menu_item"
  | "beauty_service";

export type EditableOfferRow = {
  id?: string;
  name?: string;
  category?: string;
  subcategory?: string;
  space_type?: string;
  property_type?: string;
  description?: string;
  image_path?: string | null;
  gallery_paths?: string[] | null;
  structured_attributes?: OfferAttributes | null;
  offer_options?: OfferOption[] | null;
  price_cents?: number;
  nightly_cents?: number;
  weekly_cents?: number;
  deposit_cents?: number;
  max_price_cents?: number | null;
  price_unit?: string;
  inventory?: number;
  capacity?: number;
  beds?: string;
  bedrooms?: number;
  bathrooms?: number;
  duration_minutes?: number;
  amenities?: string;
  conditions?: string;
  published?: boolean;
  available?: boolean;
  active?: boolean;
};

type OfferBuilderModalProps = {
  open: boolean;
  onClose: () => void;
  onSaved: () => void;
  businessId: string;
  businessName: string;
  kind: OfferBuilderKind;
  initial?: EditableOfferRow | null;
};

const KIND_META: Record<
  OfferBuilderKind,
  {
    table: string;
    titleCreate: string;
    titleEdit: string;
    defaultPriceUnit: string;
    ctaPreview: string;
  }
> = {
  room: {
    table: "room_types",
    titleCreate: "Nouvelle chambre / suite",
    titleEdit: "Modifier la chambre",
    defaultPriceUnit: "/ nuit",
    ctaPreview: "Réserver cette chambre",
  },
  space: {
    table: "hotel_spaces",
    titleCreate: "Nouvel espace / salle",
    titleEdit: "Modifier l’espace",
    defaultPriceUnit: "/ événement",
    ctaPreview: "Réserver cet espace",
  },
  apartment: {
    table: "listings",
    titleCreate: "Nouveau logement",
    titleEdit: "Modifier le logement",
    defaultPriceUnit: "/ nuit",
    ctaPreview: "Réserver ce logement",
  },
  menu_item: {
    table: "menu_items",
    titleCreate: "Nouveau plat / boisson",
    titleEdit: "Modifier le plat",
    defaultPriceUnit: "",
    ctaPreview: "Ajouter au panier",
  },
  beauty_service: {
    table: "beauty_services",
    titleCreate: "Nouvelle prestation",
    titleEdit: "Modifier la prestation",
    defaultPriceUnit: "",
    ctaPreview: "Choisir cette prestation",
  },
};

const OPTION_PRESETS: Record<OfferBuilderKind, Omit<OfferOption, "id">[]> = {
  room: [
    { name: "Petit déjeuner", kind: "extra", price_cents: 1500, pricing_mode: "per_guest_night", required: false, min_qty: 0, max_qty: 1, description: "+15 $ / personne / nuit" },
    { name: "Transfert aéroport", kind: "extra", price_cents: 3000, pricing_mode: "fixed", required: false, min_qty: 0, max_qty: 1, description: "Aller simple en véhicule climatisé" },
    { name: "Lit supplémentaire", kind: "extra", price_cents: 2000, pricing_mode: "per_night", required: false, min_qty: 0, max_qty: 2, description: "+20 $ / nuit" },
    { name: "Wi-Fi haut débit inclus", kind: "included", price_cents: 0, pricing_mode: "fixed", required: false, min_qty: 0, max_qty: 1 },
  ],
  space: [
    { name: "Sonorisation & micros", kind: "extra", price_cents: 8000, pricing_mode: "fixed", required: false, min_qty: 0, max_qty: 1 },
    { name: "Pause café / traiteur", kind: "extra", price_cents: 1200, pricing_mode: "per_guest", required: false, min_qty: 0, max_qty: 1 },
    { name: "Vidéoprojecteur & écran", kind: "included", price_cents: 0, pricing_mode: "fixed", required: false, min_qty: 0, max_qty: 1 },
  ],
  apartment: [
    { name: "Ménage quotidien", kind: "extra", price_cents: 2000, pricing_mode: "per_night", required: false, min_qty: 0, max_qty: 1 },
    { name: "Transfert aéroport", kind: "extra", price_cents: 3500, pricing_mode: "fixed", required: false, min_qty: 0, max_qty: 1 },
    { name: "Cuisine équipée & Wi-Fi", kind: "included", price_cents: 0, pricing_mode: "fixed", required: false, min_qty: 0, max_qty: 1 },
  ],
  menu_item: [
    { name: "Portion XL", kind: "variant", price_cents: 400, pricing_mode: "per_item", required: false, min_qty: 0, max_qty: 1 },
    { name: "Banane plantain (Alloco)", kind: "side", price_cents: 300, pricing_mode: "per_item", required: false, min_qty: 0, max_qty: 3 },
    { name: "Riz parfumé", kind: "side", price_cents: 250, pricing_mode: "per_item", required: false, min_qty: 0, max_qty: 3 },
    { name: "Sauce piment maison", kind: "extra", price_cents: 100, pricing_mode: "per_item", required: false, min_qty: 0, max_qty: 5 },
  ],
  beauty_service: [
    { name: "Soin nourrissant profond", kind: "extra", price_cents: 1500, pricing_mode: "fixed", required: false, min_qty: 0, max_qty: 1 },
    { name: "Finition vernis gel", kind: "extra", price_cents: 1000, pricing_mode: "fixed", required: false, min_qty: 0, max_qty: 1 },
    { name: "Déplacement à domicile", kind: "extra", price_cents: 2500, pricing_mode: "fixed", required: false, min_qty: 0, max_qty: 1 },
  ],
};

function formatDollars(cents: number) {
  const n = Math.round(cents) / 100;
  return Number.isInteger(n) ? `${n} $` : `${n.toFixed(2)} $`;
}

function priceModeSuffix(mode: OptionPricingMode) {
  switch (mode) {
    case "per_night":
      return "/ nuit";
    case "per_guest_night":
      return "/ pers. / nuit";
    case "per_guest":
      return "/ pers.";
    case "per_item":
      return "/ article";
    default:
      return "";
  }
}

export function OfferBuilderModal({
  open,
  onClose,
  onSaved,
  businessId,
  businessName,
  kind,
  initial,
}: OfferBuilderModalProps) {
  const meta = KIND_META[kind];
  const isEdit = Boolean(initial?.id);

  const [tab, setTab] = useState<"general" | "attributes" | "options" | "preview">("general");
  const [previewMode, setPreviewMode] = useState<"card" | "detail">("detail");
  const [previewImgIdx, setPreviewImgIdx] = useState(0);
  const [previewSelectedOpts, setPreviewSelectedOpts] = useState<string[]>([]);

  // A. General & gallery
  const [name, setName] = useState("");
  const [subCategory, setSubCategory] = useState("");
  const [description, setDescription] = useState("");
  const [priceUsd, setPriceUsd] = useState("0");
  const [weeklyUsd, setWeeklyUsd] = useState("0");
  const [depositUsd, setDepositUsd] = useState("0");
  const [priceUnit, setPriceUnit] = useState("day");
  const [isActive, setIsActive] = useState(true);
  const [galleryPaths, setGalleryPaths] = useState<string[]>([]);
  const [signedUrls, setSignedUrls] = useState<Record<string, string>>({});
  const [uploading, setUploading] = useState(false);

  // B. Structured attributes & amenities
  const [capacity, setCapacity] = useState("2");
  const [inventory, setInventory] = useState("1");
  const [beds, setBeds] = useState("1 lit double");
  const [bedrooms, setBedrooms] = useState("1");
  const [bathrooms, setBathrooms] = useState("1");
  const [roomsCount, setRoomsCount] = useState("2");
  const [surfaceM2, setSurfaceM2] = useState("30");
  const [durationMinutes, setDurationMinutes] = useState("45");
  const [viewLabel, setViewLabel] = useState("");
  const [selectedAmenities, setSelectedAmenities] = useState<string[]>([]);
  const [conditions, setConditions] = useState("");

  // C. Options
  const [options, setOptions] = useState<OfferOption[]>([]);
  const [newOptName, setNewOptName] = useState("");
  const [newOptKind, setNewOptKind] = useState<OfferOptionKind>("extra");
  const [newOptPrice, setNewOptPrice] = useState("15");
  const [newOptMode, setNewOptMode] = useState<OptionPricingMode>(
    kind === "room" ? "per_guest_night" : kind === "menu_item" ? "per_item" : "fixed",
  );
  const [newOptRequired, setNewOptRequired] = useState(false);
  const [newOptMax, setNewOptMax] = useState("1");
  const [newOptDesc, setNewOptDesc] = useState("");

  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    if (!open) return;
    setTab("general");
    setError("");
    setPreviewImgIdx(0);
    setPreviewSelectedOpts([]);

    const src = initial ?? {};
    setName(src.name ?? "");
    setDescription(src.description ?? "");

    if (kind === "room") setSubCategory(src.subcategory ?? "room");
    else if (kind === "space") setSubCategory(src.space_type ?? "event_hall");
    else if (kind === "apartment") setSubCategory(src.property_type ?? "apartment");
    else if (kind === "menu_item") setSubCategory(src.category ?? "Plats");
    else setSubCategory(src.category ?? "Soins");

    const baseCents = kind === "room" || kind === "apartment" ? (src.nightly_cents ?? 0) : (src.price_cents ?? 0);
    setPriceUsd(baseCents ? String(baseCents / 100) : "");
    setWeeklyUsd(src.weekly_cents ? String(src.weekly_cents / 100) : "0");
    setDepositUsd(src.deposit_cents ? String(src.deposit_cents / 100) : "0");
    setPriceUnit(src.price_unit ?? "day");

    const activeFlag = kind === "menu_item"
      ? (src.available ?? true)
      : kind === "beauty_service"
        ? (src.active ?? true)
        : (src.published ?? true);
    setIsActive(activeFlag);

    const paths: string[] = [];
    if (src.image_path) paths.push(src.image_path);
    if (Array.isArray(src.gallery_paths)) {
      for (const p of src.gallery_paths) {
        if (p && !paths.includes(p)) paths.push(p);
      }
    }
    setGalleryPaths(paths);
    if (paths.length > 0) {
      void signStoragePaths(paths).then((urls) => setSignedUrls(urls));
    } else {
      setSignedUrls({});
    }

    const attrs = (src.structured_attributes ?? {}) as OfferAttributes;
    setCapacity(String(src.capacity ?? 2));
    setInventory(String(src.inventory ?? 1));
    setBeds(src.beds ?? "1 lit double");
    setBedrooms(String(src.bedrooms ?? 1));
    setBathrooms(String(src.bathrooms ?? 1));
    setRoomsCount(String(attrs.rooms_count ?? ((src.bedrooms ?? 1) + 1)));
    setSurfaceM2(String(attrs.surface_m2 ?? (kind === "apartment" ? 65 : 30)));
    setDurationMinutes(String(src.duration_minutes ?? 45));
    setViewLabel(attrs.view ?? "");
    setSelectedAmenities(extractAmenityKeys(src.amenities, attrs));
    setConditions(src.conditions ?? "");
    setOptions(Array.isArray(src.offer_options) ? src.offer_options : []);
  }, [open, initial, kind]);

  const baseCentsNumeric = Math.max(0, Math.round((Number(priceUsd) || 0) * 100));

  const previewPricing = useMemo(() => {
    const selectedInputs = previewSelectedOpts.map((id) => ({ id, quantity: 1 }));
    return calculateBookingPrice({
      offer: {
        name: name || "Nouvelle offre",
        price_cents: baseCentsNumeric,
        price_unit: kind === "room" || kind === "apartment" ? "night" : kind === "space" ? priceUnit : "item",
        offer_options: options,
      },
      nights: kind === "room" || kind === "apartment" ? 2 : 1,
      guests: kind === "room" || kind === "apartment" ? Math.min(2, Math.max(1, Number(capacity) || 2)) : 1,
      quantity: 1,
      selectedOptions: selectedInputs,
    });
  }, [name, baseCentsNumeric, kind, priceUnit, capacity, options, previewSelectedOpts]);

  if (!open) return null;

  async function handleFilesUpload(files: FileList | null) {
    if (!files || files.length === 0) return;
    setUploading(true);
    setError("");
    try {
      const addedPaths: string[] = [];
      const addedUrls: Record<string, string> = {};
      for (const file of Array.from(files)) {
        const res = await uploadOfferImageFile(businessId, file);
        addedPaths.push(res.path);
        if (res.signedUrl) addedUrls[res.path] = res.signedUrl;
      }
      setGalleryPaths((prev) => [...prev, ...addedPaths]);
      setSignedUrls((prev) => ({ ...prev, ...addedUrls }));
    } catch (e) {
      setError(e instanceof Error ? e.message : "Erreur lors de l’envoi des photos.");
    } finally {
      setUploading(false);
    }
  }

  function makeCover(index: number) {
    setGalleryPaths((prev) => {
      if (index <= 0 || index >= prev.length) return prev;
      const copy = [...prev];
      const chosen = copy[index];
      if (!chosen) return prev;
      copy.splice(index, 1);
      return [chosen, ...copy];
    });
    setPreviewImgIdx(0);
  }

  function removePhoto(index: number) {
    setGalleryPaths((prev) => prev.filter((_, i) => i !== index));
    setPreviewImgIdx(0);
  }

  function toggleAmenity(key: string) {
    setSelectedAmenities((prev) =>
      prev.includes(key) ? prev.filter((item) => item !== key) : [...prev, key],
    );
  }

  function addOptionFromForm() {
    const trimmed = newOptName.trim();
    if (!trimmed) return;
    const item: OfferOption = {
      id: `opt_${crypto.randomUUID().slice(0, 8)}`,
      name: trimmed,
      kind: newOptKind,
      price_cents: newOptKind === "included" ? 0 : Math.max(0, Math.round((Number(newOptPrice) || 0) * 100)),
      pricing_mode: newOptMode,
      required: newOptRequired,
      min_qty: newOptRequired ? 1 : 0,
      max_qty: Math.max(1, Number(newOptMax) || 1),
      ...(newOptDesc.trim() ? { description: newOptDesc.trim() } : {}),
    };
    setOptions((prev) => [...prev, item]);
    setNewOptName("");
    setNewOptDesc("");
  }

  function addPresetOption(preset: Omit<OfferOption, "id">) {
    if (options.some((o) => o.name.toLowerCase() === preset.name.toLowerCase())) return;
    setOptions((prev) => [
      ...prev,
      { ...preset, id: `opt_${crypto.randomUUID().slice(0, 8)}` },
    ]);
  }

  function removeOption(id: string) {
    setOptions((prev) => prev.filter((o) => o.id !== id));
    setPreviewSelectedOpts((prev) => prev.filter((x) => x !== id));
  }

  async function handleSave() {
    if (!name.trim()) {
      setError("Veuillez renseigner le nom de l’offre.");
      setTab("general");
      return;
    }
    setSaving(true);
    setError("");
    try {
      const coverPath = galleryPaths[0] ?? null;
      const amenitiesLabels = selectedAmenities.map((k) => getAmenityIcon(k).label).join(", ");
      const structured: OfferAttributes = {
        has_ac: selectedAmenities.includes("ac"),
        has_wifi: selectedAmenities.includes("wifi"),
        has_pool: selectedAmenities.includes("pool"),
        has_breakfast: selectedAmenities.includes("breakfast"),
        has_kitchen: selectedAmenities.includes("kitchen"),
        has_parking: selectedAmenities.includes("parking"),
        has_balcony: selectedAmenities.includes("balcony"),
        has_tv: selectedAmenities.includes("tv"),
        has_generator: selectedAmenities.includes("generator"),
        has_security: selectedAmenities.includes("security"),
        ...(Number(surfaceM2) > 0 && (kind === "room" || kind === "apartment" || kind === "space")
          ? { surface_m2: Number(surfaceM2) }
          : {}),
        ...(viewLabel.trim() ? { view: viewLabel.trim() } : {}),
        ...(kind === "apartment" ? { rooms_count: Number(roomsCount) || 2 } : {}),
      };

      let payload: Record<string, unknown> = {};
      if (kind === "room") {
        payload = {
          business_id: businessId,
          name: name.trim(),
          subcategory: subCategory || "room",
          description: description.trim(),
          image_path: coverPath,
          gallery_paths: galleryPaths,
          structured_attributes: structured,
          offer_options: options,
          nightly_cents: baseCentsNumeric,
          inventory: Math.max(1, Number(inventory) || 1),
          capacity: Math.max(1, Number(capacity) || 2),
          beds: beds.trim(),
          amenities: amenitiesLabels,
          conditions: conditions.trim(),
          published: isActive,
        };
      } else if (kind === "space") {
        payload = {
          business_id: businessId,
          name: name.trim(),
          space_type: subCategory || "event_hall",
          description: description.trim(),
          image_path: coverPath,
          gallery_paths: galleryPaths,
          structured_attributes: structured,
          offer_options: options,
          price_cents: baseCentsNumeric,
          price_unit: priceUnit || "day",
          capacity: Math.max(1, Number(capacity) || 50),
          amenities: amenitiesLabels,
          conditions: conditions.trim(),
          published: isActive,
        };
      } else if (kind === "apartment") {
        payload = {
          business_id: businessId,
          name: name.trim(),
          property_type: subCategory || "apartment",
          description: description.trim(),
          image_path: coverPath,
          gallery_paths: galleryPaths,
          structured_attributes: structured,
          offer_options: options,
          bedrooms: Math.max(0, Number(bedrooms) || 1),
          bathrooms: Math.max(1, Number(bathrooms) || 1),
          capacity: Math.max(1, Number(capacity) || 2),
          nightly_cents: baseCentsNumeric,
          weekly_cents: Math.max(0, Math.round((Number(weeklyUsd) || 0) * 100)),
          deposit_cents: Math.max(0, Math.round((Number(depositUsd) || 0) * 100)),
          amenities: amenitiesLabels,
          conditions: conditions.trim(),
          published: isActive,
        };
      } else if (kind === "menu_item") {
        payload = {
          business_id: businessId,
          name: name.trim(),
          category: subCategory.trim() || "Plats",
          description: description.trim(),
          image_path: coverPath,
          gallery_paths: galleryPaths,
          structured_attributes: structured,
          offer_options: options,
          price_cents: baseCentsNumeric,
          available: isActive,
        };
      } else {
        payload = {
          business_id: businessId,
          name: name.trim(),
          category: subCategory.trim() || "Soins",
          description: description.trim(),
          image_path: coverPath,
          gallery_paths: galleryPaths,
          structured_attributes: structured,
          offer_options: options,
          duration_minutes: Math.max(5, Number(durationMinutes) || 45),
          price_cents: baseCentsNumeric,
          active: isActive,
        };
      }

      if (isEdit && initial?.id) {
        const { business_id: _b, ...updatePayload } = payload;
        await updateRow(meta.table, initial.id, updatePayload);
      } else {
        await insertRow(meta.table, payload);
      }
      onSaved();
      onClose();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Enregistrement impossible.");
    } finally {
      setSaving(false);
    }
  }

  const currentPreviewImg = galleryPaths[previewImgIdx] ? signedUrls[galleryPaths[previewImgIdx]] : "";

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-3 sm:p-6 backdrop-blur-xs">
      <div className="flex max-h-[94vh] w-full max-w-6xl flex-col overflow-hidden rounded-3xl bg-[#F6F3EC] shadow-2xl border border-black/10">
        {/* Top bar */}
        <div className="flex items-center justify-between gap-4 bg-[#0E1B16] px-6 py-4 text-white">
          <div>
            <p className="text-xs font-semibold uppercase tracking-widest text-emerald-300">
              Studio d’offres NEXORA
            </p>
            <h2 className="text-lg font-bold tracking-tight">
              {isEdit ? meta.titleEdit : meta.titleCreate}
              {name.trim() ? ` — ${name.trim()}` : ""}
            </h2>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleSave}
              disabled={saving}
              className="rounded-xl bg-[#0D7A5F] px-4 py-2 text-sm font-semibold text-white hover:bg-[#0B6B52] disabled:opacity-50"
            >
              {saving ? "Enregistrement..." : isEdit ? "Enregistrer" : "Publier l’offre"}
            </button>
            <button
              type="button"
              onClick={onClose}
              className="rounded-xl bg-white/10 p-2 text-white/80 hover:bg-white/20"
              aria-label="Fermer"
            >
              <X className="h-5 w-5" />
            </button>
          </div>
        </div>

        {/* Tabs */}
        <div className="flex flex-wrap items-center gap-2 border-b border-black/10 bg-white px-6 py-3">
          {[
            { id: "general", label: "A. Général & Photos", Icon: Camera },
            { id: "attributes", label: "B. Caractéristiques & Équipements", Icon: Sliders },
            { id: "options", label: `C. Options & Variantes (${options.length})`, Icon: Settings2 },
            { id: "preview", label: "D. Aperçu Client Mobile", Icon: Eye },
          ].map(({ id, label, Icon }) => (
            <button
              key={id}
              type="button"
              onClick={() => setTab(id as typeof tab)}
              className={`inline-flex items-center gap-2 rounded-xl px-3.5 py-2 text-xs font-semibold transition ${
                tab === id
                  ? "bg-[#0B6B52] text-white shadow-xs"
                  : "bg-[#F6F3EC] text-[#1A2621] hover:bg-[#E2F1EC]"
              }`}
            >
              <Icon className="h-3.5 w-3.5" />
              {label}
            </button>
          ))}
        </div>

        {error && (
          <div className="mx-6 mt-3 rounded-xl border border-red-200 bg-red-50 px-4 py-2.5 text-sm font-medium text-red-700">
            {error}
          </div>
        )}

        {/* Body: split editor + live mobile phone preview on desktop */}
        <div className="grid flex-1 gap-6 overflow-y-auto p-6 lg:grid-cols-[1.25fr_0.85fr]">
          {/* LEFT: Form steps */}
          <div className={`space-y-5 ${tab === "preview" ? "hidden lg:block" : ""}`}>
            {tab === "general" && (
              <div className="space-y-5 rounded-2xl bg-white p-5 shadow-xs border border-black/5">
                <div className="grid gap-4 sm:grid-cols-2">
                  <div>
                    <label className="text-xs font-semibold text-neutral-700">Nom de l’offre *</label>
                    <input
                      value={name}
                      onChange={(e) => setName(e.target.value)}
                      placeholder={
                        kind === "room"
                          ? "Ex. Chambre Deluxe Vue Ville"
                          : kind === "apartment"
                            ? "Ex. Appartement 2 Chambres Gombe"
                            : kind === "menu_item"
                              ? "Ex. Poulet Mayo Grillé"
                              : kind === "beauty_service"
                                ? "Ex. Tresses Bohèmes + Soin"
                                : "Ex. Salle de Conférence Panorama"
                      }
                      className="mt-1 w-full rounded-xl border border-neutral-200 bg-[#FAF8F4] px-3.5 py-2.5 text-sm outline-none focus:border-[#0B6B52]"
                    />
                  </div>
                  <div>
                    <label className="text-xs font-semibold text-neutral-700">Catégorie / Type</label>
                    {kind === "room" ? (
                      <select
                        value={subCategory}
                        onChange={(e) => setSubCategory(e.target.value)}
                        className="mt-1 w-full rounded-xl border border-neutral-200 bg-[#FAF8F4] px-3.5 py-2.5 text-sm"
                      >
                        <option value="room">Chambre</option>
                        <option value="suite">Suite</option>
                      </select>
                    ) : kind === "apartment" ? (
                      <select
                        value={subCategory}
                        onChange={(e) => setSubCategory(e.target.value)}
                        className="mt-1 w-full rounded-xl border border-neutral-200 bg-[#FAF8F4] px-3.5 py-2.5 text-sm"
                      >
                        <option value="studio">Studio</option>
                        <option value="apartment">Appartement</option>
                        <option value="villa">Villa</option>
                      </select>
                    ) : kind === "space" ? (
                      <select
                        value={subCategory}
                        onChange={(e) => setSubCategory(e.target.value)}
                        className="mt-1 w-full rounded-xl border border-neutral-200 bg-[#FAF8F4] px-3.5 py-2.5 text-sm"
                      >
                        <option value="event_hall">Salle de fête / réception</option>
                        <option value="meeting_room">Salle de réunion / conférence</option>
                        <option value="garden">Jardin / Terrasse</option>
                        <option value="pool">Espace piscine / Lounge</option>
                      </select>
                    ) : (
                      <input
                        value={subCategory}
                        onChange={(e) => setSubCategory(e.target.value)}
                        placeholder={kind === "menu_item" ? "Entrées, Plats, Grillades, Boissons..." : "Coiffure, Onglerie, Soins..."}
                        className="mt-1 w-full rounded-xl border border-neutral-200 bg-[#FAF8F4] px-3.5 py-2.5 text-sm"
                      />
                    )}
                  </div>
                </div>

                <div>
                  <label className="text-xs font-semibold text-neutral-700">Description commerciale</label>
                  <textarea
                    rows={3}
                    value={description}
                    onChange={(e) => setDescription(e.target.value)}
                    placeholder="Décrivez l’expérience, l’ambiance, ce qui distingue cette offre..."
                    className="mt-1 w-full rounded-xl border border-neutral-200 bg-[#FAF8F4] px-3.5 py-2.5 text-sm outline-none focus:border-[#0B6B52]"
                  />
                </div>

                <div className="grid gap-4 sm:grid-cols-3">
                  <div>
                    <label className="text-xs font-semibold text-neutral-700">
                      Prix ($) {meta.defaultPriceUnit}
                    </label>
                    <input
                      type="number"
                      min="0"
                      step="0.5"
                      value={priceUsd}
                      onChange={(e) => setPriceUsd(e.target.value)}
                      className="mt-1 w-full rounded-xl border border-neutral-200 bg-[#FAF8F4] px-3.5 py-2.5 text-sm font-semibold"
                    />
                  </div>
                  {kind === "space" && (
                    <div>
                      <label className="text-xs font-semibold text-neutral-700">Unité de facturation</label>
                      <select
                        value={priceUnit}
                        onChange={(e) => setPriceUnit(e.target.value)}
                        className="mt-1 w-full rounded-xl border border-neutral-200 bg-[#FAF8F4] px-3.5 py-2.5 text-sm"
                      >
                        <option value="day">Par journée</option>
                        <option value="hour">Par heure</option>
                        <option value="event">Par événement</option>
                      </select>
                    </div>
                  )}
                  {kind === "apartment" && (
                    <>
                      <div>
                        <label className="text-xs font-semibold text-neutral-700">Tarif semaine ($)</label>
                        <input
                          type="number"
                          min="0"
                          value={weeklyUsd}
                          onChange={(e) => setWeeklyUsd(e.target.value)}
                          className="mt-1 w-full rounded-xl border border-neutral-200 bg-[#FAF8F4] px-3.5 py-2.5 text-sm"
                        />
                      </div>
                      <div>
                        <label className="text-xs font-semibold text-neutral-700">Caution ($)</label>
                        <input
                          type="number"
                          min="0"
                          value={depositUsd}
                          onChange={(e) => setDepositUsd(e.target.value)}
                          className="mt-1 w-full rounded-xl border border-neutral-200 bg-[#FAF8F4] px-3.5 py-2.5 text-sm"
                        />
                      </div>
                    </>
                  )}
                  {kind === "beauty_service" && (
                    <div>
                      <label className="text-xs font-semibold text-neutral-700">Durée (minutes)</label>
                      <input
                        type="number"
                        min="5"
                        step="5"
                        value={durationMinutes}
                        onChange={(e) => setDurationMinutes(e.target.value)}
                        className="mt-1 w-full rounded-xl border border-neutral-200 bg-[#FAF8F4] px-3.5 py-2.5 text-sm"
                      />
                    </div>
                  )}
                  <div className="flex items-end">
                    <label className="flex w-full cursor-pointer items-center justify-between rounded-xl border border-neutral-200 bg-[#FAF8F4] px-3.5 py-2.5 text-sm font-medium">
                      <span>Offre disponible</span>
                      <input
                        type="checkbox"
                        checked={isActive}
                        onChange={(e) => setIsActive(e.target.checked)}
                        className="h-4 w-4 accent-[#0B6B52]"
                      />
                    </label>
                  </div>
                </div>

                {/* Multi-image gallery */}
                <div>
                  <div className="flex items-center justify-between">
                    <label className="text-xs font-semibold text-neutral-700">
                      Galerie d’images ({galleryPaths.length})
                    </label>
                    <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl bg-[#E2F1EC] px-3 py-1.5 text-xs font-semibold text-[#0B6B52] hover:bg-[#cde6dd]">
                      <Plus className="h-3.5 w-3.5" />
                      {uploading ? "Envoi..." : "Ajouter des photos"}
                      <input
                        type="file"
                        accept="image/*"
                        multiple
                        className="hidden"
                        onChange={(e) => void handleFilesUpload(e.target.files)}
                        disabled={uploading}
                      />
                    </label>
                  </div>

                  {galleryPaths.length === 0 ? (
                    <div className="mt-2 flex flex-col items-center justify-center rounded-2xl border-2 border-dashed border-neutral-200 bg-[#FAF8F4] py-8 text-center">
                      <Camera className="h-7 w-7 text-neutral-400" />
                      <p className="mt-2 text-xs font-medium text-neutral-600">
                        Ajoutez 1 à 6 photos haute qualité pour le catalogue & carrousel WhatsApp.
                      </p>
                    </div>
                  ) : (
                    <div className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-3">
                      {galleryPaths.map((p, idx) => (
                        <div key={p} className="group relative overflow-hidden rounded-xl border border-neutral-200 bg-neutral-100 aspect-[4/3]">
                          {signedUrls[p] ? (
                            <img src={signedUrls[p]} alt="" className="h-full w-full object-cover" />
                          ) : (
                            <div className="flex h-full items-center justify-center text-xs text-neutral-400">Image</div>
                          )}
                          {idx === 0 && (
                            <span className="absolute left-2 top-2 inline-flex items-center gap-1 rounded-full bg-[#0B6B52] px-2 py-0.5 text-[10px] font-bold text-white">
                              <Star className="h-2.5 w-2.5" /> Couverture
                            </span>
                          )}
                          <div className="absolute inset-x-0 bottom-0 flex items-center justify-between bg-gradient-to-t from-black/70 to-transparent p-2 opacity-100 sm:opacity-0 sm:group-hover:opacity-100 transition">
                            {idx > 0 ? (
                              <button
                                type="button"
                                onClick={() => makeCover(idx)}
                                className="rounded-lg bg-white/90 px-2 py-1 text-[10px] font-semibold text-neutral-900"
                              >
                                Mettre en 1re
                              </button>
                            ) : (
                              <span />
                            )}
                            <button
                              type="button"
                              onClick={() => removePhoto(idx)}
                              className="rounded-lg bg-red-600 p-1 text-white"
                              title="Supprimer"
                            >
                              <Trash2 className="h-3 w-3" />
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            )}

            {tab === "attributes" && (
              <div className="space-y-5 rounded-2xl bg-white p-5 shadow-xs border border-black/5">
                <h3 className="text-sm font-bold text-[#0E1B16]">Attributs structurés</h3>
                <div className="grid gap-4 sm:grid-cols-3">
                  {(kind === "room" || kind === "apartment" || kind === "space") && (
                    <>
                      <div>
                        <label className="text-xs font-semibold text-neutral-700">Capacité (pers.)</label>
                        <input
                          type="number"
                          min="1"
                          value={capacity}
                          onChange={(e) => setCapacity(e.target.value)}
                          className="mt-1 w-full rounded-xl border border-neutral-200 bg-[#FAF8F4] px-3.5 py-2 text-sm"
                        />
                      </div>
                      <div>
                        <label className="text-xs font-semibold text-neutral-700">Surface (m²)</label>
                        <input
                          type="number"
                          min="0"
                          value={surfaceM2}
                          onChange={(e) => setSurfaceM2(e.target.value)}
                          className="mt-1 w-full rounded-xl border border-neutral-200 bg-[#FAF8F4] px-3.5 py-2 text-sm"
                        />
                      </div>
                      <div>
                        <label className="text-xs font-semibold text-neutral-700">Vue / Emplacement</label>
                        <input
                          value={viewLabel}
                          onChange={(e) => setViewLabel(e.target.value)}
                          placeholder="Ex. Vue ville, Vue fleuve"
                          className="mt-1 w-full rounded-xl border border-neutral-200 bg-[#FAF8F4] px-3.5 py-2 text-sm"
                        />
                      </div>
                    </>
                  )}
                  {kind === "room" && (
                    <>
                      <div>
                        <label className="text-xs font-semibold text-neutral-700">Unités disponibles</label>
                        <input
                          type="number"
                          min="1"
                          value={inventory}
                          onChange={(e) => setInventory(e.target.value)}
                          className="mt-1 w-full rounded-xl border border-neutral-200 bg-[#FAF8F4] px-3.5 py-2 text-sm"
                        />
                      </div>
                      <div className="sm:col-span-2">
                        <label className="text-xs font-semibold text-neutral-700">Literie</label>
                        <input
                          value={beds}
                          onChange={(e) => setBeds(e.target.value)}
                          placeholder="Ex. 1 lit King Size"
                          className="mt-1 w-full rounded-xl border border-neutral-200 bg-[#FAF8F4] px-3.5 py-2 text-sm"
                        />
                      </div>
                    </>
                  )}
                  {kind === "apartment" && (
                    <>
                      <div>
                        <label className="text-xs font-semibold text-neutral-700">Nombre de pièces</label>
                        <input
                          type="number"
                          min="1"
                          value={roomsCount}
                          onChange={(e) => setRoomsCount(e.target.value)}
                          className="mt-1 w-full rounded-xl border border-neutral-200 bg-[#FAF8F4] px-3.5 py-2 text-sm"
                        />
                      </div>
                      <div>
                        <label className="text-xs font-semibold text-neutral-700">Chambres</label>
                        <input
                          type="number"
                          min="0"
                          value={bedrooms}
                          onChange={(e) => setBedrooms(e.target.value)}
                          className="mt-1 w-full rounded-xl border border-neutral-200 bg-[#FAF8F4] px-3.5 py-2 text-sm"
                        />
                      </div>
                      <div>
                        <label className="text-xs font-semibold text-neutral-700">Salles de bain</label>
                        <input
                          type="number"
                          min="1"
                          value={bathrooms}
                          onChange={(e) => setBathrooms(e.target.value)}
                          className="mt-1 w-full rounded-xl border border-neutral-200 bg-[#FAF8F4] px-3.5 py-2 text-sm"
                        />
                      </div>
                    </>
                  )}
                </div>

                {(kind === "room" || kind === "apartment" || kind === "space") && (
                  <div>
                    <label className="text-xs font-semibold text-neutral-700">
                      Équipements & Services inclus (avec icônes côté client)
                    </label>
                    <div className="mt-2.5 grid grid-cols-2 gap-2 sm:grid-cols-3">
                      {ALL_AMENITY_LIST.map(({ key, label, Icon }) => {
                        const checked = selectedAmenities.includes(key);
                        return (
                          <button
                            key={key}
                            type="button"
                            onClick={() => toggleAmenity(key)}
                            className={`flex items-center gap-2 rounded-xl border px-3 py-2.5 text-left text-xs font-semibold transition ${
                              checked
                                ? "border-[#0B6B52] bg-[#E2F1EC] text-[#0B6B52]"
                                : "border-neutral-200 bg-[#FAF8F4] text-neutral-700 hover:border-neutral-300"
                            }`}
                          >
                            <Icon className="h-4 w-4 shrink-0" />
                            <span className="truncate">{label}</span>
                            {checked && <Check className="ml-auto h-3.5 w-3.5 shrink-0" />}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}

                <div>
                  <label className="text-xs font-semibold text-neutral-700">Conditions particulières</label>
                  <textarea
                    rows={2}
                    value={conditions}
                    onChange={(e) => setConditions(e.target.value)}
                    placeholder="Ex. Check-in 14h, check-out 12h, annulation gratuite 24h avant..."
                    className="mt-1 w-full rounded-xl border border-neutral-200 bg-[#FAF8F4] px-3.5 py-2 text-sm"
                  />
                </div>
              </div>
            )}

            {tab === "options" && (
              <div className="space-y-5 rounded-2xl bg-white p-5 shadow-xs border border-black/5">
                <div>
                  <p className="text-xs font-semibold text-neutral-600">
                    Ajouts rapides pour ce métier :
                  </p>
                  <div className="mt-2 flex flex-wrap gap-2">
                    {OPTION_PRESETS[kind].map((preset) => (
                      <button
                        key={preset.name}
                        type="button"
                        onClick={() => addPresetOption(preset)}
                        className="inline-flex items-center gap-1 rounded-full bg-[#E2F1EC] px-3 py-1.5 text-xs font-semibold text-[#0B6B52] hover:bg-[#cde6dd]"
                      >
                        <Plus className="h-3 w-3" />
                        {preset.name}
                        {preset.price_cents > 0 ? ` (+${formatDollars(preset.price_cents)})` : " (Inclus)"}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Custom option creator */}
                <div className="rounded-2xl border border-neutral-200 bg-[#FAF8F4] p-4 space-y-3">
                  <p className="text-xs font-bold uppercase tracking-wider text-neutral-500">
                    Ajouter une option, variante ou supplément
                  </p>
                  <div className="grid gap-3 sm:grid-cols-2">
                    <input
                      value={newOptName}
                      onChange={(e) => setNewOptName(e.target.value)}
                      placeholder="Nom (ex. Petit déjeuner, Portion L, Alloco...)"
                      className="rounded-xl border border-neutral-200 bg-white px-3 py-2 text-sm"
                    />
                    <select
                      value={newOptKind}
                      onChange={(e) => setNewOptKind(e.target.value as OfferOptionKind)}
                      className="rounded-xl border border-neutral-200 bg-white px-3 py-2 text-sm"
                    >
                      <option value="extra">Option payante / Supplément</option>
                      <option value="included">Option incluse (gratuite)</option>
                      <option value="variant">Variante / Taille</option>
                      <option value="side">Accompagnement</option>
                    </select>
                  </div>
                  <div className="grid gap-3 sm:grid-cols-3">
                    <input
                      type="number"
                      min="0"
                      step="0.5"
                      disabled={newOptKind === "included"}
                      value={newOptKind === "included" ? "0" : newOptPrice}
                      onChange={(e) => setNewOptPrice(e.target.value)}
                      placeholder="Prix ($)"
                      className="rounded-xl border border-neutral-200 bg-white px-3 py-2 text-sm disabled:opacity-50"
                    />
                    <select
                      value={newOptMode}
                      onChange={(e) => setNewOptMode(e.target.value as OptionPricingMode)}
                      className="rounded-xl border border-neutral-200 bg-white px-3 py-2 text-sm"
                    >
                      <option value="fixed">Prix fixe</option>
                      <option value="per_night">Par nuit</option>
                      <option value="per_guest_night">Par personne & par nuit</option>
                      <option value="per_guest">Par personne</option>
                      <option value="per_item">Par article</option>
                    </select>
                    <input
                      type="number"
                      min="1"
                      max="20"
                      value={newOptMax}
                      onChange={(e) => setNewOptMax(e.target.value)}
                      placeholder="Qté max"
                      className="rounded-xl border border-neutral-200 bg-white px-3 py-2 text-sm"
                    />
                  </div>
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <label className="inline-flex items-center gap-2 text-xs font-medium text-neutral-700">
                      <input
                        type="checkbox"
                        checked={newOptRequired}
                        onChange={(e) => setNewOptRequired(e.target.checked)}
                        className="accent-[#0B6B52]"
                      />
                      Choix obligatoire
                    </label>
                    <button
                      type="button"
                      onClick={addOptionFromForm}
                      className="inline-flex items-center gap-1.5 rounded-xl bg-[#0B6B52] px-4 py-2 text-xs font-semibold text-white hover:bg-[#095944]"
                    >
                      <Plus className="h-3.5 w-3.5" /> Ajouter l’option
                    </button>
                  </div>
                </div>

                {/* Current options list */}
                {options.length === 0 ? (
                  <p className="text-center text-xs text-neutral-500 py-4">
                    Aucune option configurée pour le moment.
                  </p>
                ) : (
                  <div className="space-y-2">
                    {options.map((opt) => (
                      <div
                        key={opt.id}
                        className="flex items-center justify-between gap-3 rounded-xl border border-neutral-200 bg-[#FAF8F4] px-3.5 py-2.5"
                      >
                        <div>
                          <div className="flex items-center gap-2">
                            <span className="text-sm font-semibold text-[#0E1B16]">{opt.name}</span>
                            <span className="rounded-full bg-white px-2 py-0.5 text-[10px] font-bold uppercase text-[#0B6B52] border border-[#0B6B52]/20">
                              {opt.kind === "included"
                                ? "Inclus"
                                : opt.kind === "variant"
                                  ? "Variante"
                                  : opt.kind === "side"
                                    ? "Accompagnement"
                                    : "Extra"}
                            </span>
                            {opt.required && (
                              <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-bold text-amber-800">
                                Obligatoire
                              </span>
                            )}
                          </div>
                          <p className="text-xs text-neutral-500">
                            {opt.price_cents > 0
                              ? `+${formatDollars(opt.price_cents)} ${priceModeSuffix(opt.pricing_mode)}`
                              : "Inclus sans supplément"}
                            {(opt.max_qty ?? 1) > 1 ? ` · max ${opt.max_qty}` : ""}
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={() => removeOption(opt.id)}
                          className="rounded-lg p-1.5 text-neutral-400 hover:bg-red-50 hover:text-red-600"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>

          {/* RIGHT: Live Mobile Client Preview (always visible on desktop, main view on Preview tab) */}
          <div className={`${tab === "preview" ? "block" : "hidden lg:block"}`}>
            <div className="sticky top-0 flex flex-col items-center">
              <div className="mb-3 flex items-center gap-2 rounded-full bg-white p-1 shadow-xs border border-black/5">
                <button
                  type="button"
                  onClick={() => setPreviewMode("card")}
                  className={`rounded-full px-3 py-1 text-xs font-semibold ${
                    previewMode === "card" ? "bg-[#0B6B52] text-white" : "text-neutral-600"
                  }`}
                >
                  Carte Catalogue
                </button>
                <button
                  type="button"
                  onClick={() => setPreviewMode("detail")}
                  className={`rounded-full px-3 py-1 text-xs font-semibold ${
                    previewMode === "detail" ? "bg-[#0B6B52] text-white" : "text-neutral-600"
                  }`}
                >
                  Fiche Détaillée
                </button>
              </div>

              {/* Phone frame */}
              <div className="w-full max-w-[330px] overflow-hidden rounded-[34px] border-[7px] border-[#0E1B16] bg-[#F6F3EC] shadow-xl">
                {/* Phone notch bar */}
                <div className="flex items-center justify-between bg-[#0E1B16] px-5 py-2 text-[10px] font-semibold text-white/80">
                  <span>NEXORA</span>
                  <span className="truncate max-w-[160px] text-emerald-300">{businessName}</span>
                </div>

                {previewMode === "card" ? (
                  <div className="p-4 space-y-3">
                    <div className="overflow-hidden rounded-2xl bg-white shadow-sm border border-black/5">
                      <div className="relative aspect-[4/3] bg-neutral-200">
                        {currentPreviewImg ? (
                          <img src={currentPreviewImg} alt="" className="h-full w-full object-cover" />
                        ) : (
                          <div className="flex h-full items-center justify-center text-xs text-neutral-500">
                            Aperçu photo
                          </div>
                        )}
                        <span className="absolute right-2 top-2 rounded-full bg-white/95 px-2.5 py-1 text-xs font-bold text-[#0B6B52] shadow-xs">
                          {formatDollars(baseCentsNumeric)} {meta.defaultPriceUnit}
                        </span>
                      </div>
                      <div className="p-3.5">
                        <p className="text-sm font-bold text-[#0E1B16]">{name || "Nom de votre offre"}</p>
                        <p className="mt-0.5 line-clamp-2 text-xs text-neutral-500">
                          {description || "Votre description apparaîtra ici avec une hiérarchie claire."}
                        </p>
                      </div>
                    </div>

                    {selectedAmenities.length > 0 && (
                      <div className="grid grid-cols-3 gap-2">
                        {selectedAmenities.slice(0, 6).map((k) => {
                          const { label, Icon } = getAmenityIcon(k);
                          return (
                            <div key={k} className="flex flex-col items-center rounded-xl bg-white p-2 text-center border border-black/5">
                              <Icon className="h-4 w-4 text-[#0B6B52]" />
                              <span className="mt-1 text-[10px] font-medium text-neutral-700 leading-tight">{label}</span>
                            </div>
                          );
                        })}
                      </div>
                    )}

                    <div className="rounded-xl bg-[#0B6B52] py-2.5 text-center text-xs font-bold text-white">
                      {meta.ctaPreview} →
                    </div>
                  </div>
                ) : (
                  <div className="max-h-[470px] overflow-y-auto pb-4">
                    {/* Hero gallery */}
                    <div className="relative aspect-[16/11] bg-neutral-200">
                      {currentPreviewImg ? (
                        <img src={currentPreviewImg} alt="" className="h-full w-full object-cover" />
                      ) : (
                        <div className="flex h-full items-center justify-center text-xs text-neutral-500">
                          Ajoutez une photo pour l’aperçu
                        </div>
                      )}
                      {galleryPaths.length > 1 && (
                        <>
                          <button
                            type="button"
                            onClick={() => setPreviewImgIdx((i) => (i - 1 + galleryPaths.length) % galleryPaths.length)}
                            className="absolute left-2 top-1/2 -translate-y-1/2 rounded-full bg-black/50 p-1 text-white"
                          >
                            <ChevronLeft className="h-4 w-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() => setPreviewImgIdx((i) => (i + 1) % galleryPaths.length)}
                            className="absolute right-2 top-1/2 -translate-y-1/2 rounded-full bg-black/50 p-1 text-white"
                          >
                            <ChevronRight className="h-4 w-4" />
                          </button>
                        </>
                      )}
                    </div>

                    <div className="p-4 space-y-3">
                      <div>
                        <div className="flex items-start justify-between gap-2">
                          <h4 className="text-sm font-bold text-[#0E1B16]">{name || "Nom de votre offre"}</h4>
                          <span className="shrink-0 text-sm font-extrabold text-[#0B6B52]">
                            {formatDollars(baseCentsNumeric)}
                          </span>
                        </div>
                        <p className="text-[11px] text-neutral-500">
                          {[
                            viewLabel,
                            Number(surfaceM2) > 0 && (kind === "room" || kind === "apartment") ? `${surfaceM2} m²` : "",
                            kind === "beauty_service" ? `${durationMinutes} min` : "",
                          ]
                            .filter(Boolean)
                            .join(" • ") || meta.defaultPriceUnit}
                        </p>
                      </div>

                      {/* Key metrics */}
                      <div className="flex flex-wrap gap-1.5 text-[10px] font-semibold text-[#0E1B16]">
                        {(kind === "room" || kind === "apartment" || kind === "space") && (
                          <span className="inline-flex items-center gap-1 rounded-lg bg-white px-2 py-1 border border-black/5">
                            <Users className="h-3 w-3 text-[#0B6B52]" /> {capacity} pers.
                          </span>
                        )}
                        {kind === "apartment" && (
                          <>
                            <span className="inline-flex items-center gap-1 rounded-lg bg-white px-2 py-1 border border-black/5">
                              <Home className="h-3 w-3 text-[#0B6B52]" /> {roomsCount} pièces
                            </span>
                            <span className="inline-flex items-center gap-1 rounded-lg bg-white px-2 py-1 border border-black/5">
                              <BedDouble className="h-3 w-3 text-[#0B6B52]" /> {bedrooms} ch.
                            </span>
                            <span className="inline-flex items-center gap-1 rounded-lg bg-white px-2 py-1 border border-black/5">
                              <Bath className="h-3 w-3 text-[#0B6B52]" /> {bathrooms} sdb
                            </span>
                          </>
                        )}
                        {kind === "beauty_service" && (
                          <span className="inline-flex items-center gap-1 rounded-lg bg-white px-2 py-1 border border-black/5">
                            <Clock className="h-3 w-3 text-[#0B6B52]" /> {durationMinutes} min
                          </span>
                        )}
                        {Number(surfaceM2) > 0 && (kind === "room" || kind === "apartment") && (
                          <span className="inline-flex items-center gap-1 rounded-lg bg-white px-2 py-1 border border-black/5">
                            <Maximize2 className="h-3 w-3 text-[#0B6B52]" /> {surfaceM2} m²
                          </span>
                        )}
                      </div>

                      {selectedAmenities.length > 0 && (
                        <div className="grid grid-cols-3 gap-1.5">
                          {selectedAmenities.slice(0, 6).map((k) => {
                            const { label, Icon } = getAmenityIcon(k);
                            return (
                              <div key={k} className="flex flex-col items-center rounded-xl bg-white p-1.5 text-center border border-black/5">
                                <Icon className="h-3.5 w-3.5 text-[#0B6B52]" />
                                <span className="mt-0.5 text-[9px] font-medium text-neutral-600 leading-tight">{label}</span>
                              </div>
                            );
                          })}
                        </div>
                      )}

                      {options.length > 0 && (
                        <div className="space-y-1.5">
                          <p className="text-[11px] font-bold text-[#0E1B16]">Options & extras</p>
                          {options.map((opt) => {
                            const active = previewSelectedOpts.includes(opt.id);
                            return (
                              <button
                                key={opt.id}
                                type="button"
                                onClick={() =>
                                  setPreviewSelectedOpts((prev) =>
                                    prev.includes(opt.id) ? prev.filter((x) => x !== opt.id) : [...prev, opt.id],
                                  )
                                }
                                className={`flex w-full items-center justify-between rounded-xl border px-2.5 py-2 text-left text-[11px] ${
                                  active
                                    ? "border-[#0B6B52] bg-[#E2F1EC]"
                                    : "border-black/5 bg-white"
                                }`}
                              >
                                <span className="font-semibold text-[#0E1B16]">{opt.name}</span>
                                <span className="font-bold text-[#0B6B52]">
                                  {opt.price_cents > 0 ? `+${formatDollars(opt.price_cents)}` : "Inclus"}
                                </span>
                              </button>
                            );
                          })}
                        </div>
                      )}

                      <div className="rounded-xl bg-white p-3 border border-black/5 space-y-1">
                        {previewPricing.lines.map((line, i) => (
                          <div key={i} className="flex items-center justify-between text-[11px] text-neutral-600">
                            <span className="truncate pr-2">{line.label}</span>
                            <span className="font-semibold text-[#0E1B16]">{formatDollars(line.amount_cents)}</span>
                          </div>
                        ))}
                        <div className="flex items-center justify-between border-t border-neutral-100 pt-1.5 text-xs font-extrabold text-[#0B6B52]">
                          <span>Total estimé</span>
                          <span>{formatDollars(previewPricing.total_cents)}</span>
                        </div>
                      </div>

                      <div className="flex items-center justify-center gap-1.5 rounded-xl bg-[#0B6B52] py-2.5 text-xs font-bold text-white">
                        <Sparkles className="h-3.5 w-3.5" />
                        {meta.ctaPreview}
                      </div>
                    </div>
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
