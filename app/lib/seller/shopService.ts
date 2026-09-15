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
  logoUrl: string | null;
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
  /** Etat d'activité : boutique en pause / vendeur en vacances (migration 39). */
  isPaused: boolean;
  isOnHoliday: boolean;
  /** Produits mis en avant sur la vitrine (migration 32). */
  featuredIds: string[];
  /** Collections nommées de la boutique (migration 32). */
  collections: Array<{ name: string; productIds: string[] }>;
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
    logoUrl: text(row.logo_url, 500),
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
    isPaused: row.is_paused === true,
    isOnHoliday: row.is_on_holiday === true,
    featuredIds: Array.isArray(row.featured_ids) ? (row.featured_ids as string[]) : [],
    collections: Array.isArray(row.collections)
      ? (row.collections as Array<{ name?: unknown; productIds?: unknown }>)
          .filter((item) => item !== null && typeof item === "object")
          .map((item) => ({
            name: typeof item.name === "string" ? item.name : "",
            productIds: Array.isArray(item.productIds)
              ? (item.productIds as string[]).filter((id) => typeof id === "string")
              : [],
          }))
      : [],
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

  // Le code pays est validé AVANT toute troncature : « TGO » doit être refusé,
  // pas silencieusement réduit à « TG ».
  const rawCountryCode = typeof body.countryCode === "string" ? body.countryCode.trim() : "TG";
  const countryCode = rawCountryCode.toUpperCase();
  if (!/^[A-Z]{2}$/.test(countryCode)) errors.push("Code pays invalide (2 lettres).");

  const photos = Array.isArray(body.shopPhotos)
    ? (body.shopPhotos as unknown[])
        .filter((item): item is string => typeof item === "string")
        .slice(0, 6)
    : [];

  const uuidRe = /^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$/;

  const featuredIds = Array.isArray(body.featuredIds)
    ? (body.featuredIds as unknown[])
        .filter((item): item is string => typeof item === "string" && uuidRe.test(item))
        .slice(0, 60)
    : [];

  const collections = Array.isArray(body.collections)
    ? (body.collections as unknown[])
        .filter((item): item is Record<string, unknown> => typeof item === "object" && item !== null)
        .slice(0, 20)
        .map((item) => ({
          name: typeof item.name === "string" ? item.name.trim().slice(0, 80) : "",
          productIds: Array.isArray(item.productIds)
            ? (item.productIds as unknown[])
                .filter((id): id is string => typeof id === "string" && uuidRe.test(id))
                .slice(0, 60)
            : [],
        }))
        .filter((item) => item.name.length > 0)
    : [];

  const payments: Record<string, boolean> = {};
  if (typeof body.payments === "object" && body.payments !== null) {
    for (const [key, value] of Object.entries(body.payments as Record<string, unknown>)) {
      if (/^[a-z_]{2,20}$/.test(key) && typeof value === "boolean") payments[key] = value;
    }
  }

  if (errors.length > 0) return { ok: false, errors };

  /**
   * MISE À JOUR PARTIELLE : seules les clés réellement envoyées sont écrites.
   * Sans cela, le site (qui n'envoie pas `notes`) écraserait les notes saisies
   * depuis le mobile, et le mobile écraserait les collections et les produits
   * mis en avant définis sur le site.
   */
  const has = (key: string) => Object.prototype.hasOwnProperty.call(body, key);
  const value: Record<string, unknown> = {};

  if (has("bannerUrl")) value.banner_url = text(body.bannerUrl, 500);
  if (has("logoUrl")) value.logo_url = text(body.logoUrl, 500);
  if (has("tagline")) value.tagline = text(body.tagline, 120) ?? "Bienvenue dans ma boutique";
  if (has("theme")) value.theme = theme;
  if (has("tiktokUrl")) value.tiktok_url = text(body.tiktokUrl, 500);
  if (has("isLive")) value.is_live = body.isLive === true;
  if (has("location")) value.location = text(body.location, 200);
  if (has("locationUrl")) value.location_url = text(body.locationUrl, 500);
  if (has("shopPhotos")) value.shop_photos = photos;
  if (has("payments")) value.payments = payments;
  if (has("featuredIds")) value.featured_ids = featuredIds;
  if (has("collections")) value.collections = collections;
  if (has("responseTime")) value.response_time = text(body.responseTime, 60);
  if (has("country")) value.country = text(body.country, 80);
  if (has("countryCode")) value.country_code = countryCode;
  if (has("deliveryMinDays")) value.delivery_min_days = integer(body.deliveryMinDays);
  if (has("deliveryMaxDays")) value.delivery_max_days = integer(body.deliveryMaxDays);
  if (has("deliveryZones")) value.delivery_zones = text(body.deliveryZones, 300);
  if (has("freeDeliveryAbove")) value.free_delivery_above = num(body.freeDeliveryAbove);
  if (has("isPaused")) value.is_paused = body.isPaused === true;
  if (has("isOnHoliday")) value.is_on_holiday = body.isOnHoliday === true;
  if (has("notes")) value.notes = text(body.notes, 1000);

  if (Object.keys(value).length === 0) {
    return { ok: false, errors: ["Aucun réglage reconnu dans la requête."] };
  }

  return { ok: true, errors: [], value };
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

