import { createFileRoute } from "@tanstack/react-router";
import {
  ArrowLeft,
  ArrowRight,
  BedDouble,
  Building2,
  Calendar,
  CheckCircle2,
  Clock,
  CreditCard,
  FileText,
  Home,
  Minus,
  Plus,
  RefreshCw,
  Scissors,
  ShieldCheck,
  ShoppingBag,
  Sparkles,
  Users,
  UtensilsCrossed,
} from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import {
  MOBILE_MONEY_OPERATORS,
  buildOfferActionLabel,
  defaultFormSchemaForCategory,
  type FormField,
  type FormSchema,
  type JourneyPrefill,
  type UnifiedCatalogOffer,
} from "../../packages/nexora-protocol/src/journey";
import { Button } from "@/components/ui/button";
import { getSupabase } from "@/lib/supabase/client";

export const Route = createFileRoute("/r/$token")({ component: BookingFormPage });

type StaffOption = { id: string; label: string };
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

const fieldClass =
  "w-full rounded-xl border border-input bg-background px-3.5 py-2.5 text-sm shadow-xs outline-none transition focus:border-primary focus:ring-2 focus:ring-primary/20";

const money = new Intl.NumberFormat("fr-FR", { style: "currency", currency: "USD" });

function formatPrice(cents: number, maxCents?: number | null, unit?: string) {
  const base = money.format((cents || 0) / 100);
  const range = maxCents && maxCents > cents ? ` – ${money.format(maxCents / 100)}` : "";
  const suffix = unit === "night" ? " / nuit" : unit === "day" ? " / jour" : "";
  return `${base}${range}${suffix}`;
}

function diffNights(arrival: string, departure: string): number {
  if (!arrival || !departure) return 0;
  const a = Date.parse(arrival);
  const d = Date.parse(departure);
  if (!Number.isFinite(a) || !Number.isFinite(d) || d <= a) return 0;
  return Math.round((d - a) / 86_400_000);
}

const PAYMENT_STATUS_LABELS: Record<string, string> = {
  pending: "En attente d'initiation",
  initiated: "Initié — validez sur votre téléphone",
  verifying: "En cours de vérification serveur",
  paid: "Payé (confirmé par le prestataire)",
  failed: "Échoué — vous pouvez réessayer",
  expired: "Expiré",
  refunded: "Remboursé",
};

