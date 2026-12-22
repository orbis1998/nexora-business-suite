import {
  AirVent,
  BedDouble,
  Car,
  ChefHat,
  Coffee,
  Droplets,
  Laptop,
  ShieldCheck,
  Sparkles,
  Sun,
  Tv,
  Users,
  Waves,
  Wifi,
  Zap,
  Bath,
  Home,
  Clock,
  Maximize2,
} from "lucide-react";
import type { ComponentType } from "react";
import type { OfferAttributes } from "@nexora/protocol";

export type AmenityIconMeta = {
  key: string;
  label: string;
  Icon: ComponentType<{ className?: string }>;
};

const AC_META: AmenityIconMeta = { key: "ac", label: "Climatisation", Icon: AirVent };
const WIFI_META: AmenityIconMeta = { key: "wifi", label: "Wi-Fi", Icon: Wifi };
const POOL_META: AmenityIconMeta = { key: "pool", label: "Piscine", Icon: Waves };
const BREAKFAST_META: AmenityIconMeta = { key: "breakfast", label: "Petit déjeuner", Icon: Coffee };
const KITCHEN_META: AmenityIconMeta = { key: "kitchen", label: "Cuisine équipée", Icon: ChefHat };
const PARKING_META: AmenityIconMeta = { key: "parking", label: "Parking", Icon: Car };
const BALCONY_META: AmenityIconMeta = { key: "balcony", label: "Balcon / Terrasse", Icon: Sun };
const TV_META: AmenityIconMeta = { key: "tv", label: "TV écran plat", Icon: Tv };
const GENERATOR_META: AmenityIconMeta = { key: "generator", label: "Générateur 24/7", Icon: Zap };
const SECURITY_META: AmenityIconMeta = { key: "security", label: "Sécurité 24/7", Icon: ShieldCheck };
const WORKSPACE_META: AmenityIconMeta = { key: "workspace", label: "Espace travail", Icon: Laptop };
const HOT_WATER_META: AmenityIconMeta = { key: "hot_water", label: "Eau chaude", Icon: Droplets };

export const AMENITY_META: Record<string, AmenityIconMeta> = {
  ac: AC_META,
  wifi: WIFI_META,
  pool: POOL_META,
  breakfast: BREAKFAST_META,
  kitchen: KITCHEN_META,
  parking: PARKING_META,
  balcony: BALCONY_META,
  tv: TV_META,
  generator: GENERATOR_META,
  security: SECURITY_META,
  workspace: WORKSPACE_META,
  hot_water: HOT_WATER_META,
};

export const ALL_AMENITY_LIST: AmenityIconMeta[] = Object.values(AMENITY_META);

export function getAmenityIcon(key: string): AmenityIconMeta {
  const normalized = key.trim().toLowerCase();
  const direct = AMENITY_META[normalized];
  if (direct) return direct;
  if (/clim|ac|air/.test(normalized)) return AC_META;
  if (/wi-?fi|internet/.test(normalized)) return WIFI_META;
  if (/piscine|pool/.test(normalized)) return POOL_META;
  if (/d[eé]jeuner|breakfast|caf[eé]/.test(normalized)) return BREAKFAST_META;
  if (/cuisine|kitchen/.test(normalized)) return KITCHEN_META;
  if (/park|voiture/.test(normalized)) return PARKING_META;
  if (/balcon|terrasse|vue/.test(normalized)) return BALCONY_META;
  if (/tv|t[eé]l[eé]/.test(normalized)) return TV_META;
  if (/g[eé]n[eé]rateur|groupe|courant|[eé]lectric/.test(normalized)) return GENERATOR_META;
  if (/s[eé]curit|gardien/.test(normalized)) return SECURITY_META;
  if (/bureau|travail|work/.test(normalized)) return WORKSPACE_META;
  if (/eau chaude|douche/.test(normalized)) return HOT_WATER_META;
  return { key: normalized, label: key, Icon: Sparkles };
}

export function extractAmenityKeys(
  rawAmenities?: string | string[] | null,
  attrs?: OfferAttributes | null,
): string[] {
  const set = new Set<string>();
  if (attrs) {
    if (attrs.has_ac) set.add("ac");
    if (attrs.has_wifi) set.add("wifi");
    if (attrs.has_pool) set.add("pool");
    if (attrs.has_breakfast) set.add("breakfast");
    if (attrs.has_kitchen) set.add("kitchen");
    if (attrs.has_parking) set.add("parking");
    if (attrs.has_balcony) set.add("balcony");
    if (attrs.has_tv) set.add("tv");
    if (attrs.has_generator) set.add("generator");
    if (attrs.has_security) set.add("security");
  }
  const tokens: string[] = [];
  if (Array.isArray(rawAmenities)) {
    for (const item of rawAmenities) {
      if (typeof item === "string" && item.trim()) tokens.push(item.trim());
    }
  } else if (typeof rawAmenities === "string" && rawAmenities.trim()) {
    for (const part of rawAmenities.split(/[,;•·\n]+/)) {
      if (part.trim()) tokens.push(part.trim());
    }
  }
  for (const cleaned of tokens) {
    const meta = getAmenityIcon(cleaned);
    set.add(meta.key === cleaned.toLowerCase() ? cleaned : meta.key);
  }
  return [...set];
}

export { BedDouble, Users, Bath, Home, Clock, Maximize2 };
