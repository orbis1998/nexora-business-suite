import { createFileRoute } from "@tanstack/react-router";
import {
  ArrowLeft,
  ArrowRight,
  Bath,
  BedDouble,
  Building2,
  Calendar,
  Check,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  CreditCard,
  FileText,
  Home,
  MapPin,
  Maximize2,
  Minus,
  Phone,
  Plus,
  RefreshCw,
  Scissors,
  ShieldCheck,
  ShoppingBag,
  Sparkles,
  User,
  Users,
  UtensilsCrossed,
} from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import {
  MOBILE_MONEY_OPERATORS,
  calculateBookingPrice,
  defaultFormSchemaForCategory,
  type FormField,
  type FormSchema,
  type JourneyPrefill,
  type OfferAttributes,
  type OfferOption,
  type SelectedOptionInput,
  type UnifiedCatalogOffer,
} from "@nexora/protocol";
import { extractAmenityKeys, getAmenityIcon } from "@/components/nexora/amenity-icons";
import { getSupabase } from "@/lib/supabase/client";

export const Route = createFileRoute("/r/$token")({ component: BookingEnginePage });

type StaffOption = {
  id: string;
  label: string;
  specialty?: string;
  hours?: string;
};

type LegacyFormConfig = {
  occasions?: string[];
  seating_options?: string[];
  instructions?: string;
  allow_orders?: boolean;
};

type FormTokenData = {
  token: string;
  business_id: string;
  business_name: string;
  tagline?: string;
  cover_path?: string;
  category: "restaurant" | "hotel" | "apartment" | "beauty";
  city: string;
  commune: string;
  customer_phone: string;
  expires_at: string;
  offer_id?: string | null;
  offer_group?: string;
  prefilled_data?: JourneyPrefill;
  catalog?: UnifiedCatalogOffer[];
  staff?: StaffOption[];
  form_config?: LegacyFormConfig;
  form_schema?: FormSchema | null;
  menu_pdf_path?: string;
};

type SubmitResult = {
  reservation_id: string;
  reference: string;
  reference_type: string;
  total_cents: number;
  payment_required: boolean;
  payment_intent_id: string | null;
  payment_amount_cents: number;
  payment_policy: string;
};

type PaymentState = {
  id: string;
  booking_reference: string;
  amount_cents: number;
  currency: string;
  operator: string;
  ussd_code: string;
  instructions: string;
  status: string;
  expires_at: string;
};

type CartEntry = {
  key: string;
  offer: UnifiedCatalogOffer;
  qty: number;
  selectedOptions: Record<string, number>;
};

type EngineLevel = "catalog" | "detail" | "checkout" | "confirmed";

const SALON_TIME_SLOTS = [
  "09:00", "09:30", "10:00", "10:30", "11:00", "11:30",
  "12:00", "13:00", "14:00", "14:30", "15:00", "15:30",
  "16:00", "16:30", "17:00", "17:30", "18:00",
];

const TABLE_TIME_SLOTS = [
  "12:00", "12:30", "13:00", "13:30", "18:30", "19:00",
  "19:30", "20:00", "20:30", "21:00", "21:30",
];

const PAYMENT_STATUS_LABELS: Record<string, string> = {
  pending: "En attente d'initiation",
  initiated: "Initié — validez sur votre téléphone",
  processing: "Vérification en cours...",
  paid: "Paiement confirmé ✓",
  failed: "Paiement refusé ou annulé",
  expired: "Délai expiré",
};

const inputCls =
  "w-full rounded-xl border border-[#DFDBD2] bg-white px-3.5 py-2.5 text-sm text-[#0E1B16] outline-none transition focus:border-[#0B6B52] focus:ring-2 focus:ring-[#0B6B52]/15";

function formatUsd(cents: number): string {
  const value = Math.round(cents || 0) / 100;
  return Number.isInteger(value) ? `${value} $` : `${value.toFixed(2)} $`;
}

function formatOfferPrice(offer: UnifiedCatalogOffer): string {
  const base = formatUsd(offer.price_cents);
  if (offer.price_unit === "night") return `${base} / nuit`;
  if (offer.price_unit === "day") return `${base} / jour`;
  if (offer.price_unit === "hour") return `${base} / heure`;
  if (offer.price_unit === "event") return `${base} / événement`;
  return base;
}

function priceModeLabel(mode: OfferOption["pricing_mode"]): string {
  switch (mode) {
    case "per_night":
      return "/ nuit";
    case "per_guest_night":
      return "/ personne / nuit";
    case "per_guest":
      return "/ personne";
    case "per_item":
      return "/ article";
    default:
      return "(forfait)";
  }
}

function diffNights(arrival: string, departure: string): number {
  if (!arrival || !departure) return 0;
  const a = Date.parse(arrival);
  const d = Date.parse(departure);
  if (!Number.isFinite(a) || !Number.isFinite(d) || d <= a) return 0;
  return Math.round((d - a) / 86_400_000);
}

function todayIso(offsetDays = 0): string {
  const d = new Date();
  d.setDate(d.getDate() + offsetDays);
  return d.toISOString().slice(0, 10);
}

function isHttpUrl(value: string): boolean {
  return /^https?:\/\//i.test(value.trim());
}

function getOfferGallery(offer: UnifiedCatalogOffer): string[] {
  const list: string[] = [];
  if (offer.image_path) list.push(offer.image_path);
  if (Array.isArray(offer.gallery_paths)) {
    for (const p of offer.gallery_paths) {
      if (p && !list.includes(p)) list.push(p);
    }
  }
  return list;
}

function mediaUrl(path: string | undefined | null, signedUrls: Record<string, string>): string {
  const value = (path || "").trim();
  if (!value) return "";
  if (isHttpUrl(value)) return value;
  return signedUrls[value] || "";
}

function fieldKeyBlob(field: FormField): string {
  return `${field.id} ${field.key} ${field.label}`
    .toLowerCase()
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "");
}

/** Allergy / dietary detail fields — restaurant checkouts only. */
function isAllergyOrDietaryField(field: FormField): boolean {
  const blob = fieldKeyBlob(field);
  return /allerg|alimentair|dietary|nourriture|intoleran|regime|gluten|vegeta|vegan|halal|kosher|menu_pref|food_pref|sans[_\s-]?piment/.test(
    blob,
  );
}

function isFoodOnlyExtraField(field: FormField): boolean {
  return isAllergyOrDietaryField(field) || field.key === "delivery_address";
}

function nexoraWhatsappDigits(): string {
  const raw = import.meta.env.VITE_NEXORA_WHATSAPP_NUMBER;
  return typeof raw === "string" ? raw.replace(/\D/g, "") : "";
}

function nexoraWhatsappUrl(reference: string): string | null {
  const digits = nexoraWhatsappDigits();
  if (!digits) return null;
  const text = `Bonjour NEXORA — ma demande est enregistrée (réf. ${reference}). Merci !`;
  return `https://wa.me/${digits}?text=${encodeURIComponent(text)}`;
}

function getOfferOptions(offer: UnifiedCatalogOffer | null): OfferOption[] {
  if (!offer || !Array.isArray(offer.offer_options)) return [];
  return offer.offer_options;
}

function getOfferAttributes(offer: UnifiedCatalogOffer | null): OfferAttributes {
  if (!offer || !offer.structured_attributes || typeof offer.structured_attributes !== "object") {
    return {};
  }
  return offer.structured_attributes;
}