function BookingFormPage() {
  const { token } = Route.useParams();
  const [data, setData] = useState<FormTokenData | null>(null);
  const [imageUrls, setImageUrls] = useState<Record<string, string>>({});
  const [menuPdfUrl, setMenuPdfUrl] = useState<string>("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // 4-step journey state: 1 = Offer selection, 2 = Dynamic Form, 3 = Summary, 4 = Confirmation / Payment
  const [step, setStep] = useState<1 | 2 | 3 | 4>(1);

  // Selection state
  const [restaurantMode, setRestaurantMode] = useState<"reservation" | "order">("reservation");
  const [hotelTab, setHotelTab] = useState<"room" | "space">("room");
  const [selectedOfferId, setSelectedOfferId] = useState<string>("");
  const [cart, setCart] = useState<Record<string, number>>({});

  // Core form fields (auto-prefilled from WhatsApp text or voice note!)
  const [customerName, setCustomerName] = useState("");
  const [contact, setContact] = useState("");
  const [date, setDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [time, setTime] = useState("19:00");
  const [arrival, setArrival] = useState(() => new Date().toISOString().slice(0, 10));
  const [departure, setDeparture] = useState(() => new Date(Date.now() + 86_400_000).toISOString().slice(0, 10));
  const [guests, setGuests] = useState("2");
  const [staffId, setStaffId] = useState("");
  const [orderMode, setOrderMode] = useState<"dine_in" | "pickup" | "delivery">("pickup");
  const [occasion, setOccasion] = useState("");
  const [seatingPreference, setSeatingPreference] = useState("");
  const [specialRequests, setSpecialRequests] = useState("");

  // Dynamic Form Builder answers
  const [customAnswers, setCustomAnswers] = useState<Record<string, unknown>>({});

  // Submission & Mobile Money Payment
  const [submitting, setSubmitting] = useState(false);
  const [submitResult, setSubmitResult] = useState<SubmitResult | null>(null);
  const [payCountry, setPayCountry] = useState("CD");
  const [payOperator, setPayOperator] = useState("mpesa");
  const [payPhone, setPayPhone] = useState("");
  const [payBusy, setPayBusy] = useState(false);
  const [paymentState, setPaymentState] = useState<PaymentState | null>(null);

  useEffect(() => {
    const supabase = getSupabase();
    if (!supabase) {
      setError("Service indisponible.");
      setLoading(false);
      return;
    }
    let active = true;
    void supabase.rpc("get_booking_form_token", { p_token: token }).then(async ({ data: res, error: rpcError }) => {
      if (!active) return;
      if (rpcError || !res) {
        setError(rpcError?.message || "Ce lien n’est plus valide ou a déjà été utilisé.");
        setLoading(false);
        return;
      }
      const payload = res as FormTokenData;
      setData(payload);

      // Apply prefilled data from WhatsApp text or voice note (NEVER make customer repeat!)
      const pre = payload.prefilled_data ?? {};
      if (pre.customer_name) setCustomerName(pre.customer_name);
      const initialPhone = pre.contact || payload.customer_phone || "";
      setContact(initialPhone);
      setPayPhone(initialPhone);
      if (pre.date) setDate(pre.date);
      if (pre.time) setTime(pre.time);
      if (pre.arrival) setArrival(pre.arrival);
      if (pre.departure) setDeparture(pre.departure);
      if (pre.guests) setGuests(String(pre.guests));
      if (pre.mode) {
        setOrderMode(pre.mode);
        if (payload.category === "restaurant") setRestaurantMode("order");
      }
      if (pre.adults) setCustomAnswers((prev) => ({ ...prev, adults: pre.adults, occupants: pre.adults }));
      if (pre.children !== undefined) setCustomAnswers((prev) => ({ ...prev, children: pre.children }));

      const catalog = Array.isArray(payload.catalog) ? payload.catalog : [];
      if (payload.offer_group === "space") setHotelTab("space");
      if (payload.category === "restaurant" && (payload.offer_group === "menu" || payload.offer_id)) {
        setRestaurantMode("order");
      }
      if (payload.offer_id) {
        setSelectedOfferId(payload.offer_id);
        const picked = catalog.find((o) => o.id === payload.offer_id);
        if (picked?.offer_group === "space") setHotelTab("space");
        if (payload.category === "restaurant" && picked?.offer_kind === "menu_item") {
          setCart({ [picked.id]: 1 });
          setRestaurantMode("order");
        }
        // Jump straight to Step 2 when the customer already picked an offer on WhatsApp!
        setStep(2);
      } else if (payload.category === "restaurant" && catalog.length === 0) {
        setStep(2);
      }

      // Sign storage images for offer cards + optional Menu PDF
      const paths = catalog.map((o) => o.image_path).filter(Boolean);
      const signedMap: Record<string, string> = {};
      await Promise.all(
        paths.map(async (p) => {
          const { data: signed } = await supabase.storage.from("business-media").createSignedUrl(p, 3600);
          if (signed?.signedUrl) signedMap[p] = signed.signedUrl;
        }),
      );
      if (payload.menu_pdf_path) {
        const { data: pdfSigned } = await supabase.storage.from("business-media").createSignedUrl(payload.menu_pdf_path, 3600);
        if (pdfSigned?.signedUrl && active) setMenuPdfUrl(pdfSigned.signedUrl);
      }
      if (active) {
        setImageUrls(signedMap);
        setLoading(false);
      }
    });
    return () => { active = false; };
  }, [token]);

  const catalog = useMemo(() => (Array.isArray(data?.catalog) ? data.catalog : []), [data]);
  const hotelRooms = useMemo(() => catalog.filter((o) => o.offer_group === "room"), [catalog]);
  const hotelSpaces = useMemo(() => catalog.filter((o) => o.offer_group === "space"), [catalog]);

  const visibleOffers = useMemo(() => {
    if (!data) return [];
    if (data.category === "hotel") return hotelTab === "space" ? hotelSpaces : hotelRooms;
    return catalog;
  }, [data, hotelTab, hotelRooms, hotelSpaces, catalog]);

  const selectedOffer = useMemo(
    () => catalog.find((o) => o.id === selectedOfferId) ?? null,
    [catalog, selectedOfferId],
  );

  const activeSchema: FormSchema | null = useMemo(() => {
    if (!data) return null;
    if (data.form_schema && Array.isArray(data.form_schema.sections) && data.form_schema.sections.length > 0) {
      return data.form_schema;
    }
    const group = data.category === "hotel" ? hotelTab : "";
    return defaultFormSchemaForCategory(data.business_id, data.category, group);
  }, [data, hotelTab]);

  const cartItems = useMemo(
    () =>
      catalog
        .filter((o) => (cart[o.id] ?? 0) > 0)
        .map((o) => ({ offer: o, quantity: cart[o.id] ?? 0 })),
    [catalog, cart],
  );

  const nights = useMemo(() => diffNights(arrival, departure), [arrival, departure]);

  const estimatedTotalCents = useMemo(() => {
    if (!data) return 0;
    if (data.category === "restaurant" && restaurantMode === "order") {
      return cartItems.reduce((sum, item) => sum + item.offer.price_cents * item.quantity, 0);
    }
    if (!selectedOffer) return 0;
    if (selectedOffer.price_unit === "night") {
      return selectedOffer.price_cents * Math.max(nights, 1);
    }
    return selectedOffer.price_cents;
  }, [data, restaurantMode, cartItems, selectedOffer, nights]);

  const isFieldVisible = (field: FormField): boolean => {
    if (!field.enabled) return false;
    if (!field.show_if?.field_key) return true;
    const key = field.show_if.field_key;
    const val = key === "mode" ? orderMode : customAnswers[key];
    return String(val ?? "").toLowerCase() === field.show_if.equals.toLowerCase();
  };

  function validateStep2(): string | null {
    if (!data) return "Données indisponibles";
    if (customerName.trim().length < 2) return "Veuillez indiquer votre nom complet.";
    if (data.category === "hotel" && hotelTab === "room") {
      if (!selectedOfferId) return "Sélectionnez une chambre.";
      if (nights <= 0) return "La date de départ doit être postérieure à la date d'arrivée.";
    }
    if (data.category === "hotel" && hotelTab === "space") {
      if (!selectedOfferId) return "Sélectionnez un espace ou une salle.";
      if (!date) return "Indiquez la date de l'événement.";
    }
    if (data.category === "apartment") {
      if (!selectedOfferId) return "Sélectionnez un logement.";
      if (nights <= 0) return "La date de départ doit être postérieure à la date d'arrivée.";
    }
    if (data.category === "beauty") {
      if (!selectedOfferId) return "Sélectionnez une prestation.";
      if (!date || !time) return "Choisissez la date et l'heure du rendez-vous.";
    }
    if (data.category === "restaurant" && restaurantMode === "order" && cartItems.length === 0) {
      return "Ajoutez au moins un plat à votre commande.";
    }
    if (activeSchema) {
      for (const sec of activeSchema.sections) {
        for (const f of sec.fields) {
          if (!isFieldVisible(f) || !f.required) continue;
          const v = customAnswers[f.key];
          if (v === undefined || v === null || (typeof v === "string" && !v.trim()) || (Array.isArray(v) && v.length === 0)) {
            return `Le champ « ${f.label} » est obligatoire.`;
          }
        }
      }
    }
    return null;
  }

  function goToSummary() {
    const err = validateStep2();
    if (err) {
      setError(err);
      return;
    }
    setError(null);
    setStep(3);
  }

  async function confirmAndSubmit() {
    if (!data) return;
    const supabase = getSupabase();
    if (!supabase) return;
    setSubmitting(true);
    setError(null);
    try {
      let payload: Record<string, unknown>;
      if (data.category === "restaurant" && restaurantMode === "order") {
        payload = {
          kind: "order",
          mode: orderMode,
          items: cartItems.map((c) => ({ menu_item_id: c.offer.id, quantity: c.quantity })),
          contact: contact.trim(),
          special_requests: specialRequests.trim(),
          custom_answers: customAnswers,
        };
      } else if (data.category === "restaurant") {
        payload = {
          kind: "reservation",
          date,
          time,
          guests: Number(guests) || 2,
          occasion: occasion.trim(),
          seating_preference: seatingPreference.trim(),
          special_requests: specialRequests.trim(),
          contact: contact.trim(),
          custom_answers: customAnswers,
        };
      } else if (data.category === "hotel" && hotelTab === "space") {
        payload = {
          kind: "hotel_space",
          offer_id: selectedOfferId,
          date,
          time,
          guests: Number(guests) || 20,
          contact: contact.trim(),
          special_requests: specialRequests.trim(),
          custom_answers: customAnswers,
        };
      } else if (data.category === "hotel" || data.category === "apartment") {
        payload = {
          kind: "reservation",
          offer_id: selectedOfferId,
          arrival,
          departure,
          contact: contact.trim(),
          special_requests: specialRequests.trim(),
          custom_answers: customAnswers,
        };
      } else {
        payload = {
          kind: "reservation",
          offer_id: selectedOfferId,
          staff_id: staffId,
          date,
          time,
          contact: contact.trim(),
          special_requests: specialRequests.trim(),
          custom_answers: customAnswers,
        };
      }

      const { data: res, error: rpcError } = await supabase.rpc("submit_booking_form_token", {
        p_token: token,
        p_customer_name: customerName.trim(),
        p_payload: payload,
      });
      if (rpcError || !res) throw new Error(rpcError?.message || "Enregistrement impossible");
      const result = res as SubmitResult;
      setSubmitResult(result);
      setStep(4);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Enregistrement impossible");
    } finally {
      setSubmitting(false);
    }
  }

  async function initiateMobileMoney() {
    if (!submitResult?.payment_intent_id) return;
    const supabase = getSupabase();
    if (!supabase) return;
    setPayBusy(true);
    setError(null);
    try {
      const { data: res, error: rpcError } = await supabase.rpc("initiate_mobile_money_payment", {
        p_intent_id: submitResult.payment_intent_id,
        p_country: payCountry,
        p_operator: payOperator,
        p_phone: payPhone.trim(),
      });
      if (rpcError || !res) throw new Error(rpcError?.message || "Initiation impossible");
      setPaymentState(res as PaymentState);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Initiation Mobile Money impossible");
    } finally {
      setPayBusy(false);
    }
  }

  async function refreshPaymentStatus() {
    if (!submitResult?.payment_intent_id) return;
    const supabase = getSupabase();
    if (!supabase) return;
    setPayBusy(true);
    try {
      const { data: res } = await supabase.rpc("get_payment_intent_status", {
        p_intent_id: submitResult.payment_intent_id,
      });
      if (res) setPaymentState(res as PaymentState);
    } finally {
      setPayBusy(false);
    }
  }

  if (loading) {
    return (
      <main className="flex min-h-screen items-center justify-center bg-gradient-to-b from-background to-secondary/30 p-4">
        <div className="flex flex-col items-center gap-3 text-center">
          <div className="h-9 w-9 animate-spin rounded-full border-2 border-primary border-t-transparent" />
          <p className="text-sm text-muted-foreground">Chargement de votre espace interactif NEXORA…</p>
        </div>
      </main>
    );
  }

  if (!data) {
    return (
      <main className="flex min-h-screen items-center justify-center bg-background p-4">
        <div className="max-w-md rounded-2xl border border-border bg-card p-6 text-center shadow-sm">
          <h1 className="text-lg font-semibold">Lien indisponible</h1>
          <p className="mt-2 text-sm text-muted-foreground">{error || "Ce lien a expiré ou a déjà été utilisé."}</p>
          <p className="mt-4 text-xs text-muted-foreground">Retournez sur votre conversation WhatsApp NEXORA pour recevoir un nouveau lien.</p>
        </div>
      </main>
    );
  }

  const place = [data.commune, data.city].filter(Boolean).join(", ");
  const stepLabels = [
    { num: 1, label: "Offre" },
    { num: 2, label: "Détails" },
    { num: 3, label: "Récapitulatif" },
    { num: 4, label: submitResult?.payment_required ? "Paiement" : "Confirmé" },
  ];

  const allowedOperators = activeSchema?.mobile_money_operators?.length
    ? MOBILE_MONEY_OPERATORS.filter((op) => activeSchema.mobile_money_operators.includes(op.id))
    : MOBILE_MONEY_OPERATORS;

  return (
    <main className="min-h-screen bg-gradient-to-b from-secondary/30 via-background to-background pb-16">
      {/* Premium mobile-first sticky header */}
      <header className="sticky top-0 z-20 border-b border-border/80 bg-background/90 backdrop-blur-md">
        <div className="mx-auto flex max-w-2xl items-center justify-between gap-3 px-4 py-3">
          <div>
            <p className="text-[11px] font-semibold uppercase tracking-wider text-primary">NEXORA · Réservation & Commande</p>
            <h1 className="text-base font-bold leading-tight">{data.business_name}</h1>
            {place ? <p className="text-xs text-muted-foreground">{place}</p> : null}
          </div>
          {menuPdfUrl ? (
            <a
              href={menuPdfUrl}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1.5 rounded-full border border-border bg-card px-3 py-1.5 text-xs font-medium hover:bg-muted"
            >
              <FileText className="h-3.5 w-3.5 text-primary" />Menu PDF
            </a>
          ) : null}
        </div>
        {/* Progress bar */}
        <div className="mx-auto max-w-2xl px-4 pb-3">
          <div className="grid grid-cols-4 gap-1.5">
            {stepLabels.map((s) => (
              <div key={s.num} className="space-y-1">
                <div className={`h-1.5 rounded-full transition-colors ${step >= s.num ? "bg-primary" : "bg-muted"}`} />
                <p className={`text-[10px] font-medium ${step === s.num ? "text-primary" : "text-muted-foreground"}`}>
                  {s.num}. {s.label}
                </p>
              </div>
            ))}
          </div>
        </div>
      </header>

      <div className="mx-auto max-w-2xl space-y-5 px-4 pt-5">
        {data.form_config?.instructions || activeSchema?.description ? (
          <div className="rounded-2xl border border-primary/20 bg-primary/5 p-3.5 text-xs text-foreground">
            {data.form_config?.instructions || activeSchema?.description}
          </div>
        ) : null}

        {error ? (
          <div className="rounded-xl border border-destructive/30 bg-destructive/10 p-3 text-sm text-destructive">
            {error}
          </div>
        ) : null}

        {/* ÉTAPE 1 — SÉLECTION VISUELLE & CARROUSEL DES OFFRES */}
        {step === 1 ? (
          <section className="space-y-4">
            {data.category === "hotel" ? (
              <div className="grid grid-cols-2 gap-2 rounded-2xl bg-muted/60 p-1.5">
                <button
                  type="button"
                  onClick={() => { setHotelTab("room"); setSelectedOfferId(""); }}
                  className={`flex items-center justify-center gap-2 rounded-xl py-2.5 text-xs font-semibold transition ${
                    hotelTab === "room" ? "bg-background text-foreground shadow-xs" : "text-muted-foreground"
                  }`}
                >
                  <BedDouble className="h-4 w-4" />Chambres ({hotelRooms.length})
                </button>
                <button
                  type="button"
                  onClick={() => { setHotelTab("space"); setSelectedOfferId(""); }}
                  className={`flex items-center justify-center gap-2 rounded-xl py-2.5 text-xs font-semibold transition ${
                    hotelTab === "space" ? "bg-background text-foreground shadow-xs" : "text-muted-foreground"
                  }`}
                >
                  <Building2 className="h-4 w-4" />Espaces & salles ({hotelSpaces.length})
                </button>
              </div>
            ) : null}

            {data.category === "restaurant" ? (
              <div className="grid grid-cols-2 gap-2 rounded-2xl bg-muted/60 p-1.5">
                <button
                  type="button"
                  onClick={() => setRestaurantMode("reservation")}
                  className={`flex items-center justify-center gap-2 rounded-xl py-2.5 text-xs font-semibold transition ${
                    restaurantMode === "reservation" ? "bg-background text-foreground shadow-xs" : "text-muted-foreground"
                  }`}
                >
                  <UtensilsCrossed className="h-4 w-4" />Réserver une table
                </button>
                {data.form_config?.allow_orders !== false ? (
                  <button
                    type="button"
                    onClick={() => setRestaurantMode("order")}
                    className={`flex items-center justify-center gap-2 rounded-xl py-2.5 text-xs font-semibold transition ${
                      restaurantMode === "order" ? "bg-background text-foreground shadow-xs" : "text-muted-foreground"
                    }`}
                  >
                    <ShoppingBag className="h-4 w-4" />Commander ({cartItems.reduce((s, i) => s + i.quantity, 0)})
                  </button>
                ) : null}
              </div>
            ) : null}

            {data.category === "restaurant" && restaurantMode === "reservation" ? (
              <div className="rounded-2xl border border-border bg-card p-6 text-center shadow-xs">
                <UtensilsCrossed className="mx-auto h-8 w-8 text-primary" />
                <h2 className="mt-3 text-base font-semibold">Réservation de table</h2>
                <p className="mt-1 text-sm text-muted-foreground">
                  Indiquez votre date, votre heure, le nombre de convives et vos préférences à l’étape suivante.
                </p>
                <Button className="mt-5 w-full sm:w-auto" onClick={() => setStep(2)}>
                  Continuer vers le formulaire <ArrowRight className="ml-2 h-4 w-4" />
                </Button>
              </div>
            ) : visibleOffers.length === 0 ? (
              <div className="rounded-2xl border border-border bg-card p-6 text-center">
                <p className="text-sm font-medium">Aucune offre disponible dans cette catégorie pour le moment.</p>
                <p className="mt-1 text-xs text-muted-foreground">
                  Vous pouvez essayer une autre catégorie ou contacter l’établissement.
                </p>
              </div>
            ) : (
              <>
                {/* Visual mobile-first card grid / carousel */}
                <div className="grid gap-4 sm:grid-cols-2">
                  {visibleOffers.map((offer) => {
                    const img = offer.image_path ? imageUrls[offer.image_path] : "";
                    const isOrder = data.category === "restaurant" && restaurantMode === "order";
                    const qty = cart[offer.id] ?? 0;
                    const isSelected = isOrder ? qty > 0 : selectedOfferId === offer.id;
                    return (
                      <article
                        key={offer.id}
                        className={`overflow-hidden rounded-2xl border bg-card shadow-xs transition ${
                          isSelected ? "border-primary ring-2 ring-primary/20" : "border-border hover:border-primary/40"
                        }`}
                      >
                        <div className="relative aspect-[16/10] w-full bg-muted">
                          {img ? (
                            <img src={img} alt={offer.name} className="h-full w-full object-cover" />
                          ) : (
                            <div className="flex h-full w-full items-center justify-center text-muted-foreground">
                              {offer.offer_kind === "room_type" ? <BedDouble className="h-8 w-8 opacity-40" /> :
                                offer.offer_kind === "hotel_space" ? <Building2 className="h-8 w-8 opacity-40" /> :
                                offer.offer_kind === "beauty_service" ? <Scissors className="h-8 w-8 opacity-40" /> :
                                offer.offer_kind === "listing" ? <Home className="h-8 w-8 opacity-40" /> :
                                <UtensilsCrossed className="h-8 w-8 opacity-40" />}
                            </div>
                          )}
                          <span className="absolute right-2.5 top-2.5 rounded-full bg-background/90 px-2.5 py-1 text-xs font-bold shadow-xs backdrop-blur">
                            {formatPrice(offer.price_cents, offer.max_price_cents, offer.price_unit)}
                          </span>
                        </div>
                        <div className="space-y-2.5 p-4">
                          <div>
                            <p className="text-[11px] font-medium uppercase tracking-wide text-muted-foreground">{offer.category}</p>
                            <h3 className="text-base font-semibold leading-snug">{offer.name}</h3>
                            {offer.description ? (
                              <p className="mt-1 line-clamp-2 text-xs text-muted-foreground">{offer.description}</p>
                            ) : null}
                          </div>
                          <div className="flex flex-wrap gap-1.5 text-[11px] text-muted-foreground">
                            {offer.capacity ? <span className="inline-flex items-center gap-1 rounded-md bg-secondary px-2 py-0.5"><Users className="h-3 w-3" />{offer.capacity} pers.</span> : null}
                            {offer.duration_minutes ? <span className="inline-flex items-center gap-1 rounded-md bg-secondary px-2 py-0.5"><Clock className="h-3 w-3" />{offer.duration_minutes} min</span> : null}
                            {offer.bedrooms ? <span className="rounded-md bg-secondary px-2 py-0.5">{offer.bedrooms} ch.</span> : null}
                            {offer.bathrooms ? <span className="rounded-md bg-secondary px-2 py-0.5">{offer.bathrooms} sdb</span> : null}
                            {offer.beds ? <span className="rounded-md bg-secondary px-2 py-0.5">{offer.beds}</span> : null}
                          </div>

                          {isOrder ? (
                            <div className="flex items-center justify-between pt-1">
                              <span className="text-xs font-medium text-muted-foreground">
                                {qty > 0 ? `${qty} dans le panier` : "Ajouter au panier"}
                              </span>
                              <div className="flex items-center gap-2">
                                <button
                                  type="button"
                                  className="flex h-8 w-8 items-center justify-center rounded-full border border-border hover:bg-muted"
                                  onClick={() => setCart((p) => ({ ...p, [offer.id]: Math.max(0, (p[offer.id] ?? 0) - 1) }))}
                                >
                                  <Minus className="h-3.5 w-3.5" />
                                </button>
                                <span className="w-5 text-center text-sm font-semibold">{qty}</span>
                                <button
                                  type="button"
                                  className="flex h-8 w-8 items-center justify-center rounded-full bg-primary text-primary-foreground"
                                  onClick={() => setCart((p) => ({ ...p, [offer.id]: (p[offer.id] ?? 0) + 1 }))}
                                >
                                  <Plus className="h-3.5 w-3.5" />
                                </button>
                              </div>
                            </div>
                          ) : (
                            <Button
                              type="button"
                              className="w-full"
                              variant={isSelected ? "default" : "outline"}
                              onClick={() => {
                                setSelectedOfferId(offer.id);
                                setError(null);
                                setStep(2);
                              }}
                            >
                              {buildOfferActionLabel(offer)}
                            </Button>
                          )}
                        </div>
                      </article>
                    );
                  })}
                </div>

                {data.category === "restaurant" && restaurantMode === "order" && cartItems.length > 0 ? (
                  <div className="sticky bottom-3 flex items-center justify-between gap-3 rounded-2xl border border-primary/30 bg-card/95 p-3.5 shadow-lg backdrop-blur">
                    <div>
                      <p className="text-xs text-muted-foreground">{cartItems.reduce((s, i) => s + i.quantity, 0)} article(s)</p>
                      <p className="text-base font-bold">{money.format(estimatedTotalCents / 100)}</p>
                    </div>
                    <Button type="button" onClick={() => setStep(2)}>
                      Poursuivre la commande <ArrowRight className="ml-1.5 h-4 w-4" />
                    </Button>
                  </div>
                ) : null}
              </>
            )}
          </section>
        ) : null}

        {/* ÉTAPE 2 — FORMULAIRE DYNAMIQUE PERSONNALISÉ & PRÉ-REMPLI */}
        {step === 2 ? (
          <section className="space-y-4">
            {/* Selected offer banner with 1-click change */}
            {selectedOffer ? (
              <div className="flex items-center justify-between gap-3 rounded-2xl border border-primary/25 bg-card p-3.5 shadow-xs">
                <div>
                  <p className="text-[11px] font-medium uppercase tracking-wide text-primary">Offre sélectionnée</p>
                  <p className="font-semibold">{selectedOffer.name}</p>
                  <p className="text-xs text-muted-foreground">
                    {formatPrice(selectedOffer.price_cents, selectedOffer.max_price_cents, selectedOffer.price_unit)}
                  </p>
                </div>
                <Button type="button" variant="outline" size="sm" onClick={() => setStep(1)}>
                  Changer
                </Button>
              </div>
            ) : null}

            {/* Core dates / mode / quantities */}
            <div className="space-y-4 rounded-2xl border border-border bg-card p-5 shadow-xs">
              <h2 className="flex items-center gap-2 text-base font-semibold">
                <Calendar className="h-4 w-4 text-primary" />
                {data.category === "hotel" && hotelTab === "room"
                  ? "Informations sur le séjour"
                  : data.category === "hotel" && hotelTab === "space"
                    ? "Date & participants"
                    : data.category === "apartment"
                      ? "Dates du séjour"
                      : data.category === "beauty"
                        ? "Créneau du rendez-vous"
                        : restaurantMode === "order"
                          ? "Mode de récupération"
                          : "Détails de la réservation"}
              </h2>

              {(data.category === "hotel" && hotelTab === "room") || data.category === "apartment" ? (
                <div className="grid gap-3 sm:grid-cols-2">
                  <label className="grid gap-1 text-sm">
                    <span>Date d’arrivée *</span>
                    <input type="date" className={fieldClass} value={arrival} onChange={(e) => setArrival(e.target.value)} required />
                  </label>
                  <label className="grid gap-1 text-sm">
                    <span>Date de départ *</span>
                    <input type="date" className={fieldClass} value={departure} onChange={(e) => setDeparture(e.target.value)} required />
                  </label>
                  {nights > 0 ? (
                    <div className="flex items-center justify-between rounded-xl bg-secondary/50 px-3.5 py-2 text-xs sm:col-span-2">
                      <span>Durée calculée : <strong>{nights} nuit(s)</strong></span>
                      {estimatedTotalCents > 0 ? <span>Total estimé : <strong>{money.format(estimatedTotalCents / 100)}</strong></span> : null}
                    </div>
                  ) : null}
                </div>
              ) : null}

              {data.category === "hotel" && hotelTab === "space" ? (
                <div className="grid gap-3 sm:grid-cols-3">
                  <label className="grid gap-1 text-sm">
                    <span>Date *</span>
                    <input type="date" className={fieldClass} value={date} onChange={(e) => setDate(e.target.value)} required />
                  </label>
                  <label className="grid gap-1 text-sm">
                    <span>Heure de début</span>
                    <input type="time" className={fieldClass} value={time} onChange={(e) => setTime(e.target.value)} />
                  </label>
                  <label className="grid gap-1 text-sm">
                    <span>Participants *</span>
                    <input type="number" min="1" className={fieldClass} value={guests} onChange={(e) => setGuests(e.target.value)} required />
                  </label>
                </div>
              ) : null}

              {data.category === "beauty" ? (
                <div className="grid gap-3 sm:grid-cols-2">
                  <label className="grid gap-1 text-sm">
                    <span>Date *</span>
                    <input type="date" className={fieldClass} value={date} onChange={(e) => setDate(e.target.value)} required />
                  </label>
                  <label className="grid gap-1 text-sm">
                    <span>Heure *</span>
                    <input type="time" className={fieldClass} value={time} onChange={(e) => setTime(e.target.value)} required />
                  </label>
                  {(data.staff ?? []).length > 0 ? (
                    <label className="grid gap-1 text-sm sm:col-span-2">
                      <span>Praticien(ne) préféré(e)</span>
                      <select className={fieldClass} value={staffId} onChange={(e) => setStaffId(e.target.value)}>
                        <option value="">Sans préférence</option>
                        {(data.staff ?? []).map((s) => <option key={s.id} value={s.id}>{s.label}</option>)}
                      </select>
                    </label>
                  ) : null}
                </div>
              ) : null}

              {data.category === "restaurant" && restaurantMode === "reservation" ? (
                <div className="grid gap-3 sm:grid-cols-3">
                  <label className="grid gap-1 text-sm">
                    <span>Date *</span>
                    <input type="date" className={fieldClass} value={date} onChange={(e) => setDate(e.target.value)} required />
                  </label>
                  <label className="grid gap-1 text-sm">
                    <span>Heure *</span>
                    <input type="time" className={fieldClass} value={time} onChange={(e) => setTime(e.target.value)} required />
                  </label>
                  <label className="grid gap-1 text-sm">
                    <span>Personnes *</span>
                    <input type="number" min="1" max="40" className={fieldClass} value={guests} onChange={(e) => setGuests(e.target.value)} required />
                  </label>
                  {(data.form_config?.occasions ?? []).length > 0 ? (
                    <label className="grid gap-1 text-sm sm:col-span-2">
                      <span>Occasion</span>
                      <select className={fieldClass} value={occasion} onChange={(e) => setOccasion(e.target.value)}>
                        <option value="">Standard</option>
                        {(data.form_config?.occasions ?? []).map((occ) => <option key={occ} value={occ}>{occ}</option>)}
                      </select>
                    </label>
                  ) : null}
                  {(data.form_config?.seating_options ?? []).length > 0 ? (
                    <label className="grid gap-1 text-sm">
                      <span>Placement</span>
                      <select className={fieldClass} value={seatingPreference} onChange={(e) => setSeatingPreference(e.target.value)}>
                        <option value="">Indifférent</option>
                        {(data.form_config?.seating_options ?? []).map((s) => <option key={s} value={s}>{s}</option>)}
                      </select>
                    </label>
                  ) : null}
                </div>
              ) : null}

              {data.category === "restaurant" && restaurantMode === "order" ? (
                <div className="grid grid-cols-3 gap-2">
                  {([
                    ["pickup", "À emporter"],
                    ["delivery", "Livraison"],
                    ["dine_in", "Sur place"],
                  ] as const).map(([val, lbl]) => (
                    <button
                      key={val}
                      type="button"
                      onClick={() => setOrderMode(val)}
                      className={`rounded-xl border px-3 py-2.5 text-xs font-semibold transition ${
                        orderMode === val ? "border-primary bg-primary text-primary-foreground" : "border-border bg-background hover:bg-muted"
                      }`}
                    >
                      {lbl}
                    </button>
                  ))}
                </div>
              ) : null}
            </div>

            {/* Dynamic Form Builder Sections */}
            {activeSchema?.sections.map((section) => {
              const visibleFields = section.fields.filter(isFieldVisible);
              if (visibleFields.length === 0) return null;
              return (
                <div key={section.id} className="space-y-3.5 rounded-2xl border border-border bg-card p-5 shadow-xs">
                  <div>
                    <h3 className="flex items-center gap-1.5 text-base font-semibold">
                      <Sparkles className="h-4 w-4 text-primary" />{section.title}
                    </h3>
                    {section.description ? <p className="text-xs text-muted-foreground">{section.description}</p> : null}
                  </div>
                  <div className="grid gap-3.5 sm:grid-cols-2">
                    {visibleFields.map((field) => {
                      const val = customAnswers[field.key];
                      const fullSpan = field.type === "textarea" || field.type === "multiselect";
                      return (
                        <div key={field.id} className={fullSpan ? "sm:col-span-2" : ""}>
                          {field.type === "checkbox" ? (
                            <label className="flex cursor-pointer items-center gap-2.5 rounded-xl border border-border p-3 text-sm">
                              <input
                                type="checkbox"
                                checked={Boolean(val)}
                                onChange={(e) => setCustomAnswers((p) => ({ ...p, [field.key]: e.target.checked }))}
                              />
                              <span>
                                {field.label} {field.required ? <span className="text-destructive">*</span> : null}
                              </span>
                            </label>
                          ) : field.type === "multiselect" ? (
                            <div className="grid gap-1.5 text-sm">
                              <span>
                                {field.label} {field.required ? <span className="text-destructive">*</span> : null}
                              </span>
                              <div className="flex flex-wrap gap-2">
                                {(field.options ?? []).map((opt) => {
                                  const arr = Array.isArray(val) ? (val as string[]) : [];
                                  const checked = arr.includes(opt);
                                  return (
                                    <button
                                      key={opt}
                                      type="button"
                                      onClick={() => {
                                        const next = checked ? arr.filter((x) => x !== opt) : [...arr, opt];
                                        setCustomAnswers((p) => ({ ...p, [field.key]: next }));
                                      }}
                                      className={`rounded-full border px-3 py-1.5 text-xs font-medium transition ${
                                        checked ? "border-primary bg-primary text-primary-foreground" : "border-border bg-background hover:bg-muted"
                                      }`}
                                    >
                                      {opt}
                                    </button>
                                  );
                                })}
                              </div>
                            </div>
                          ) : (
                            <label className="grid gap-1 text-sm">
                              <span>
                                {field.label} {field.required ? <span className="text-destructive">*</span> : null}
                              </span>
                              {field.type === "textarea" ? (
                                <textarea
                                  rows={2}
                                  className={fieldClass}
                                  placeholder={field.placeholder}
                                  value={String(val ?? "")}
                                  onChange={(e) => setCustomAnswers((p) => ({ ...p, [field.key]: e.target.value }))}
                                />
                              ) : field.type === "select" ? (
                                <select
                                  className={fieldClass}
                                  value={String(val ?? "")}
                                  onChange={(e) => setCustomAnswers((p) => ({ ...p, [field.key]: e.target.value }))}
                                >
                                  <option value="">Sélectionner…</option>
                                  {(field.options ?? []).map((opt) => <option key={opt} value={opt}>{opt}</option>)}
                                </select>
                              ) : (
                                <input
                                  type={field.type}
                                  min={field.min}
                                  max={field.max}
                                  placeholder={field.placeholder}
                                  className={fieldClass}
                                  value={String(val ?? "")}
                                  onChange={(e) => setCustomAnswers((p) => ({
                                    ...p,
                                    [field.key]: field.type === "number" ? (e.target.value ? Number(e.target.value) : "") : e.target.value,
                                  }))}
                                />
                              )}
                            </label>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>
              );
            })}

            {/* Personal contact section */}
            <div className="space-y-3.5 rounded-2xl border border-border bg-card p-5 shadow-xs">
              <h3 className="text-base font-semibold">Vos coordonnées</h3>
              <div className="grid gap-3 sm:grid-cols-2">
                <label className="grid gap-1 text-sm">
                  <span>Nom complet *</span>
                  <input className={fieldClass} value={customerName} onChange={(e) => setCustomerName(e.target.value)} placeholder="Ex. Aroman Emesthu" required />
                </label>
                <label className="grid gap-1 text-sm">
                  <span>Téléphone / WhatsApp</span>
                  <input type="tel" className={fieldClass} value={contact} onChange={(e) => setContact(e.target.value)} placeholder="+243…" />
                </label>
              </div>
              <label className="grid gap-1 text-sm">
                <span>Commentaires ou demandes particulières</span>
                <textarea rows={2} className={fieldClass} value={specialRequests} onChange={(e) => setSpecialRequests(e.target.value)} placeholder="Précisions utiles pour l'établissement…" />
              </label>
            </div>

            <div className="flex items-center justify-between gap-3">
              <Button type="button" variant="outline" onClick={() => setStep(1)}>
                <ArrowLeft className="mr-1.5 h-4 w-4" />Retour
              </Button>
              <Button type="button" onClick={goToSummary}>
                Voir le récapitulatif <ArrowRight className="ml-1.5 h-4 w-4" />
              </Button>
            </div>
          </section>
        ) : null}

        {/* ÉTAPE 3 — RÉCAPITULATIF COMPLET MODIFIABLE */}
        {step === 3 ? (
          <section className="space-y-4">
            <div className="space-y-4 rounded-2xl border border-border bg-card p-5 shadow-xs">
              <div>
                <p className="text-xs font-semibold uppercase tracking-wide text-primary">Vérification avant envoi</p>
                <h2 className="text-lg font-bold">Récapitulatif de votre demande</h2>
              </div>

              <div className="divide-y divide-border text-sm">
                <div className="flex justify-between py-2.5">
                  <span className="text-muted-foreground">Établissement</span>
                  <strong className="text-right">{data.business_name}</strong>
                </div>

                {selectedOffer ? (
                  <div className="flex justify-between py-2.5">
                    <span className="text-muted-foreground">Offre sélectionnée</span>
                    <strong className="text-right">{selectedOffer.name}</strong>
                  </div>
                ) : null}

                {data.category === "restaurant" && restaurantMode === "order" ? (
                  <div className="space-y-1.5 py-2.5">
                    <span className="text-muted-foreground">Articles commandés ({orderMode})</span>
                    {cartItems.map(({ offer, quantity }) => (
                      <div key={offer.id} className="flex justify-between text-xs">
                        <span>{quantity} × {offer.name}</span>
                        <strong>{money.format((offer.price_cents * quantity) / 100)}</strong>
                      </div>
                    ))}
                  </div>
                ) : null}

                {((data.category === "hotel" && hotelTab === "room") || data.category === "apartment") ? (
                  <>
                    <div className="flex justify-between py-2.5">
                      <span className="text-muted-foreground">Séjour</span>
                      <strong>{arrival} → {departure} ({nights} nuit{nights > 1 ? "s" : ""})</strong>
                    </div>
                  </>
                ) : (data.category !== "restaurant" || restaurantMode === "reservation") ? (
                  <div className="flex justify-between py-2.5">
                    <span className="text-muted-foreground">Date & heure</span>
                    <strong>{date}{time ? ` à ${time}` : ""}</strong>
                  </div>
                ) : null}

                <div className="flex justify-between py-2.5">
                  <span className="text-muted-foreground">Client</span>
                  <strong>{customerName}{contact ? ` · ${contact}` : ""}</strong>
                </div>

                {Object.entries(customAnswers)
                  .filter(([, v]) => v !== "" && v !== undefined && v !== null && (!Array.isArray(v) || v.length > 0))
                  .map(([k, v]) => (
                    <div key={k} className="flex justify-between py-2">
                      <span className="capitalize text-muted-foreground">{k.replace(/_/g, " ")}</span>
                      <strong className="text-right">
                        {Array.isArray(v) ? v.join(", ") : typeof v === "boolean" ? (v ? "Oui" : "Non") : String(v)}
                      </strong>
                    </div>
                  ))}

                {specialRequests ? (
                  <div className="flex justify-between gap-4 py-2.5">
                    <span className="text-muted-foreground">Commentaires</span>
                    <span className="text-right text-xs">{specialRequests}</span>
                  </div>
                ) : null}

                {estimatedTotalCents > 0 ? (
                  <div className="flex items-center justify-between pt-3 text-base">
                    <span className="font-semibold">Total estimé</span>
                    <strong className="text-primary">{money.format(estimatedTotalCents / 100)}</strong>
                  </div>
                ) : null}
              </div>

              {selectedOffer?.conditions ? (
                <p className="rounded-xl bg-muted/60 p-3 text-xs text-muted-foreground">
                  Conditions : {selectedOffer.conditions}
                </p>
              ) : null}

              <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
                <ShieldCheck className="h-4 w-4 text-primary" />
                Cette étape enregistre une demande structurée auprès de l’établissement (confirmation et paiement traités séparément).
              </p>
            </div>

            <div className="flex items-center justify-between gap-3">
              <Button type="button" variant="outline" onClick={() => setStep(2)}>
                <ArrowLeft className="mr-1.5 h-4 w-4" />Modifier mes informations
              </Button>
              <Button type="button" disabled={submitting} onClick={() => void confirmAndSubmit()}>
                {submitting ? "Envoi en cours…" : "Confirmer ma demande"}
              </Button>
            </div>
          </section>
        ) : null}

        {/* ÉTAPE 4 — CONFIRMATION & PAIEMENT MOBILE MONEY (SI REQUIS) */}
        {step === 4 && submitResult ? (
          <section className="space-y-4">
            <div className="rounded-2xl border border-emerald-200 bg-emerald-50/70 p-6 text-center dark:border-emerald-900 dark:bg-emerald-950/30">
              <CheckCircle2 className="mx-auto h-10 w-10 text-emerald-600" />
              <h2 className="mt-3 text-lg font-bold">Demande enregistrée !</h2>
              <p className="mt-1 text-sm text-muted-foreground">
                Référence : <strong className="font-mono text-foreground">{submitResult.reference}</strong>
              </p>
              <p className="mt-2 text-xs text-muted-foreground">
                {submitResult.payment_required
                  ? "Votre demande est enregistrée. Finalisez l'étape Mobile Money ci-dessous pour régler le montant demandé."
                  : "Votre demande a été transmise à l’établissement. Vous recevrez la confirmation directement sur WhatsApp."}
              </p>
            </div>

            {submitResult.payment_required && submitResult.payment_intent_id ? (
              <div className="space-y-4 rounded-2xl border border-border bg-card p-5 shadow-xs">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <CreditCard className="h-5 w-5 text-primary" />
                    <h3 className="text-base font-semibold">Paiement Mobile Money</h3>
                  </div>
                  <span className="rounded-full bg-primary/10 px-3 py-1 text-sm font-bold text-primary">
                    {money.format(submitResult.payment_amount_cents / 100)}
                  </span>
                </div>

                {!paymentState ? (
                  <div className="space-y-3.5">
                    <div className="grid gap-3 sm:grid-cols-2">
                      <label className="grid gap-1 text-sm">
                        <span>Pays</span>
                        <select className={fieldClass} value={payCountry} onChange={(e) => setPayCountry(e.target.value)}>
                          <option value="CD">RD Congo (CD)</option>
                          <option value="CG">Congo-Brazzaville (CG)</option>
                          <option value="CI">Côte d’Ivoire (CI)</option>
                          <option value="CM">Cameroun (CM)</option>
                          <option value="SN">Sénégal (SN)</option>
                          <option value="KE">Kenya (KE)</option>
                        </select>
                      </label>
                      <label className="grid gap-1 text-sm">
                        <span>Opérateur Mobile Money</span>
                        <select className={fieldClass} value={payOperator} onChange={(e) => setPayOperator(e.target.value)}>
                          {allowedOperators.map((op) => (
                            <option key={op.id} value={op.id}>{op.label}</option>
                          ))}
                        </select>
                      </label>
                    </div>
                    <label className="grid gap-1 text-sm">
                      <span>Numéro Mobile Money *</span>
                      <input type="tel" className={fieldClass} value={payPhone} onChange={(e) => setPayPhone(e.target.value)} placeholder="+243 81 000 0000" />
                    </label>
                    <Button type="button" className="w-full" disabled={payBusy} onClick={() => void initiateMobileMoney()}>
                      {payBusy ? "Initiation en cours…" : `Payer ${money.format(submitResult.payment_amount_cents / 100)} par Mobile Money`}
                    </Button>
                    <p className="text-[11px] text-muted-foreground">
                      Le statut passera à « Payé » uniquement après confirmation serveur du prestataire Mobile Money.
                    </p>
                  </div>
                ) : (
                  <div className="space-y-3 rounded-xl border border-primary/20 bg-primary/5 p-4 text-sm">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-medium uppercase text-muted-foreground">Statut transaction</span>
                      <strong className="text-xs text-primary">
                        {PAYMENT_STATUS_LABELS[paymentState.status] ?? paymentState.status}
                      </strong>
                    </div>
                    {paymentState.ussd_code ? (
                      <div className="rounded-lg bg-background p-3 text-center">
                        <p className="text-xs text-muted-foreground">Code USSD à composer</p>
                        <p className="mt-1 font-mono text-2xl font-bold tracking-wider">{paymentState.ussd_code}</p>
                      </div>
                    ) : null}
                    <p className="text-xs text-foreground">{paymentState.instructions}</p>
                    <Button type="button" variant="outline" size="sm" className="w-full" disabled={payBusy} onClick={() => void refreshPaymentStatus()}>
                      <RefreshCw className={`mr-1.5 h-3.5 w-3.5 ${payBusy ? "animate-spin" : ""}`} />
                      Vérifier le statut du paiement
                    </Button>
                  </div>
                )}
              </div>
            ) : null}
          </section>
        ) : null}
      </div>
    </main>
  );
}
