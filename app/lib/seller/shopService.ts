/**
 * IBXpress – Boutique du vendeur : vitrine et promotions (migration 28).
 *
 * Ces réglages vivaient uniquement dans le `localStorage` du navigateur (page
 * `app/my-shop`). Ils sont désormais persistés en base et donc **partagés** entre
 * le site web et l'application mobile.
 *
 * Le `sellerId` provient TOUJOURS de la session : l'API ne peut pas lire ni
 * modifier la boutique d'un autre vendeur.
 */

import { HttpError } from "../http";
import type { ServiceClient } from "../delivery/missionService";

type Row = Record<string, unknown>;

export interface ShopSettingsView {
  sellerId: string;
  bannerUrl: string | null;
  tagline: string;
  theme: string;
  tiktokUrl: string | null;
  isLive: boolean;
  location: string | null;
  locationUrl: string | null;
  shopPhotos: string[];
  payments: Record<string, boolean>;
  responseTime: string | null;
  country: string | null;
  countryCode: string;
  verified: boolean;
  deliveryMinDays: number | null;
  deliveryMaxDays: number | null;
  deliveryZones: string | null;
  freeDeliveryAbove: number | null;
  notes: string | null;
  updatedAt: string | null;
}

export interface PromoView {
  id: string;
  promoType: string;
  label: string;
  discount: number;
  code: string | null;
  minOrder: number;
  productIds: string[];
  endDate: string | null;
  isActive: boolean;
}

export const SHOP_THEMES = ["orange", "blue", "green", "purple", "rose", "amber"] as const;
export const PROMO_TYPES = ["flash", "coupon", "bundle"] as const;

function text(value: unknown, max = 300): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  return trimmed.length === 0 ? null : trimmed.slice(0, max);
}