function BookingEnginePage() {
  const { token } = Route.useParams();

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [data, setData] = useState<FormTokenData | null>(null);
  const [signedUrls, setSignedUrls] = useState<Record<string, string>>({});
  const [menuPdfUrl, setMenuPdfUrl] = useState<string | null>(null);

  // Strict 3-level architecture (+ confirmed)
  const [level, setLevel] = useState<EngineLevel>("catalog");
  const [activeTab, setActiveTab] = useState<string>("all");
  const [selectedOfferId, setSelectedOfferId] = useState<string>("");
  const [detailImgIdx, setDetailImgIdx] = useState(0);

  // Restaurant mode & cart
  const [restaurantMode, setRestaurantMode] = useState<"order" | "table">("order");
  const [orderFulfillment, setOrderFulfillment] = useState<"delivery" | "pickup" | "dine_in">("delivery");
  const [cart, setCart] = useState<CartEntry[]>([]);

  // Offer options selection (for current offer in Detail & Checkout)
  const [selectedOptsMap, setSelectedOptsMap] = useState<Record<string, number>>({});

  // Booking fields
  const [customerName, setCustomerName] = useState("");
  const [customerPhone, setCustomerPhone] = useState("");
  const [arrival, setArrival] = useState(todayIso(1));
  const [departure, setDeparture] = useState(todayIso(3));
  const [date, setDate] = useState(todayIso(1));
  const [time, setTime] = useState("10:00");
  const [guests, setGuests] = useState(2);
  const [staffId, setStaffId] = useState("");
  const [deliveryAddress, setDeliveryAddress] = useState("");
  const [notes, setNotes] = useState("");
  const [customAnswers, setCustomAnswers] = useState<Record<string, string>>({});

  // Submission & Mobile Money
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [result, setResult] = useState<SubmitResult | null>(null);
  const [paymentOperator, setPaymentOperator] = useState<string>("airtel_money");
  const [paymentPhone, setPaymentPhone] = useState("");
  const [paymentState, setPaymentState] = useState<PaymentState | null>(null);
  const [paymentBusy, setPaymentBusy] = useState(false);
  const [whatsappRedirectSec, setWhatsappRedirectSec] = useState<number | null>(null);

  // Load token data & sign all gallery/cover images
  useEffect(() => {
    let active = true;
    async function load() {
      const supabase = getSupabase();
      if (!supabase) {
        setError("Service NEXORA indisponible.");
        setLoading(false);
        return;
      }
      const { data: raw, error: rpcError } = await supabase.rpc("get_booking_form_token", {
        p_token: token,
      });
      if (!active) return;
      if (rpcError || !raw) {
        setError("Ce lien de réservation a expiré ou n’est plus valide. Demandez un nouveau lien sur WhatsApp.");
        setLoading(false);
        return;
      }
      const parsed = raw as FormTokenData;
      setData(parsed);

      const pf = parsed.prefilled_data ?? {};
      if (pf.customer_name) setCustomerName(pf.customer_name);
      if (pf.customer_phone || parsed.customer_phone) {
        const phone = pf.customer_phone || parsed.customer_phone || "";
        setCustomerPhone(phone);
        setPaymentPhone(phone);
      }
      if (pf.arrival) setArrival(pf.arrival);
      if (pf.departure) setDeparture(pf.departure);
      if (pf.date) setDate(pf.date);
      if (pf.time) setTime(pf.time);
      else if (parsed.category === "restaurant") setTime("19:30");
      if (pf.guests && pf.guests > 0) setGuests(pf.guests);
      if (pf.notes) setNotes(pf.notes);
      if (pf.mode === "delivery" || pf.mode === "pickup" || pf.mode === "dine_in") {
        setOrderFulfillment(pf.mode);
      }

      const catalog = parsed.catalog ?? [];

      // Query string ?offer=<uuid> (from native WhatsApp Carousel URL CTA!)
      const urlOfferId = typeof window !== "undefined"
        ? new URLSearchParams(window.location.search).get("offer")
        : null;
      const targetOfferId = urlOfferId || parsed.offer_id || "";

      if (parsed.category === "hotel") {
        if (parsed.offer_group === "space") setActiveTab("spaces");
        else setActiveTab("rooms");
      } else if (parsed.category === "restaurant") {
        const urlMode = typeof window !== "undefined"
          ? new URLSearchParams(window.location.search).get("mode")
          : null;
        if (urlMode === "table" || parsed.offer_group === "table") {
          setRestaurantMode("table");
        } else if (urlMode === "order" || parsed.offer_group === "menu") {
          setRestaurantMode("order");
        } else {
          setRestaurantMode("order");
        }
        setActiveTab("all");
      } else {
        setActiveTab("all");
      }

      if (targetOfferId && catalog.some((c) => c.id === targetOfferId)) {
        setSelectedOfferId(targetOfferId);
        // Deep-link from carousel card lands cleanly on Level 2 (Offer Detail)
        setLevel("detail");
      } else if (catalog[0]) {
        setSelectedOfferId(catalog[0].id);
        setLevel("catalog");
      }

      // Sign storage paths only (HTTPS demo URLs are used as-is).
      const allPaths = new Set<string>();
      if (parsed.cover_path && !isHttpUrl(parsed.cover_path)) allPaths.add(parsed.cover_path);
      for (const offer of catalog) {
        for (const p of getOfferGallery(offer)) {
          if (p && !isHttpUrl(p)) allPaths.add(p);
        }
      }
      const pathArr = [...allPaths];
      if (pathArr.length > 0) {
        const signed = await supabase.storage.from("business-media").createSignedUrls(pathArr, 3600);
        if (active) {
          const map: Record<string, string> = {};
          if (signed.data) {
            signed.data.forEach((item, index) => {
              const key = item.path || pathArr[index];
              if (key && item.signedUrl) map[key] = item.signedUrl;
            });
          }
          if (signed.error) {
            console.warn("nexora:media-sign-failed", signed.error.message);
          }
          setSignedUrls(map);
        }
      }

      if (parsed.menu_pdf_path) {
        const pdfSigned = await supabase.storage.from("business-media").createSignedUrl(parsed.menu_pdf_path, 3600);
        if (active && pdfSigned.data?.signedUrl) setMenuPdfUrl(pdfSigned.data.signedUrl);
      }

      setLoading(false);
    }
    void load();
    return () => {
      active = false;
    };
  }, [token]);

  const catalog = data?.catalog ?? [];

  // Category-specific tabs for Level 1 Catalog
  const catalogTabs = useMemo(() => {
    if (!data) return [];
    if (data.category === "hotel") {
      const hasSuites = catalog.some((o) => o.offer_group === "room" && (o.subcategory === "suite" || /suite/i.test(o.name)));
      const hasSpaces = catalog.some((o) => o.offer_group === "space");
      return [
        { id: "rooms", label: "Chambres" },
        ...(hasSuites ? [{ id: "suites", label: "Suites" }] : []),
        ...(hasSpaces ? [{ id: "spaces", label: "Espaces & salles" }] : []),
      ];
    }
    if (data.category === "apartment") {
      const types = new Set(catalog.map((o) => (o.subcategory || "apartment").toLowerCase()));
      const tabs = [{ id: "all", label: "Tous" }];
      if (types.has("studio")) tabs.push({ id: "studio", label: "Studios" });
      if (types.has("apartment")) tabs.push({ id: "apartment", label: "Appartements" });
      if (types.has("villa")) tabs.push({ id: "villa", label: "Villas" });
      return tabs;
    }
    const cats = [...new Set(catalog.map((o) => o.category).filter((c): c is string => Boolean(c && c.trim())))];
    return [{ id: "all", label: "Tout voir" }, ...cats.map((c) => ({ id: c, label: c }))];
  }, [data, catalog]);

  const filteredOffers = useMemo(() => {
    if (!data) return [];
    if (data.category === "hotel") {
      if (activeTab === "spaces") return catalog.filter((o) => o.offer_group === "space");
      if (activeTab === "suites") {
        return catalog.filter((o) => o.offer_group === "room" && (o.subcategory === "suite" || /suite/i.test(o.name)));
      }
      const rooms = catalog.filter((o) => o.offer_group === "room" && o.subcategory !== "suite");
      return rooms.length > 0 ? rooms : catalog.filter((o) => o.offer_group === "room");
    }
    if (data.category === "apartment") {
      if (activeTab === "all") return catalog;
      return catalog.filter((o) => (o.subcategory || "apartment").toLowerCase() === activeTab);
    }
    if (activeTab === "all") return catalog;
    return catalog.filter((o) => o.category === activeTab);
  }, [data, catalog, activeTab]);

  const selectedOffer = useMemo(() => {
    return (
      catalog.find((o) => o.id === selectedOfferId) ??
      filteredOffers[0] ??
      catalog[0] ??
      null
    );
  }, [catalog, filteredOffers, selectedOfferId]);

  // Reset image index when switching selected offer
  useEffect(() => {
    setDetailImgIdx(0);
  }, [selectedOffer?.id]);

  useEffect(() => {
    if (level !== "confirmed" || !result?.reference) {
      setWhatsappRedirectSec(null);
      return;
    }
    const url = nexoraWhatsappUrl(result.reference);
    if (!url) {
      setWhatsappRedirectSec(null);
      return;
    }
    setWhatsappRedirectSec(3);
    const redirectTimer = window.setTimeout(() => {
      window.location.assign(url);
    }, 3000);
    const tick = window.setInterval(() => {
      setWhatsappRedirectSec((s) => (s !== null && s > 0 ? s - 1 : 0));
    }, 1000);
    return () => {
      window.clearTimeout(redirectTimer);
      window.clearInterval(tick);
    };
  }, [level, result?.reference]);

  // Auto-select required options when entering an offer
  useEffect(() => {
    const opts = getOfferOptions(selectedOffer);
    const next: Record<string, number> = {};
    for (const o of opts) {
      if (o.required) next[o.id] = Math.max(1, o.min_qty || 1);
    }
    setSelectedOptsMap(next);
  }, [selectedOffer?.id]);

  const nights = useMemo(() => Math.max(1, diffNights(arrival, departure)), [arrival, departure]);

  const selectedOptionsInput = useMemo<SelectedOptionInput[]>(() => {
    return Object.entries(selectedOptsMap)
      .filter(([, qty]) => qty > 0)
      .map(([id, quantity]) => ({ id, quantity }));
  }, [selectedOptsMap]);

  // Dynamic price breakdown (100% synced with SQL nexora_compute_options_cents!)
  const activePricing = useMemo(() => {
    if (!selectedOffer) {
      return { base_cents: 0, options_cents: 0, total_cents: 0, lines: [] };
    }
    const isStay = selectedOffer.offer_group === "room" || selectedOffer.offer_group === "listing";
    return calculateBookingPrice({
      offer: selectedOffer,
      nights: isStay ? nights : 1,
      guests,
      quantity: 1,
      selectedOptions: selectedOptionsInput,
    });
  }, [selectedOffer, nights, guests, selectedOptionsInput]);

  // Restaurant cart pricing
  const cartSummary = useMemo(() => {
    let totalCents = 0;
    let totalItems = 0;
    const items = cart.map((entry) => {
      const sel: SelectedOptionInput[] = Object.entries(entry.selectedOptions)
        .filter(([, q]) => q > 0)
        .map(([id, quantity]) => ({ id, quantity }));
      const pricing = calculateBookingPrice({
        offer: entry.offer,
        nights: 1,
        guests: 1,
        quantity: entry.qty,
        selectedOptions: sel,
      });
      totalCents += pricing.total_cents;
      totalItems += entry.qty;
      return { entry, pricing };
    });
    return { items, totalCents, totalItems };
  }, [cart]);

  // Custom dynamic form fields (excluding built-in ones already rendered professionally)
  const extraFormFields = useMemo<FormField[]>(() => {
    if (!data) return [];
    const schema = data.form_schema?.sections?.length
      ? data.form_schema
      : defaultFormSchemaForCategory(data.business_id, data.category, data.offer_group ?? "");
    const builtInKeys = new Set([
      "customer_name", "customer_phone", "phone", "arrival", "departure", "date", "time",
      "guests", "notes", "mode", "delivery_address", "staff_id",
    ]);
    const isRestaurant = data.category === "restaurant";
    const showRestaurantOrderExtras = isRestaurant && restaurantMode === "order";
    return schema.sections
      .flatMap((section) => section.fields)
      .filter((f) => {
        if (f.enabled === false || builtInKeys.has(f.key) || builtInKeys.has(f.id)) return false;
        // Allergies / dietary: every restaurant checkout (order + table), never hotel/apartment/beauty
        if (isAllergyOrDietaryField(f)) return isRestaurant;
        // Remaining food-only extras (e.g. delivery-related): restaurant order only
        if (isFoodOnlyExtraField(f)) return showRestaurantOrderExtras;
        return true;
      });
  }, [data, restaurantMode]);

  function toggleOption(opt: OfferOption) {
    setSelectedOptsMap((prev) => {
      const current = prev[opt.id] ?? 0;
      if (opt.kind === "variant") {
        // Radio behavior among variants
        const copy = { ...prev };
        for (const other of getOfferOptions(selectedOffer)) {
          if (other.kind === "variant") delete copy[other.id];
        }
        copy[opt.id] = current > 0 && !opt.required ? 0 : 1;
        return copy;
      }
      if (current > 0) {
        if (opt.required) return prev;
        const copy = { ...prev };
        delete copy[opt.id];
        return copy;
      }
      return { ...prev, [opt.id]: 1 };
    });
  }

  function stepOptionQty(opt: OfferOption, delta: number) {
    setSelectedOptsMap((prev) => {
      const current = prev[opt.id] ?? 0;
      const minQ = opt.required ? Math.max(1, opt.min_qty || 1) : 0;
      const maxQ = Math.max(1, opt.max_qty || 1);
      const next = Math.min(maxQ, Math.max(minQ, current + delta));
      const copy = { ...prev };
      if (next <= 0) delete copy[opt.id];
      else copy[opt.id] = next;
      return copy;
    });
  }

  function addOfferToCart(offer: UnifiedCatalogOffer, optsMap: Record<string, number> = {}) {
    const sortedKey = Object.entries(optsMap)
      .filter(([, q]) => q > 0)
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([k, q]) => `${k}:${q}`)
      .join(",");
    const key = `${offer.id}__${sortedKey}`;
    setCart((prev) => {
      const existing = prev.find((c) => c.key === key);
      if (existing) {
        return prev.map((c) => (c.key === key ? { ...c, qty: c.qty + 1 } : c));
      }
      return [...prev, { key, offer, qty: 1, selectedOptions: { ...optsMap } }];
    });
  }

  function updateCartQty(key: string, delta: number) {
    setCart((prev) =>
      prev
        .map((c) => (c.key === key ? { ...c, qty: c.qty + delta } : c))
        .filter((c) => c.qty > 0),
    );
  }

  async function handleConfirmSubmission() {
    if (!data) return;
    setSubmitError(null);

    if (!customerName.trim()) {
      setSubmitError("Veuillez indiquer votre nom complet.");
      return;
    }
    if (!customerPhone.trim()) {
      setSubmitError("Veuillez renseigner votre numéro WhatsApp ou téléphone.");
      return;
    }

    const isRestaurantOrder = data.category === "restaurant" && restaurantMode === "order";
    if (isRestaurantOrder && cart.length === 0) {
      setSubmitError("Ajoutez au moins un plat à votre panier.");
      return;
    }
    if (isRestaurantOrder && orderFulfillment === "delivery" && !deliveryAddress.trim()) {
      setSubmitError("Indiquez votre adresse de livraison.");
      return;
    }

    const isStay =
      selectedOffer &&
      (selectedOffer.offer_group === "room" || selectedOffer.offer_group === "listing");
    if (isStay && diffNights(arrival, departure) <= 0) {
      setSubmitError("La date de départ doit être postérieure à la date d’arrivée.");
      return;
    }

    for (const field of extraFormFields) {
      if (field.required && !(customAnswers[field.id] ?? "").trim()) {
        setSubmitError(`Le champ « ${field.label} » est obligatoire.`);
        return;
      }
    }

    const supabase = getSupabase();
    if (!supabase) {
      setSubmitError("Service indisponible.");
      return;
    }

    setSubmitting(true);
    try {
      const mergedAnswers: Record<string, string> = { ...customAnswers };
      if (isRestaurantOrder && deliveryAddress.trim()) {
        mergedAnswers["delivery_address"] = deliveryAddress.trim();
      }

      // Flatten selected options across cart for restaurant orders or single offer
      let submitSelectedOptions: SelectedOptionInput[] = selectedOptionsInput;
      if (isRestaurantOrder) {
        const agg: Record<string, number> = {};
        for (const entry of cart) {
          for (const [optId, qty] of Object.entries(entry.selectedOptions)) {
            if (qty > 0) agg[optId] = (agg[optId] ?? 0) + qty * entry.qty;
          }
        }
        submitSelectedOptions = Object.entries(agg).map(([id, quantity]) => ({ id, quantity }));
      }

      const specialRequests = [
        notes.trim(),
        isRestaurantOrder && deliveryAddress.trim() ? `Livraison : ${deliveryAddress.trim()}` : "",
      ]
        .filter(Boolean)
        .join(" · ");

      const payload: Record<string, unknown> = {
        customer_name: customerName.trim(),
        phone: customerPhone.trim(),
        contact: customerPhone.trim(),
        guests,
        notes: specialRequests,
        special_requests: specialRequests,
        custom_answers: mergedAnswers,
        selected_options: submitSelectedOptions,
      };

      if (data.category === "hotel") {
        if (selectedOffer?.offer_group === "space") {
          payload["action"] = "space";
          payload["kind"] = "hotel_space";
          payload["space_id"] = selectedOffer.id;
          payload["offer_id"] = selectedOffer.id;
          payload["date"] = date;
          payload["time"] = time;
        } else {
          payload["action"] = "room";
          payload["kind"] = "reservation";
          payload["room_type_id"] = selectedOffer?.id ?? "";
          payload["offer_id"] = selectedOffer?.id ?? "";
          payload["arrival"] = arrival;
          payload["departure"] = departure;
        }
      } else if (data.category === "apartment") {
        payload["kind"] = "reservation";
        payload["listing_id"] = selectedOffer?.id ?? "";
        payload["offer_id"] = selectedOffer?.id ?? "";
        payload["arrival"] = arrival;
        payload["departure"] = departure;
      } else if (data.category === "beauty") {
        payload["kind"] = "reservation";
        payload["service_id"] = selectedOffer?.id ?? "";
        payload["offer_id"] = selectedOffer?.id ?? "";
        payload["staff_id"] = staffId || null;
        payload["date"] = date;
        payload["time"] = time;
      } else if (data.category === "restaurant") {
        if (restaurantMode === "order") {
          payload["action"] = "order";
          payload["kind"] = "order";
          payload["mode"] = orderFulfillment;
          const itemCounts = new Map<string, number>();
          const optionNotes: string[] = [];
          for (const entry of cart) {
            itemCounts.set(entry.offer.id, (itemCounts.get(entry.offer.id) ?? 0) + entry.qty);
            const opts = getOfferOptions(entry.offer);
            const chosenNames = Object.entries(entry.selectedOptions)
              .filter(([, q]) => q > 0)
              .map(([id, q]) => {
                const found = opts.find((o) => o.id === id);
                return found ? `${found.name}${q > 1 ? ` ×${q}` : ""}` : "";
              })
              .filter(Boolean);
            if (chosenNames.length > 0) {
              optionNotes.push(`${entry.offer.name} (${chosenNames.join(", ")})`);
            }
          }
          payload["items"] = [...itemCounts.entries()].map(([menuItemId, quantity]) => ({
            menu_item_id: menuItemId,
            item_id: menuItemId,
            quantity,
          }));
          if (optionNotes.length > 0) {
            const withOpts = [specialRequests, `Options : ${optionNotes.join(" ; ")}`].filter(Boolean).join(" · ");
            payload["notes"] = withOpts;
            payload["special_requests"] = withOpts;
          }
        } else {
          payload["action"] = "table";
          payload["kind"] = "reservation";
          payload["date"] = date;
          payload["time"] = time;
        }
      }

      const { data: rpcRes, error: rpcErr } = await supabase.rpc("submit_booking_form_token", {
        p_token: token,
        p_customer_name: customerName.trim(),
        p_payload: payload,
      });
      if (rpcErr || !rpcRes) {
        throw new Error(rpcErr?.message || "Impossible d’enregistrer votre demande.");
      }

      setResult(rpcRes as SubmitResult);
      setLevel("confirmed");
      window.scrollTo({ top: 0, behavior: "smooth" });
    } catch (caught) {
      setSubmitError(caught instanceof Error ? caught.message : "Erreur lors de l’envoi.");
    } finally {
      setSubmitting(false);
    }
  }

  async function initiateMobileMoney() {
    if (!result?.payment_intent_id) return;
    const supabase = getSupabase();
    if (!supabase) return;
    setPaymentBusy(true);
    try {
      const { data: payRes, error: payErr } = await supabase.rpc("initiate_mobile_money_payment", {
        p_intent_id: result.payment_intent_id,
        p_operator: paymentOperator,
        p_phone: paymentPhone || customerPhone,
      });
      if (payErr || !payRes) throw new Error(payErr?.message || "Initiation impossible");
      setPaymentState(payRes as PaymentState);
    } catch (e) {
      setSubmitError(e instanceof Error ? e.message : "Paiement indisponible");
    } finally {
      setPaymentBusy(false);
    }
  }

  async function refreshPaymentStatus() {
    if (!result?.payment_intent_id) return;
    const supabase = getSupabase();
    if (!supabase) return;
    setPaymentBusy(true);
    try {
      const { data: st } = await supabase.rpc("get_payment_intent_status", {
        p_intent_id: result.payment_intent_id,
      });
      if (st) setPaymentState(st as PaymentState);
    } finally {
      setPaymentBusy(false);
    }
  }

  // Hero cover URL (storage signed path or direct HTTPS demo URL)
  const heroImageUrl = useMemo(() => {
    const cover = mediaUrl(data?.cover_path, signedUrls);
    if (cover) return cover;
    for (const o of catalog) {
      const first = getOfferGallery(o)[0];
      const url = mediaUrl(first, signedUrls);
      if (url) return url;
    }
    return "";
  }, [data?.cover_path, catalog, signedUrls]);

  // Loading & error views
  if (loading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#F6F3EC] p-6">
        <div className="flex flex-col items-center gap-3 text-center">
          <div className="h-10 w-10 animate-spin rounded-full border-4 border-[#E2F1EC] border-t-[#0B6B52]" />
          <p className="text-sm font-semibold text-[#0E1B16]">Chargement du catalogue NEXORA...</p>
        </div>
      </div>
    );
  }

  if (error || !data) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#F6F3EC] p-6">
        <div className="max-w-md rounded-3xl bg-white p-7 text-center shadow-lg border border-black/5">
          <div className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-2xl bg-[#E2F1EC] text-[#0B6B52]">
            <ShieldCheck className="h-6 w-6" />
          </div>
          <h1 className="text-lg font-bold text-[#0E1B16]">Lien expiré ou invalide</h1>
          <p className="mt-2 text-sm text-neutral-600">
            {error || "Ce lien n’est plus actif. Écrivez-nous sur WhatsApp pour recevoir un nouveau lien instantané."}
          </p>
        </div>
      </div>
    );
  }

  const locationLine = [data.city, data.commune].filter(Boolean).join(", ");
  const ctaPrimaryLabel =
    selectedOffer?.offer_group === "space"
      ? "Réserver cet espace"
      : data.category === "hotel"
        ? "Réserver cette chambre"
        : data.category === "apartment"
          ? "Réserver ce logement"
          : data.category === "beauty"
            ? "Choisir cette prestation"
            : "Ajouter au panier";

  const selectedOfferAmenities = selectedOffer
    ? extractAmenityKeys(selectedOffer.amenities, getOfferAttributes(selectedOffer))
    : [];

  const whatsappUrl = result ? nexoraWhatsappUrl(result.reference) : null;
  const whatsappConfigured = Boolean(nexoraWhatsappDigits());

  return (
    <div className="min-h-screen overflow-x-hidden bg-[#F6F3EC] text-[#0E1B16] pb-28 antialiased">
      <div className="mx-auto max-w-lg min-h-screen overflow-x-hidden bg-[#F6F3EC] sm:shadow-2xl sm:border-x sm:border-black/5">
        {/* ============================================================
            NIVEAU 1 — CATALOGUE DE L'ÉTABLISSEMENT
           ============================================================ */}
        {level === "catalog" && (
          <div>
            {/* Full-bleed Hero Card (inspired by Mockup Phone #2) */}
            <div className="relative aspect-[16/11] w-full max-w-full overflow-hidden bg-[#0E1B16] sm:aspect-auto sm:h-64">
              {heroImageUrl ? (
                <img
                  src={heroImageUrl}
                  alt={data.business_name}
                  className="absolute inset-0 size-full object-cover opacity-90"
                />
              ) : (
                <div className="absolute inset-0 flex items-center justify-center bg-gradient-to-br from-[#0E1B16] via-[#13382C] to-[#0B6B52]">
                  {data.category === "hotel" && <Building2 className="h-14 w-14 text-emerald-300/60" />}
                  {data.category === "apartment" && <Home className="h-14 w-14 text-emerald-300/60" />}
                  {data.category === "restaurant" && <UtensilsCrossed className="h-14 w-14 text-emerald-300/60" />}
                  {data.category === "beauty" && <Scissors className="h-14 w-14 text-emerald-300/60" />}
                </div>
              )}
              <div className="absolute inset-0 bg-gradient-to-t from-black/80 via-black/25 to-transparent" />

              {/* Top brand pill */}
              <div className="absolute left-4 right-4 top-4 flex items-center justify-between">
                <span className="inline-flex items-center gap-1.5 rounded-full bg-[#0E1B16]/75 px-3 py-1 text-[11px] font-bold tracking-wide text-white backdrop-blur-md">
                  <Sparkles className="h-3 w-3 text-emerald-300" /> NEXORA
                </span>
                {menuPdfUrl && (
                  <a
                    href={menuPdfUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1 rounded-full bg-white/90 px-3 py-1 text-xs font-semibold text-[#0B6B52]"
                  >
                    <FileText className="h-3.5 w-3.5" /> Carte PDF
                  </a>
                )}
              </div>

              {/* Business title overlay */}
              <div className="absolute bottom-4 left-4 right-4 text-white">
                <h1 className="text-2xl font-extrabold tracking-tight drop-shadow-xs">
                  {data.business_name}
                </h1>
                {locationLine && (
                  <p className="mt-0.5 flex items-center gap-1 text-xs font-medium text-white/90">
                    <MapPin className="h-3.5 w-3.5 text-emerald-300" />
                    {locationLine}
                  </p>
                )}
                {data.tagline && (
                  <p className="mt-1 line-clamp-1 text-xs text-white/75">{data.tagline}</p>
                )}
              </div>
            </div>

            {/* White rounded content sheet */}
            <div className="-mt-4 relative space-y-5 overflow-hidden rounded-t-3xl bg-[#F6F3EC] px-4 pt-5">
              {/* Restaurant mode switcher: Commander vs Réserver une table */}
              {data.category === "restaurant" && (
                <div className="grid grid-cols-2 gap-2 rounded-2xl bg-white p-1.5 shadow-xs border border-black/5">
                  <button
                    type="button"
                    onClick={() => setRestaurantMode("order")}
                    className={`flex items-center justify-center gap-2 rounded-xl px-2 py-3 text-xs font-bold transition-all duration-300 ${
                      restaurantMode === "order"
                        ? "bg-[#0B6B52] text-white shadow-xs"
                        : "text-neutral-600 hover:bg-[#F6F3EC]"
                    }`}
                  >
                    <ShoppingBag className="h-4 w-4" /> Commander un plat
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setRestaurantMode("table");
                      setLevel("checkout");
                    }}
                    className={`flex items-center justify-center gap-2 rounded-xl px-2 py-3 text-xs font-bold transition-all duration-300 ${
                      restaurantMode === "table"
                        ? "bg-[#0B6B52] text-white shadow-xs"
                        : "text-neutral-600 hover:bg-[#F6F3EC]"
                    }`}
                  >
                    <Calendar className="h-4 w-4" /> Réserver une table
                  </button>
                </div>
              )}

              {/* Category Tabs */}
              {catalogTabs.length > 1 && (
                <div className="-mx-1 flex gap-2.5 overflow-x-auto px-1 pb-1.5 no-scrollbar">
                  {catalogTabs.map((t) => {
                    const isActive = activeTab === t.id;
                    return (
                      <button
                        key={t.id}
                        type="button"
                        onClick={() => {
                          setActiveTab(t.id);
                          const firstMatch = catalog.find((o) => {
                            if (data.category === "hotel") {
                              if (t.id === "spaces") return o.offer_group === "space";
                              if (t.id === "suites") return o.offer_group === "room" && (o.subcategory === "suite" || /suite/i.test(o.name));
                              return o.offer_group === "room";
                            }
                            if (data.category === "apartment") {
                              return t.id === "all" || (o.subcategory || "apartment").toLowerCase() === t.id;
                            }
                            return t.id === "all" || o.category === t.id;
                          });
                          if (firstMatch) setSelectedOfferId(firstMatch.id);
                        }}
                        className={`shrink-0 rounded-full px-4 py-2.5 text-xs font-bold tracking-wide transition-all duration-300 ${
                          isActive
                            ? "bg-[#0B6B52] text-white shadow-xs"
                            : "bg-white text-neutral-700 border border-black/5 hover:bg-[#E2F1EC]"
                        }`}
                      >
                        {t.label}
                      </button>
                    );
                  })}
                </div>
              )}

              {/* Offer Cards Carousel / Visual Grid */}
              {filteredOffers.length === 0 ? (
                <div className="rounded-2xl bg-white p-8 text-center border border-black/5">
                  <p className="text-sm font-medium text-neutral-600">
                    Aucune offre disponible dans cette catégorie pour le moment.
                  </p>
                </div>
              ) : data.category === "restaurant" ? (
                /* RESTAURANT: Rich Food Cards Grid with instant Add or Customize */
                <div className="space-y-3">
                  {filteredOffers.map((offer) => {
                    const imgPath = getOfferGallery(offer)[0];
                    const imgUrl = mediaUrl(imgPath, signedUrls);
                    const opts = getOfferOptions(offer);
                    const qtyInCart = cart
                      .filter((c) => c.offer.id === offer.id)
                      .reduce((s, c) => s + c.qty, 0);
                    return (
                      <div
                        key={offer.id}
                        className="flex max-w-full min-w-0 gap-3 overflow-hidden rounded-2xl bg-white p-3 shadow-xs border border-black/5 transition-all duration-300 hover:border-[#0B6B52]/40"
                      >
                        <button
                          type="button"
                          onClick={() => {
                            setSelectedOfferId(offer.id);
                            setLevel("detail");
                          }}
                          className="relative aspect-square w-[28%] max-w-[6.75rem] min-w-[5.25rem] shrink-0 overflow-hidden rounded-2xl bg-neutral-100 ring-1 ring-black/5"
                        >
                          {imgUrl ? (
                            <img src={imgUrl} alt={offer.name} className="absolute inset-0 size-full object-cover" />
                          ) : heroImageUrl ? (
                            <img src={heroImageUrl} alt="" className="absolute inset-0 size-full object-cover opacity-80" />
                          ) : (
                            <div className="absolute inset-0 flex items-center justify-center bg-gradient-to-br from-[#E2F1EC] to-[#F6F3EC] text-[#0B6B52]/45">
                              <UtensilsCrossed className="h-7 w-7" />
                            </div>
                          )}
                          {qtyInCart > 0 && (
                            <span className="absolute right-1.5 top-1.5 z-10 flex h-6 w-6 items-center justify-center rounded-full bg-[#0B6B52] text-xs font-extrabold text-white shadow">
                              {qtyInCart}
                            </span>
                          )}
                        </button>
                        <div className="flex min-w-0 flex-1 flex-col justify-between overflow-hidden">
                          <div
                            onClick={() => {
                              setSelectedOfferId(offer.id);
                              setLevel("detail");
                            }}
                            className="cursor-pointer"
                          >
                            <div className="flex items-start justify-between gap-2">
                              <h3 className="text-sm font-bold text-[#0E1B16] line-clamp-1">{offer.name}</h3>
                              <span className="shrink-0 text-sm font-extrabold text-[#0B6B52]">
                                {formatUsd(offer.price_cents)}
                              </span>
                            </div>
                            {offer.description && (
                              <p className="mt-0.5 line-clamp-2 text-xs text-neutral-500">
                                {offer.description}
                              </p>
                            )}
                          </div>
                          <div className="mt-2 flex items-center justify-between gap-2">
                            <button
                              type="button"
                              onClick={() => {
                                setSelectedOfferId(offer.id);
                                setLevel("detail");
                              }}
                              className="text-xs font-semibold text-[#0B6B52] underline"
                            >
                              {opts.length > 0 ? `Personnaliser (${opts.length} options)` : "Détails"}
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                if (opts.some((o) => o.required)) {
                                  setSelectedOfferId(offer.id);
                                  setLevel("detail");
                                } else {
                                  addOfferToCart(offer, {});
                                }
                              }}
                              className="inline-flex items-center gap-1 rounded-xl bg-[#0B6B52] px-3 py-1.5 text-xs font-bold text-white hover:bg-[#095944]"
                            >
                              <Plus className="h-3.5 w-3.5" /> Ajouter
                            </button>
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              ) : (
                /* HOTEL / APARTMENT / BEAUTY: Horizontal Tactile Carousel + Amenities Icon Grid (Mockup Phone #2!) */
                <div className="space-y-4">
                  <div className="-mx-4 flex gap-3 overflow-x-auto overscroll-x-contain px-4 pb-2 snap-x snap-mandatory no-scrollbar">
                    {filteredOffers.map((offer) => {
                      const imgPath = getOfferGallery(offer)[0];
                      const imgUrl = mediaUrl(imgPath, signedUrls);
                      const active = selectedOffer?.id === offer.id;
                      return (
                        <button
                          key={offer.id}
                          type="button"
                          onClick={() => setSelectedOfferId(offer.id)}
                          className={`flex w-[11.5rem] max-w-[78vw] shrink-0 snap-start flex-col overflow-hidden rounded-2xl bg-white text-left transition-all duration-300 ${
                            active
                              ? "ring-2 ring-[#0B6B52] shadow-md"
                              : "border border-black/5 opacity-90 hover:opacity-100"
                          }`}
                        >
                          <div className="relative aspect-[4/3] w-full overflow-hidden bg-neutral-100">
                            {imgUrl ? (
                              <img src={imgUrl} alt={offer.name} className="absolute inset-0 size-full object-cover" />
                            ) : (
                              <div className="absolute inset-0 flex items-center justify-center bg-[#E2F1EC] text-[#0B6B52]">
                                {data.category === "beauty" ? (
                                  <Scissors className="h-7 w-7" />
                                ) : (
                                  <BedDouble className="h-7 w-7" />
                                )}
                              </div>
                            )}
                            {getOfferGallery(offer).length > 1 && (
                              <span className="absolute bottom-2 right-2 rounded-full bg-black/60 px-2 py-0.5 text-[10px] font-semibold text-white">
                                {getOfferGallery(offer).length} photos
                              </span>
                            )}
                          </div>
                          <div className="flex min-h-0 flex-col gap-0.5 overflow-hidden p-3">
                            <p className="truncate text-sm font-bold leading-snug text-[#0E1B16]">{offer.name}</p>
                            <p className="truncate text-xs font-extrabold text-[#0B6B52]">
                              {formatOfferPrice(offer)}
                            </p>
                            {offer.duration_minutes ? (
                              <p className="mt-0.5 flex items-center gap-1 text-[11px] text-neutral-500">
                                <Clock className="h-3 w-3 shrink-0" /> {offer.duration_minutes} min
                              </p>
                            ) : null}
                          </div>
                        </button>
                      );
                    })}
                  </div>

                  {/* Selected offer quick preview + Amenity Icons Grid */}
                  {selectedOffer && (
                    <div className="rounded-2xl bg-white p-4 shadow-xs border border-black/5 space-y-4">
                      <div className="flex items-start justify-between gap-3">
                        <div>
                          <h2 className="text-base font-extrabold text-[#0E1B16]">{selectedOffer.name}</h2>
                          {selectedOffer.description && (
                            <p className="mt-1 text-xs text-neutral-600 line-clamp-2">
                              {selectedOffer.description}
                            </p>
                          )}
                        </div>
                        <span className="shrink-0 rounded-xl bg-[#E2F1EC] px-2.5 py-1 text-xs font-extrabold text-[#0B6B52]">
                          {formatOfferPrice(selectedOffer)}
                        </span>
                      </div>

                      {/* Key attributes + Amenity icons grid */}
                      <div className="grid grid-cols-3 gap-2">
                        {selectedOfferAmenities.slice(0, 4).map((key) => {
                          const { label, Icon } = getAmenityIcon(key);
                          return (
                            <div
                              key={key}
                              className="flex flex-col items-center justify-center rounded-xl bg-[#F6F3EC] p-2.5 text-center"
                            >
                              <Icon className="h-5 w-5 text-[#0B6B52]" />
                              <span className="mt-1 text-[11px] font-semibold text-[#0E1B16] leading-tight">
                                {label}
                              </span>
                            </div>
                          );
                        })}
                        {selectedOffer.capacity ? (
                          <div className="flex flex-col items-center justify-center rounded-xl bg-[#F6F3EC] p-2.5 text-center">
                            <Users className="h-5 w-5 text-[#0B6B52]" />
                            <span className="mt-1 text-[11px] font-semibold text-[#0E1B16]">
                              {selectedOffer.capacity} {data.category === "hotel" || data.category === "apartment" ? "voyageurs" : "pers."}
                            </span>
                          </div>
                        ) : null}
                        {data.category === "apartment" && (
                          <>
                            <div className="flex flex-col items-center justify-center rounded-xl bg-[#F6F3EC] p-2.5 text-center">
                              <BedDouble className="h-5 w-5 text-[#0B6B52]" />
                              <span className="mt-1 text-[11px] font-semibold text-[#0E1B16]">
                                {selectedOffer.bedrooms ?? 1} ch.
                              </span>
                            </div>
                            <div className="flex flex-col items-center justify-center rounded-xl bg-[#F6F3EC] p-2.5 text-center">
                              <Bath className="h-5 w-5 text-[#0B6B52]" />
                              <span className="mt-1 text-[11px] font-semibold text-[#0E1B16]">
                                {selectedOffer.bathrooms ?? 1} sdb
                              </span>
                            </div>
                          </>
                        )}
                        {data.category === "beauty" && selectedOffer.duration_minutes ? (
                          <div className="flex flex-col items-center justify-center rounded-xl bg-[#F6F3EC] p-2.5 text-center">
                            <Clock className="h-5 w-5 text-[#0B6B52]" />
                            <span className="mt-1 text-[11px] font-semibold text-[#0E1B16]">
                              {selectedOffer.duration_minutes} min
                            </span>
                          </div>
                        ) : null}
                      </div>

                      <div className="grid grid-cols-2 gap-2.5 pt-1">
                        <button
                          type="button"
                          onClick={() => setLevel("detail")}
                          className="rounded-xl border border-[#0B6B52]/30 bg-white py-3 text-xs font-bold text-[#0B6B52] hover:bg-[#E2F1EC]"
                        >
                          Voir la fiche complète
                        </button>
                        <button
                          type="button"
                          onClick={() => setLevel("checkout")}
                          className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-[#0B6B52] py-3 text-xs font-bold text-white shadow-sm hover:bg-[#095944]"
                        >
                          {ctaPrimaryLabel} <ArrowRight className="h-4 w-4" />
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              )}
            </div>

            {/* Sticky Cart Bar for Restaurant */}
            {data.category === "restaurant" && cartSummary.totalItems > 0 && (
              <div className="fixed inset-x-0 bottom-0 z-30 mx-auto max-w-lg border-t border-black/10 bg-white/95 p-4 backdrop-blur-md">
                <button
                  type="button"
                  onClick={() => setLevel("checkout")}
                  className="flex w-full items-center justify-between rounded-2xl bg-[#0B6B52] px-5 py-3.5 text-sm font-bold text-white shadow-lg hover:bg-[#095944]"
                >
                  <span className="inline-flex items-center gap-2">
                    <span className="flex h-6 w-6 items-center justify-center rounded-full bg-white/20 text-xs font-extrabold">
                      {cartSummary.totalItems}
                    </span>
                    Finaliser ma commande
                  </span>
                  <span>{formatUsd(cartSummary.totalCents)} →</span>
                </button>
              </div>
            )}
          </div>
        )}

        {/* ============================================================
            NIVEAU 2 — FICHE DÉTAILLÉE DE L'OFFRE
           ============================================================ */}
        {level === "detail" && selectedOffer && (
          <div>
            {/* Multi-image Gallery */}
            <div className="relative aspect-[16/11] w-full max-w-full overflow-hidden bg-[#0E1B16]">
              {(() => {
                const gallery = getOfferGallery(selectedOffer);
                const curPath = gallery[detailImgIdx];
                const curUrl = mediaUrl(curPath, signedUrls) || heroImageUrl;
                return (
                  <>
                    {curUrl ? (
                      <img src={curUrl} alt={selectedOffer.name} className="absolute inset-0 size-full object-cover" />
                    ) : (
                      <div className="absolute inset-0 flex items-center justify-center bg-gradient-to-br from-[#0E1B16] to-[#0B6B52] text-emerald-200">
                        <Sparkles className="h-12 w-12" />
                      </div>
                    )}
                    <button
                      type="button"
                      onClick={() => setLevel("catalog")}
                      className="absolute left-4 top-4 z-10 inline-flex items-center gap-1.5 rounded-full bg-black/55 px-3.5 py-2 text-xs font-bold text-white backdrop-blur-md"
                    >
                      <ArrowLeft className="h-4 w-4" /> Catalogue
                    </button>
                    {gallery.length > 1 && (
                      <>
                        <button
                          type="button"
                          onClick={() => setDetailImgIdx((i) => (i - 1 + gallery.length) % gallery.length)}
                          className="absolute left-3 top-1/2 z-10 -translate-y-1/2 rounded-full bg-black/50 p-2 text-white"
                        >
                          <ChevronLeft className="h-5 w-5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => setDetailImgIdx((i) => (i + 1) % gallery.length)}
                          className="absolute right-3 top-1/2 z-10 -translate-y-1/2 rounded-full bg-black/50 p-2 text-white"
                        >
                          <ChevronRight className="h-5 w-5" />
                        </button>
                        <span className="absolute bottom-6 right-4 z-10 rounded-full bg-black/65 px-2.5 py-1 text-[11px] font-bold text-white">
                          {detailImgIdx + 1} / {gallery.length}
                        </span>
                      </>
                    )}
                  </>
                );
              })()}
            </div>

            <div className="-mt-4 relative space-y-4 overflow-hidden rounded-t-3xl bg-[#F6F3EC] px-4 pt-5">
              {/* Thumbnails strip if multiple photos */}
              {getOfferGallery(selectedOffer).length > 1 && (
                <div className="flex gap-2 overflow-x-auto overscroll-x-contain pb-0.5">
                  {getOfferGallery(selectedOffer).map((p, idx) => (
                    <button
                      key={p}
                      type="button"
                      onClick={() => setDetailImgIdx(idx)}
                      className={`relative h-14 w-20 shrink-0 overflow-hidden rounded-xl border-2 ${
                        idx === detailImgIdx ? "border-[#0B6B52]" : "border-transparent opacity-70"
                      }`}
                    >
                      {mediaUrl(p, signedUrls) && (
                        <img src={mediaUrl(p, signedUrls)} alt="" className="absolute inset-0 size-full object-cover" />
                      )}
                    </button>
                  ))}
                </div>
              )}

              {/* Offer title, meta & price */}
              <div className="rounded-2xl bg-white p-4 shadow-xs border border-black/5 space-y-3">
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <p className="text-[11px] font-bold uppercase tracking-wider text-[#0B6B52]">
                      {data.business_name}
                    </p>
                    <h1 className="mt-0.5 text-xl font-extrabold text-[#0E1B16]">{selectedOffer.name}</h1>
                  </div>
                  <div className="text-right">
                    <p className="text-lg font-extrabold text-[#0B6B52]">
                      {formatUsd(selectedOffer.price_cents)}
                    </p>
                    {selectedOffer.price_unit && selectedOffer.price_unit !== "item" && selectedOffer.price_unit !== "service" && (
                      <p className="text-[11px] font-medium text-neutral-500">
                        / {selectedOffer.price_unit === "night" ? "nuit" : selectedOffer.price_unit === "day" ? "jour" : selectedOffer.price_unit}
                      </p>
                    )}
                  </div>
                </div>

                {/* Structured metrics badges */}
                <div className="flex flex-wrap gap-2 text-xs font-semibold text-[#0E1B16]">
                  {getOfferAttributes(selectedOffer).view && (
                    <span className="rounded-lg bg-[#F6F3EC] px-2.5 py-1">
                      {getOfferAttributes(selectedOffer).view}
                    </span>
                  )}
                  {getOfferAttributes(selectedOffer).surface_m2 && (
                    <span className="inline-flex items-center gap-1 rounded-lg bg-[#F6F3EC] px-2.5 py-1">
                      <Maximize2 className="h-3.5 w-3.5 text-[#0B6B52]" />
                      {getOfferAttributes(selectedOffer).surface_m2} m²
                    </span>
                  )}
                  {selectedOffer.capacity && (
                    <span className="inline-flex items-center gap-1 rounded-lg bg-[#F6F3EC] px-2.5 py-1">
                      <Users className="h-3.5 w-3.5 text-[#0B6B52]" />
                      Jusqu’à {selectedOffer.capacity} pers.
                    </span>
                  )}
                  {data.category === "apartment" && (
                    <>
                      <span className="inline-flex items-center gap-1 rounded-lg bg-[#F6F3EC] px-2.5 py-1">
                        <Home className="h-3.5 w-3.5 text-[#0B6B52]" />
                        {getOfferAttributes(selectedOffer).rooms_count ?? (selectedOffer.bedrooms ?? 1) + 1} pièces
                      </span>
                      <span className="inline-flex items-center gap-1 rounded-lg bg-[#F6F3EC] px-2.5 py-1">
                        <BedDouble className="h-3.5 w-3.5 text-[#0B6B52]" />
                        {selectedOffer.bedrooms ?? 1} ch.
                      </span>
                      <span className="inline-flex items-center gap-1 rounded-lg bg-[#F6F3EC] px-2.5 py-1">
                        <Bath className="h-3.5 w-3.5 text-[#0B6B52]" />
                        {selectedOffer.bathrooms ?? 1} sdb
                      </span>
                    </>
                  )}
                  {selectedOffer.beds && (
                    <span className="inline-flex items-center gap-1 rounded-lg bg-[#F6F3EC] px-2.5 py-1">
                      <BedDouble className="h-3.5 w-3.5 text-[#0B6B52]" /> {selectedOffer.beds}
                    </span>
                  )}
                  {selectedOffer.duration_minutes && (
                    <span className="inline-flex items-center gap-1 rounded-lg bg-[#F6F3EC] px-2.5 py-1">
                      <Clock className="h-3.5 w-3.5 text-[#0B6B52]" /> {selectedOffer.duration_minutes} min
                    </span>
                  )}
                </div>

                {selectedOffer.description && (
                  <p className="text-sm leading-relaxed text-neutral-600">{selectedOffer.description}</p>
                )}
              </div>

              {/* Full Amenities Grid */}
              {selectedOfferAmenities.length > 0 && (
                <div className="rounded-2xl bg-white p-4 shadow-xs border border-black/5">
                  <h2 className="text-sm font-bold text-[#0E1B16] mb-3">Équipements & services</h2>
                  <div className="grid grid-cols-3 gap-2.5">
                    {selectedOfferAmenities.map((k) => {
                      const { label, Icon } = getAmenityIcon(k);
                      return (
                        <div key={k} className="flex flex-col items-center rounded-xl bg-[#F6F3EC] p-3 text-center">
                          <Icon className="h-5 w-5 text-[#0B6B52]" />
                          <span className="mt-1.5 text-[11px] font-semibold text-[#0E1B16] leading-tight">
                            {label}
                          </span>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* Interactive Options, Variants, Sides & Extras */}
              {getOfferOptions(selectedOffer).length > 0 && (
                <div className="rounded-2xl bg-white p-4 shadow-xs border border-black/5 space-y-3">
                  <h2 className="text-sm font-bold text-[#0E1B16]">
                    {data.category === "restaurant"
                      ? "Variantes, accompagnements & suppléments"
                      : "Options & extras"}
                  </h2>
                  <div className="space-y-2">
                    {getOfferOptions(selectedOffer).map((opt) => {
                      const qty = selectedOptsMap[opt.id] ?? 0;
                      const isIncluded = opt.kind === "included" || opt.price_cents === 0;
                      return (
                        <div
                          key={opt.id}
                          onClick={() => !isIncluded && (opt.max_qty ?? 1) <= 1 && toggleOption(opt)}
                          className={`flex items-center justify-between gap-3 rounded-xl border p-3 transition ${
                            isIncluded
                              ? "border-emerald-200 bg-[#E2F1EC]/50"
                              : qty > 0
                                ? "border-[#0B6B52] bg-[#E2F1EC] cursor-pointer"
                                : "border-[#E5E2DA] bg-[#FAF8F4] cursor-pointer hover:border-[#0B6B52]/40"
                          }`}
                        >
                          <div className="flex items-start gap-2.5 min-w-0">
                            <div
                              className={`mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-md border ${
                                isIncluded || qty > 0
                                  ? "border-[#0B6B52] bg-[#0B6B52] text-white"
                                  : "border-neutral-300 bg-white"
                              }`}
                            >
                              {(isIncluded || qty > 0) && <Check className="h-3.5 w-3.5" />}
                            </div>
                            <div className="min-w-0">
                              <p className="text-sm font-bold text-[#0E1B16]">
                                {opt.name}
                                {opt.required && (
                                  <span className="ml-1.5 rounded bg-amber-100 px-1.5 py-0.5 text-[10px] font-bold text-amber-800">
                                    Obligatoire
                                  </span>
                                )}
                              </p>
                              <p className="text-xs text-neutral-500">
                                {isIncluded
                                  ? "Inclus sans supplément"
                                  : `+${formatUsd(opt.price_cents)} ${priceModeLabel(opt.pricing_mode)}`}
                              </p>
                            </div>
                          </div>

                          {!isIncluded && (opt.max_qty ?? 1) > 1 && (
                            <div
                              className="flex items-center gap-2"
                              onClick={(e) => e.stopPropagation()}
                            >
                              <button
                                type="button"
                                onClick={() => stepOptionQty(opt, -1)}
                                className="flex h-7 w-7 items-center justify-center rounded-lg border border-neutral-300 bg-white text-[#0E1B16]"
                              >
                                <Minus className="h-3.5 w-3.5" />
                              </button>
                              <span className="w-5 text-center text-xs font-bold">{qty}</span>
                              <button
                                type="button"
                                onClick={() => stepOptionQty(opt, 1)}
                                className="flex h-7 w-7 items-center justify-center rounded-lg bg-[#0B6B52] text-white"
                              >
                                <Plus className="h-3.5 w-3.5" />
                              </button>
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              {selectedOffer.conditions && (
                <div className="rounded-2xl bg-white p-4 shadow-xs border border-black/5">
                  <h2 className="text-xs font-bold uppercase tracking-wider text-neutral-500">
                    Conditions particulières
                  </h2>
                  <p className="mt-1.5 text-xs leading-relaxed text-neutral-600">
                    {selectedOffer.conditions}
                  </p>
                </div>
              )}
            </div>

            {/* Bottom Fixed Action Bar */}
            <div className="fixed inset-x-0 bottom-0 z-30 mx-auto max-w-lg border-t border-black/10 bg-white/95 p-4 backdrop-blur-md">
              <div className="flex items-center justify-between gap-3">
                <div>
                  <p className="text-[11px] font-medium text-neutral-500">
                    {selectedOffer.offer_group === "room" || selectedOffer.offer_group === "listing"
                      ? `Estimation (${nights} nuit${nights > 1 ? "s" : ""})`
                      : "Total sélectionné"}
                  </p>
                  <p className="text-lg font-extrabold text-[#0B6B52]">
                    {formatUsd(activePricing.total_cents)}
                  </p>
                </div>
                {data.category === "restaurant" ? (
                  <button
                    type="button"
                    onClick={() => {
                      addOfferToCart(selectedOffer, selectedOptsMap);
                      setLevel("catalog");
                    }}
                    className="inline-flex items-center gap-2 rounded-2xl bg-[#0B6B52] px-6 py-3.5 text-sm font-bold text-white shadow-md hover:bg-[#095944]"
                  >
                    <Plus className="h-4 w-4" /> Ajouter au panier
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => setLevel("checkout")}
                    className="inline-flex items-center gap-2 rounded-2xl bg-[#0B6B52] px-6 py-3.5 text-sm font-bold text-white shadow-md hover:bg-[#095944]"
                  >
                    Continuer <ArrowRight className="h-4 w-4" />
                  </button>
                )}
              </div>
            </div>
          </div>
        )}

        {/* ============================================================
            NIVEAU 3 — FINALISER LA RÉSERVATION / COMMANDE (Mockup Phone #3!)
           ============================================================ */}
        {level === "checkout" && (
          <div>
            {/* Cover banner (social-style) + progress */}
            <div className="relative overflow-hidden bg-[#0E1B16] text-white">
              {heroImageUrl ? (
                <img
                  src={heroImageUrl}
                  alt=""
                  className="absolute inset-0 h-full w-full object-cover opacity-55"
                />
              ) : (
                <div className="absolute inset-0 bg-gradient-to-br from-[#0E1B16] via-[#13382C] to-[#0B6B52]" />
              )}
              <div className="absolute inset-0 bg-gradient-to-t from-[#0E1B16] via-[#0E1B16]/75 to-[#0E1B16]/35" />
              <div className="relative px-5 pb-6 pt-5">
                <div className="flex items-center justify-between">
                  <button
                    type="button"
                    onClick={() => setLevel(data.category === "restaurant" ? "catalog" : "detail")}
                    className="inline-flex items-center gap-1 rounded-full bg-black/35 px-3 py-1.5 text-xs font-semibold text-white/95 backdrop-blur-sm hover:bg-black/50"
                  >
                    <ArrowLeft className="h-3.5 w-3.5" /> Retour
                  </button>
                  <span className="rounded-full bg-black/35 px-3 py-1 text-xs font-semibold text-emerald-200 backdrop-blur-sm">
                    {data.business_name}
                  </span>
                </div>

                <h1 className="mt-5 text-center text-xl font-extrabold tracking-tight drop-shadow-sm">
                  {data.category === "restaurant" && restaurantMode === "order"
                    ? "Finaliser la commande"
                    : "Finaliser la réservation"}
                </h1>
                {locationLine && (
                  <p className="mt-1 flex items-center justify-center gap-1 text-[11px] font-medium text-white/80">
                    <MapPin className="h-3 w-3 text-emerald-300" />
                    {locationLine}
                  </p>
                )}

                <div className="mt-5 flex items-center justify-between px-2">
                  <div className="flex flex-col items-center gap-1">
                    <span className="flex h-7 w-7 items-center justify-center rounded-full bg-[#0D7A5F] text-white shadow-sm">
                      <Check className="h-4 w-4" />
                    </span>
                    <span className="text-[11px] font-semibold text-emerald-200">Choix</span>
                  </div>
                  <div className="mx-2 h-0.5 flex-1 bg-[#0D7A5F]" />
                  <div className="flex flex-col items-center gap-1">
                    <span className="flex h-7 w-7 items-center justify-center rounded-full bg-white text-xs font-extrabold text-[#0E1B16] shadow-sm">
                      2
                    </span>
                    <span className="text-[11px] font-bold text-white">Informations</span>
                  </div>
                  <div className="mx-2 h-0.5 flex-1 bg-white/25" />
                  <div className="flex flex-col items-center gap-1">
                    <span className="flex h-7 w-7 items-center justify-center rounded-full bg-white/15 text-xs font-bold text-white/60">
                      3
                    </span>
                    <span className="text-[11px] font-medium text-white/60">Confirmation</span>
                  </div>
                </div>
              </div>
            </div>

            <div className="-mt-3 relative rounded-t-3xl bg-[#F6F3EC] px-4 pt-5 space-y-4">
              {submitError && (
                <div className="rounded-2xl border border-red-200 bg-red-50 px-4 py-3 text-xs font-semibold text-red-700">
                  {submitError}
                </div>
              )}

              {/* Selected Offer Mini-Card (Hotel, Apartment, Beauty) */}
              {!(data.category === "restaurant") && selectedOffer && (
                <div className="flex min-w-0 items-center gap-3.5 overflow-hidden rounded-2xl bg-white p-3.5 shadow-xs border border-black/5">
                  <div className="relative h-16 w-20 shrink-0 overflow-hidden rounded-xl bg-neutral-100">
                    {(() => {
                      const p = getOfferGallery(selectedOffer)[0];
                      const u = mediaUrl(p, signedUrls) || heroImageUrl;
                      return u ? (
                        <img src={u} alt={selectedOffer.name} className="absolute inset-0 size-full object-cover" />
                      ) : (
                        <div className="absolute inset-0 flex items-center justify-center bg-[#E2F1EC] text-[#0B6B52]">
                          <Sparkles className="h-5 w-5" />
                        </div>
                      );
                    })()}
                  </div>
                  <div className="min-w-0 flex-1">
                    <h2 className="truncate text-sm font-extrabold text-[#0E1B16]">{selectedOffer.name}</h2>
                    <p className="text-xs text-neutral-500">
                      {[
                        getOfferAttributes(selectedOffer).view,
                        getOfferAttributes(selectedOffer).surface_m2 ? `${getOfferAttributes(selectedOffer).surface_m2} m²` : "",
                        selectedOffer.duration_minutes ? `${selectedOffer.duration_minutes} min` : "",
                      ]
                        .filter(Boolean)
                        .join(" • ") || data.business_name}
                    </p>
                    <p className="mt-0.5 text-sm font-extrabold text-[#0B6B52]">
                      {formatOfferPrice(selectedOffer)}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setLevel("catalog")}
                    className="text-xs font-bold text-[#0B6B52] underline"
                  >
                    Changer
                  </button>
                </div>
              )}

              {/* ---- METIER 1 & 2 : HÔTEL (Chambres) & APPARTEMENT ---- */}
              {(selectedOffer?.offer_group === "room" || selectedOffer?.offer_group === "listing") && (
                <div className="rounded-2xl bg-white p-4 shadow-xs border border-black/5 space-y-3.5">
                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className="text-xs font-bold text-neutral-600">Date d’arrivée</label>
                      <input
                        type="date"
                        value={arrival}
                        min={todayIso(0)}
                        onChange={(e) => {
                          setArrival(e.target.value);
                          if (departure <= e.target.value) {
                            const next = new Date(e.target.value);
                            next.setDate(next.getDate() + 1);
                            setDeparture(next.toISOString().slice(0, 10));
                          }
                        }}
                        className={`mt-1 ${inputCls}`}
                      />
                    </div>
                    <div>
                      <label className="text-xs font-bold text-neutral-600">Date de départ</label>
                      <input
                        type="date"
                        value={departure}
                        min={arrival || todayIso(1)}
                        onChange={(e) => setDeparture(e.target.value)}
                        className={`mt-1 ${inputCls}`}
                      />
                    </div>
                  </div>

                  {/* Guest Stepper (- 2 adultes +) */}
                  <div className="flex items-center justify-between rounded-xl border border-[#DFDBD2] bg-[#FAF8F4] px-3.5 py-2.5">
                    <div className="flex items-center gap-2.5">
                      <Users className="h-4 w-4 text-[#0B6B52]" />
                      <div>
                        <p className="text-[11px] font-medium text-neutral-500">Voyageurs</p>
                        <p className="text-sm font-bold text-[#0E1B16]">
                          {guests} {guests > 1 ? "adultes" : "adulte"}
                        </p>
                      </div>
                    </div>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => setGuests((g) => Math.max(1, g - 1))}
                        className="flex h-8 w-8 items-center justify-center rounded-full border border-neutral-300 bg-white text-[#0E1B16]"
                      >
                        <Minus className="h-4 w-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() => setGuests((g) => Math.min(selectedOffer.capacity || 12, g + 1))}
                        className="flex h-8 w-8 items-center justify-center rounded-full border border-neutral-300 bg-white text-[#0E1B16]"
                      >
                        <Plus className="h-4 w-4" />
                      </button>
                    </div>
                  </div>
                </div>
              )}

              {/* ---- METIER HÔTEL (Espaces & Salles) ---- */}
              {selectedOffer?.offer_group === "space" && (
                <div className="rounded-2xl bg-white p-4 shadow-xs border border-black/5 space-y-3">
                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className="text-xs font-bold text-neutral-600">Date de l’événement</label>
                      <input type="date" value={date} min={todayIso(0)} onChange={(e) => setDate(e.target.value)} className={`mt-1 ${inputCls}`} />
                    </div>
                    <div>
                      <label className="text-xs font-bold text-neutral-600">Heure de début</label>
                      <input type="time" value={time} onChange={(e) => setTime(e.target.value)} className={`mt-1 ${inputCls}`} />
                    </div>
                  </div>
                  <div>
                    <label className="text-xs font-bold text-neutral-600">Nombre de participants</label>
                    <input
                      type="number"
                      min="1"
                      max={selectedOffer.capacity || 500}
                      value={guests}
                      onChange={(e) => setGuests(Math.max(1, Number(e.target.value) || 1))}
                      className={`mt-1 ${inputCls}`}
                    />
                  </div>
                </div>
              )}

              {/* ---- METIER 3 : RESTAURANT (Commande Panier ou Table) ---- */}
              {data.category === "restaurant" && restaurantMode === "order" && (
                <div className="space-y-4">
                  {/* Cart items */}
                  <div className="rounded-2xl bg-white p-4 shadow-xs border border-black/5 space-y-3">
                    <div className="flex items-center justify-between">
                      <h2 className="text-sm font-bold text-[#0E1B16]">Votre panier ({cartSummary.totalItems})</h2>
                      <button
                        type="button"
                        onClick={() => setLevel("catalog")}
                        className="text-xs font-bold text-[#0B6B52] underline"
                      >
                        + Ajouter des plats
                      </button>
                    </div>
                    {cartSummary.items.map(({ entry, pricing }) => {
                      const thumbPath = getOfferGallery(entry.offer)[0];
                      const thumbUrl = mediaUrl(thumbPath, signedUrls);
                      return (
                        <div key={entry.key} className="flex min-w-0 items-center justify-between gap-3 overflow-hidden border-t border-neutral-100 pt-3">
                          <div className="flex min-w-0 items-center gap-3">
                            <div className="relative h-12 w-12 shrink-0 overflow-hidden rounded-xl bg-neutral-100">
                              {thumbUrl ? (
                                <img src={thumbUrl} alt="" className="absolute inset-0 size-full object-cover" />
                              ) : (
                                <div className="absolute inset-0 flex items-center justify-center text-[#0B6B52]/40">
                                  <UtensilsCrossed className="h-4 w-4" />
                                </div>
                              )}
                            </div>
                            <div className="min-w-0">
                              <p className="truncate text-sm font-bold text-[#0E1B16]">{entry.offer.name}</p>
                              <p className="text-xs font-semibold text-[#0B6B52]">{formatUsd(pricing.total_cents)}</p>
                            </div>
                          </div>
                          <div className="flex items-center gap-2">
                            <button
                              type="button"
                              onClick={() => updateCartQty(entry.key, -1)}
                              className="flex h-7 w-7 items-center justify-center rounded-lg border border-neutral-300 bg-white"
                            >
                              <Minus className="h-3.5 w-3.5" />
                            </button>
                            <span className="w-5 text-center text-xs font-bold">{entry.qty}</span>
                            <button
                              type="button"
                              onClick={() => updateCartQty(entry.key, 1)}
                              className="flex h-7 w-7 items-center justify-center rounded-lg bg-[#0B6B52] text-white"
                            >
                              <Plus className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>

                  {/* Delivery / Pickup / Dine-in mode */}
                  <div className="rounded-2xl bg-white p-4 shadow-xs border border-black/5 space-y-3">
                    <h2 className="text-sm font-bold text-[#0E1B16]">Mode de réception</h2>
                    <div className="grid grid-cols-3 gap-2">
                      {[
                        { id: "delivery", label: "Livraison" },
                        { id: "pickup", label: "Retrait" },
                        { id: "dine_in", label: "Sur place" },
                      ].map((m) => (
                        <button
                          key={m.id}
                          type="button"
                          onClick={() => setOrderFulfillment(m.id as typeof orderFulfillment)}
                          className={`rounded-xl border py-2.5 text-xs font-bold transition ${
                            orderFulfillment === m.id
                              ? "border-[#0B6B52] bg-[#E2F1EC] text-[#0B6B52]"
                              : "border-neutral-200 bg-[#FAF8F4] text-neutral-700"
                          }`}
                        >
                          {m.label}
                        </button>
                      ))}
                    </div>
                    {orderFulfillment === "delivery" && (
                      <div>
                        <label className="text-xs font-bold text-neutral-600">Adresse de livraison *</label>
                        <input
                          value={deliveryAddress}
                          onChange={(e) => setDeliveryAddress(e.target.value)}
                          placeholder="Commune, avenue, numéro, repère..."
                          className={`mt-1 ${inputCls}`}
                        />
                      </div>
                    )}
                  </div>
                </div>
              )}

              {data.category === "restaurant" && restaurantMode === "table" && (
                <div className="rounded-2xl bg-white p-4 shadow-xs border border-black/5 space-y-3.5">
                  <div className="flex items-center justify-between">
                    <h2 className="text-sm font-bold text-[#0E1B16]">Réserver une table</h2>
                    <button
                      type="button"
                      onClick={() => {
                        setRestaurantMode("order");
                        setLevel("catalog");
                      }}
                      className="text-xs font-bold text-[#0B6B52] underline"
                    >
                      Voir le menu
                    </button>
                  </div>
                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className="text-xs font-bold text-neutral-600">Date</label>
                      <input type="date" value={date} min={todayIso(0)} onChange={(e) => setDate(e.target.value)} className={`mt-1 ${inputCls}`} />
                    </div>
                    <div>
                      <label className="text-xs font-bold text-neutral-600">Couverts</label>
                      <div className="mt-1 flex items-center justify-between rounded-xl border border-[#DFDBD2] bg-white px-3 py-2">
                        <button type="button" onClick={() => setGuests((g) => Math.max(1, g - 1))}><Minus className="h-4 w-4" /></button>
                        <span className="text-sm font-bold">{guests} pers.</span>
                        <button type="button" onClick={() => setGuests((g) => Math.min(30, g + 1))}><Plus className="h-4 w-4" /></button>
                      </div>
                    </div>
                  </div>
                  <div>
                    <label className="text-xs font-bold text-neutral-600">Horaire souhaité</label>
                    <div className="mt-2 grid grid-cols-4 gap-2">
                      {TABLE_TIME_SLOTS.map((slot) => (
                        <button
                          key={slot}
                          type="button"
                          onClick={() => setTime(slot)}
                          className={`rounded-xl py-2 text-xs font-bold transition ${
                            time === slot
                              ? "bg-[#0B6B52] text-white"
                              : "bg-[#FAF8F4] text-neutral-700 border border-neutral-200"
                          }`}
                        >
                          {slot}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>
              )}

              {/* ---- METIER 4 : SALON DE BEAUTÉ (Spécialiste + Date + Créneaux) ---- */}
              {data.category === "beauty" && (
                <div className="rounded-2xl bg-white p-4 shadow-xs border border-black/5 space-y-4">
                  {/* Specialist cards */}
                  {(data.staff?.length ?? 0) > 0 && (
                    <div>
                      <label className="text-xs font-bold text-neutral-600">Choix du spécialiste</label>
                      <div className="mt-2 flex gap-2 overflow-x-auto pb-1">
                        <button
                          type="button"
                          onClick={() => setStaffId("")}
                          className={`shrink-0 rounded-xl border px-3.5 py-2.5 text-left text-xs font-bold transition ${
                            staffId === ""
                              ? "border-[#0B6B52] bg-[#E2F1EC] text-[#0B6B52]"
                              : "border-neutral-200 bg-[#FAF8F4] text-neutral-700"
                          }`}
                        >
                          <p>Indifférent</p>
                          <p className="text-[10px] font-normal opacity-75">Premier dispo</p>
                        </button>
                        {data.staff?.map((st) => (
                          <button
                            key={st.id}
                            type="button"
                            onClick={() => setStaffId(st.id)}
                            className={`shrink-0 rounded-xl border px-3.5 py-2.5 text-left text-xs font-bold transition ${
                              staffId === st.id
                                ? "border-[#0B6B52] bg-[#E2F1EC] text-[#0B6B52]"
                                : "border-neutral-200 bg-[#FAF8F4] text-neutral-700"
                            }`}
                          >
                            <p>{st.label}</p>
                            {st.specialty && (
                              <p className="text-[10px] font-normal opacity-75">{st.specialty}</p>
                            )}
                          </button>
                        ))}
                      </div>
                    </div>
                  )}

                  <div>
                    <label className="text-xs font-bold text-neutral-600">Date du rendez-vous</label>
                    <input type="date" value={date} min={todayIso(0)} onChange={(e) => setDate(e.target.value)} className={`mt-1 ${inputCls}`} />
                  </div>

                  <div>
                    <label className="text-xs font-bold text-neutral-600">Créneau horaire</label>
                    <div className="mt-2 grid grid-cols-4 gap-2">
                      {SALON_TIME_SLOTS.map((slot) => (
                        <button
                          key={slot}
                          type="button"
                          onClick={() => setTime(slot)}
                          className={`rounded-xl py-2 text-xs font-bold transition ${
                            time === slot
                              ? "bg-[#0B6B52] text-white shadow-xs"
                              : "bg-[#FAF8F4] text-neutral-700 border border-neutral-200 hover:border-[#0B6B52]/40"
                          }`}
                        >
                          {slot}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>
              )}

              {/* Options & Extras toggleable right in Checkout (Mockup Phone #3!) */}
              {data.category !== "restaurant" && getOfferOptions(selectedOffer).filter((o) => o.kind !== "included" && o.price_cents > 0).length > 0 && (
                <div className="rounded-2xl bg-white p-4 shadow-xs border border-black/5 space-y-2.5">
                  <h2 className="text-sm font-bold text-[#0E1B16]">
                    Options et extras <span className="text-xs font-normal text-neutral-500">(facultatif)</span>
                  </h2>
                  {getOfferOptions(selectedOffer)
                    .filter((o) => o.kind !== "included" && o.price_cents > 0)
                    .map((opt) => {
                      const active = (selectedOptsMap[opt.id] ?? 0) > 0;
                      return (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={() => toggleOption(opt)}
                          className={`flex w-full items-center gap-3 rounded-xl border p-3 text-left transition ${
                            active
                              ? "border-[#0B6B52] bg-[#E2F1EC]"
                              : "border-[#E5E2DA] bg-[#FAF8F4]"
                          }`}
                        >
                          <span
                            className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-md border ${
                              active ? "border-[#0B6B52] bg-[#0B6B52] text-white" : "border-neutral-300 bg-white"
                            }`}
                          >
                            {active && <Check className="h-3.5 w-3.5" />}
                          </span>
                          <div className="flex-1 min-w-0">
                            <p className="text-sm font-bold text-[#0E1B16]">{opt.name}</p>
                            <p className="text-xs text-neutral-500">
                              +{formatUsd(opt.price_cents)} {priceModeLabel(opt.pricing_mode)}
                            </p>
                          </div>
                        </button>
                      );
                    })}
                </div>
              )}

              {/* Vos informations */}
              <div className="rounded-2xl bg-white p-4 shadow-xs border border-black/5 space-y-3">
                <h2 className="text-sm font-bold text-[#0E1B16]">Vos informations</h2>
                <div className="relative">
                  <User className="pointer-events-none absolute left-3.5 top-3.5 h-4 w-4 text-neutral-400" />
                  <input
                    value={customerName}
                    onChange={(e) => setCustomerName(e.target.value)}
                    placeholder="Nom complet *"
                    className={`${inputCls} pl-10`}
                  />
                </div>
                <div className="relative">
                  <Phone className="pointer-events-none absolute left-3.5 top-3.5 h-4 w-4 text-neutral-400" />
                  <input
                    value={customerPhone}
                    onChange={(e) => {
                      setCustomerPhone(e.target.value);
                      setPaymentPhone(e.target.value);
                    }}
                    placeholder="Numéro WhatsApp (ex. +243 81 234 56 78) *"
                    className={`${inputCls} pl-10`}
                  />
                </div>

                {/* Extra dynamic Form Builder fields */}
                {extraFormFields.map((field) => (
                  <div key={field.id}>
                    <label className="text-xs font-bold text-neutral-600">
                      {field.label} {field.required ? "*" : ""}
                    </label>
                    {field.type === "select" && field.options?.length ? (
                      <select
                        value={customAnswers[field.id] ?? ""}
                        onChange={(e) => setCustomAnswers((prev) => ({ ...prev, [field.id]: e.target.value }))}
                        className={`mt-1 ${inputCls}`}
                      >
                        <option value="">Choisir...</option>
                        {field.options.map((o) => (
                          <option key={o} value={o}>{o}</option>
                        ))}
                      </select>
                    ) : field.type === "textarea" ? (
                      <textarea
                        rows={2}
                        value={customAnswers[field.id] ?? ""}
                        onChange={(e) => setCustomAnswers((prev) => ({ ...prev, [field.id]: e.target.value }))}
                        placeholder={field.placeholder ?? ""}
                        className={`mt-1 ${inputCls}`}
                      />
                    ) : (
                      <input
                        type={field.type === "number" ? "number" : "text"}
                        value={customAnswers[field.id] ?? ""}
                        onChange={(e) => setCustomAnswers((prev) => ({ ...prev, [field.id]: e.target.value }))}
                        placeholder={field.placeholder ?? ""}
                        className={`mt-1 ${inputCls}`}
                      />
                    )}
                  </div>
                ))}

                <textarea
                  rows={2}
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder="Demande particulière ou commentaire (facultatif)"
                  className={inputCls}
                />
              </div>

              {/* Financial Recap (Mockup Phone #3!) */}
              <div className="rounded-2xl bg-white p-4 shadow-xs border border-black/5 space-y-2">
                <h2 className="text-sm font-bold text-[#0E1B16]">Récapitulatif</h2>
                {data.category === "restaurant" && restaurantMode === "order" ? (
                  <>
                    {cartSummary.items.map(({ entry, pricing }) => (
                      <div key={entry.key} className="flex items-center justify-between text-xs text-neutral-600">
                        <span>{entry.offer.name} × {entry.qty}</span>
                        <span className="font-bold text-[#0E1B16]">{formatUsd(pricing.total_cents)}</span>
                      </div>
                    ))}
                    <div className="flex items-center justify-between border-t border-neutral-100 pt-2.5 text-base font-extrabold text-[#0E1B16]">
                      <span>Total à payer</span>
                      <span className="text-[#0B6B52]">{formatUsd(cartSummary.totalCents)}</span>
                    </div>
                  </>
                ) : data.category === "restaurant" && restaurantMode === "table" ? (
                  <p className="text-xs text-neutral-600">
                    Table pour <strong>{guests} personne(s)</strong> le <strong>{date}</strong> à <strong>{time}</strong> — réservation gratuite.
                  </p>
                ) : (
                  <>
                    {activePricing.lines.map((line, idx) => (
                      <div key={idx} className="flex items-center justify-between text-xs text-neutral-600">
                        <span>{line.label}</span>
                        <span className="font-bold text-[#0E1B16]">{formatUsd(line.amount_cents)}</span>
                      </div>
                    ))}
                    <div className="flex items-center justify-between border-t border-neutral-100 pt-2.5 text-base font-extrabold text-[#0E1B16]">
                      <span>Total à payer</span>
                      <span className="text-[#0B6B52]">{formatUsd(activePricing.total_cents)}</span>
                    </div>
                  </>
                )}
              </div>

              {/* Primary CTA */}
              <button
                type="button"
                disabled={submitting}
                onClick={() => void handleConfirmSubmission()}
                className="flex w-full items-center justify-center gap-2 rounded-2xl bg-[#0B6B52] py-4 text-sm font-extrabold text-white shadow-lg hover:bg-[#095944] disabled:opacity-50"
              >
                <CheckCircle2 className="h-5 w-5" />
                {submitting
                  ? "Validation en cours..."
                  : data.category === "restaurant" && restaurantMode === "order"
                    ? "Confirmer la commande"
                    : "Confirmer la réservation"}
              </button>
            </div>
          </div>
        )}

        {/* ============================================================
            NIVEAU 4 — CONFIRMATION & PAIEMENT MOBILE MONEY
           ============================================================ */}
        {level === "confirmed" && result && (
          <div>
            <div className="bg-[#0E1B16] px-5 pb-8 pt-8 text-center text-white">
              <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-full bg-[#0D7A5F] text-white shadow-lg ring-4 ring-[#0D7A5F]/25">
                <CheckCircle2 className="h-9 w-9" />
              </div>
              <h1 className="mt-4 text-2xl font-extrabold tracking-tight">Demande enregistrée</h1>
              <p className="mt-2 text-sm text-emerald-100/90">
                Votre confirmation a été transmise à l’établissement.
              </p>
              <p className="mt-3 inline-flex items-center gap-2 rounded-full bg-black/25 px-4 py-1.5 text-xs text-emerald-100">
                Référence
                <span className="font-mono text-sm font-bold tracking-wide text-white">{result.reference}</span>
              </p>
            </div>

            <div className="-mt-4 relative rounded-t-3xl bg-[#F6F3EC] px-4 pt-6 space-y-4">
              <div className="rounded-2xl bg-white p-5 shadow-xs border border-black/5 space-y-2.5">
                <div className="flex items-center justify-between text-xs text-neutral-500">
                  <span>Établissement</span>
                  <span className="font-bold text-[#0E1B16]">{data.business_name}</span>
                </div>
                <div className="flex items-center justify-between text-xs text-neutral-500">
                  <span>Client</span>
                  <span className="font-bold text-[#0E1B16]">{customerName}</span>
                </div>
                {result.total_cents > 0 && (
                  <div className="flex items-center justify-between border-t border-neutral-100 pt-2.5 text-sm font-extrabold">
                    <span>Total validé</span>
                    <span className="text-[#0B6B52]">{formatUsd(result.total_cents)}</span>
                  </div>
                )}
              </div>

              {/* Mobile Money Payment Module if required/enabled */}
              {result.payment_required && result.payment_intent_id && (
                <div className="rounded-2xl bg-white p-5 shadow-xs border border-[#0B6B52]/20 space-y-4">
                  <div className="flex items-center gap-2">
                    <CreditCard className="h-5 w-5 text-[#0B6B52]" />
                    <h2 className="text-sm font-extrabold text-[#0E1B16]">
                      Paiement Mobile Money ({formatUsd(result.payment_amount_cents)})
                    </h2>
                  </div>

                  {!paymentState ? (
                    <>
                      <div className="grid grid-cols-2 gap-2">
                        {MOBILE_MONEY_OPERATORS.map((op) => (
                          <button
                            key={op.id}
                            type="button"
                            onClick={() => setPaymentOperator(op.id)}
                            className={`rounded-xl border px-3 py-2.5 text-xs font-bold transition ${
                              paymentOperator === op.id
                                ? "border-[#0B6B52] bg-[#E2F1EC] text-[#0B6B52]"
                                : "border-neutral-200 bg-[#FAF8F4] text-neutral-700"
                            }`}
                          >
                            {op.label}
                          </button>
                        ))}
                      </div>
                      <input
                        value={paymentPhone}
                        onChange={(e) => setPaymentPhone(e.target.value)}
                        placeholder="Numéro Mobile Money"
                        className={inputCls}
                      />
                      <button
                        type="button"
                        disabled={paymentBusy}
                        onClick={() => void initiateMobileMoney()}
                        className="w-full rounded-xl bg-[#0B6B52] py-3 text-xs font-extrabold text-white hover:bg-[#095944] disabled:opacity-50"
                      >
                        {paymentBusy ? "Initiation..." : "Payer maintenant via Mobile Money"}
                      </button>
                    </>
                  ) : (
                    <div className="space-y-3 rounded-xl bg-[#FAF8F4] p-4 border border-neutral-200">
                      <p className="text-xs font-bold text-[#0B6B52]">
                        {PAYMENT_STATUS_LABELS[paymentState.status] ?? paymentState.status}
                      </p>
                      <p className="text-xs text-neutral-700">{paymentState.instructions}</p>
                      {paymentState.ussd_code && (
                        <p className="rounded-lg bg-white px-3 py-2 font-mono text-xs font-bold text-[#0E1B16] border">
                          Code USSD : {paymentState.ussd_code}
                        </p>
                      )}
                      {paymentState.status !== "paid" && (
                        <button
                          type="button"
                          disabled={paymentBusy}
                          onClick={() => void refreshPaymentStatus()}
                          className="inline-flex items-center gap-1.5 rounded-xl border border-[#0B6B52] px-3.5 py-2 text-xs font-bold text-[#0B6B52]"
                        >
                          <RefreshCw className={`h-3.5 w-3.5 ${paymentBusy ? "animate-spin" : ""}`} />
                          Vérifier la confirmation serveur
                        </button>
                      )}
                    </div>
                  )}
                </div>
              )}

              <div className="space-y-2.5">
                {whatsappConfigured && whatsappUrl ? (
                  <a
                    href={whatsappUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="flex w-full items-center justify-center gap-2 rounded-2xl bg-[#0B6B52] py-4 text-sm font-extrabold text-white shadow-lg transition-all duration-300 ease-[cubic-bezier(0.32,0.72,0,1)] hover:bg-[#095944] active:scale-[0.98]"
                  >
                    <Phone className="h-5 w-5" />
                    Continuer sur WhatsApp
                  </a>
                ) : (
                  <button
                    type="button"
                    disabled
                    className="flex w-full cursor-not-allowed items-center justify-center gap-2 rounded-2xl bg-neutral-200 py-4 text-sm font-bold text-neutral-500"
                  >
                    <Phone className="h-5 w-5" />
                    Continuer sur WhatsApp
                  </button>
                )}
                {!whatsappConfigured && (
                  <p className="text-center text-[11px] text-neutral-500">
                    Lien WhatsApp indisponible — contactez NEXORA depuis votre conversation habituelle.
                  </p>
                )}
                {whatsappConfigured && whatsappUrl && whatsappRedirectSec !== null && whatsappRedirectSec >= 0 && (
                  <p className="rounded-xl bg-[#E2F1EC] px-3 py-2 text-center text-[11px] font-semibold text-[#0B6B52]">
                    Redirection automatique vers WhatsApp
                    {whatsappRedirectSec > 0 ? ` dans ${whatsappRedirectSec} s…` : "…"}
                  </p>
                )}
              </div>

              <div className="rounded-2xl border border-[#0B6B52]/15 bg-[#E2F1EC]/80 p-4 text-center text-xs leading-relaxed font-medium text-[#0B6B52]">
                L’établissement a reçu votre demande dans son tableau de bord NEXORA. Vous pouvez fermer cette page après avoir rejoint WhatsApp.
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