function num(value: unknown): number | null {
  if (value === null || value === undefined || value === "") return null;
  const parsed = typeof value === "number" ? value : Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

function integer(value: unknown): number | null {
  const parsed = num(value);
  return parsed === null ? null : Math.trunc(parsed);
}

export function mapShopRow(row: Row): ShopSettingsView {
  return {
    sellerId: String(row.seller_id),
    bannerUrl: text(row.banner_url, 500),
    tagline: String(row.tagline ?? "Bienvenue dans ma boutique"),
    theme: String(row.theme ?? "orange"),
    tiktokUrl: text(row.tiktok_url, 500),
    isLive: row.is_live === true,
    location: text(row.location, 200),
    locationUrl: text(row.location_url, 500),
    shopPhotos: Array.isArray(row.shop_photos) ? (row.shop_photos as string[]) : [],
    payments:
      typeof row.payments === "object" && row.payments !== null
        ? (row.payments as Record<string, boolean>)
        : {},
    responseTime: text(row.response_time, 60),
    country: text(row.country, 80),
    countryCode: String(row.country_code ?? "TG"),
    verified: row.verified === true,
    deliveryMinDays: integer(row.delivery_min_days),
    deliveryMaxDays: integer(row.delivery_max_days),
    deliveryZones: text(row.delivery_zones, 300),
    freeDeliveryAbove: num(row.free_delivery_above),
    notes: text(row.notes, 1000),
    updatedAt: text(row.updated_at, 40),
  };
}

export function mapPromoRow(row: Row): PromoView {
  return {
    id: String(row.id),
    promoType: String(row.promo_type ?? "flash"),
    label: String(row.label ?? ""),
    discount: integer(row.discount) ?? 0,
    code: text(row.code, 40),
    minOrder: num(row.min_order) ?? 0,
    productIds: Array.isArray(row.product_ids) ? (row.product_ids as string[]) : [],
    endDate: text(row.end_date, 40),
    isActive: row.is_active !== false,
  };
}

/** Vitrine du vendeur ; créée à la volée si elle n'existe pas encore. */
export async function loadShopSettings(
  supabase: ServiceClient,
  sellerId: string,
): Promise<ShopSettingsView> {
  const { data, error } = await supabase
    .from("seller_shop_settings")
    .select("*")
    .eq("seller_id", sellerId)
    .maybeSingle();

  if (error) throw new HttpError(500, `Lecture de la boutique impossible : ${error.message}`);
  if (data) return mapShopRow(data as Row);

  const { data: created, error: createError } = await supabase
    .from("seller_shop_settings")
    .insert({ seller_id: sellerId })
    .select("*")
    .maybeSingle();

  if (createError) {
    throw new HttpError(500, `Création de la boutique impossible : ${createError.message}`);
  }
  return mapShopRow((created ?? { seller_id: sellerId }) as Row);
}

export interface ShopValidation {
  ok: boolean;
  errors: string[];
  value?: Record<string, unknown>;
}

/** Validation des champs modifiables de la vitrine (aucune donnée de confiance). */
export function validateShopSettings(payload: unknown): ShopValidation {
  if (typeof payload !== "object" || payload === null) {
    return { ok: false, errors: ["Réglages de boutique illisibles."] };
  }

  const body = payload as Row;
  const errors: string[] = [];

  const theme = text(body.theme, 20) ?? "orange";
  if (!(SHOP_THEMES as readonly string[]).includes(theme)) errors.push("Thème de couleur inconnu.");

  const countryCode = (text(body.countryCode, 2) ?? "TG").toUpperCase();
  if (!/^[A-Z]{2}$/.test(countryCode)) errors.push("Code pays invalide (2 lettres).");

  const photos = Array.isArray(body.shopPhotos)
    ? (body.shopPhotos as unknown[])
        .filter((item): item is string => typeof item === "string")
        .slice(0, 6)
    : [];

  const payments: Record<string, boolean> = {};
  if (typeof body.payments === "object" && body.payments !== null) {
    for (const [key, value] of Object.entries(body.payments as Record<string, unknown>)) {
      if (/^[a-z_]{2,20}$/.test(key) && typeof value === "boolean") payments[key] = value;
    }
  }

  if (errors.length > 0) return { ok: false, errors };

  return {
    ok: true,
    errors: [],
    value: {
      banner_url: text(body.bannerUrl, 500),
      tagline: text(body.tagline, 120) ?? "Bienvenue dans ma boutique",
      theme,
      tiktok_url: text(body.tiktokUrl, 500),
      is_live: body.isLive === true,
      location: text(body.location, 200),
      location_url: text(body.locationUrl, 500),
      shop_photos: photos,
      payments,
      response_time: text(body.responseTime, 60),
      country: text(body.country, 80),
      country_code: countryCode,
      delivery_min_days: integer(body.deliveryMinDays),
      delivery_max_days: integer(body.deliveryMaxDays),
      delivery_zones: text(body.deliveryZones, 300),
      free_delivery_above: num(body.freeDeliveryAbove),
      notes: text(body.notes, 1000),
    },
  };
}

export interface PromoValidation {
  ok: boolean;
  errors: string[];
  value?: Record<string, unknown>;
}

/** Validation d'une promotion (type, remise, code, produits concernés). */
export function validatePromoInput(payload: unknown): PromoValidation {
  if (typeof payload !== "object" || payload === null) {
    return { ok: false, errors: ["Promotion illisible."] };
  }

  const body = payload as Row;
  const errors: string[] = [];

  const promoType = text(body.promoType, 20) ?? "flash";
  if (!(PROMO_TYPES as readonly string[]).includes(promoType)) {
    errors.push("Type de promotion inconnu (flash, coupon ou bundle).");
  }

  const label = text(body.label, 120);
  if (!label) errors.push("Libellé de la promotion requis.");

  const discount = integer(body.discount);
  if (discount === null || discount <= 0 || discount > 100) {
    errors.push("La remise doit être comprise entre 1 et 100 %.");
  }

  const code = text(body.code, 40);
  if (promoType === "coupon" && !code) {
    errors.push("Un code promo est requis pour une promotion de type « coupon ».");
  }

  const productIds = Array.isArray(body.productIds)
    ? (body.productIds as unknown[]).filter(
        (item): item is string => typeof item === "string" && /^[0-9a-fA-F-]{36}$/.test(item),
      )
    : [];

  const endDate = text(body.endDate, 40);

  if (errors.length > 0) return { ok: false, errors };

  return {
    ok: true,
    errors: [],
    value: {
      promo_type: promoType,
      label,
      discount,
      code: code ? code.toUpperCase() : null,
      min_order: num(body.minOrder) ?? 0,
      product_ids: productIds.slice(0, 100),
      end_date: endDate,
      is_active: body.isActive !== false,
    },
  };
}

