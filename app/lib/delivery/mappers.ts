/**
 * IBXpress – Livraison : conversion base de données ⇄ domaine.
 *
 * Les colonnes PostgreSQL sont en snake_case, le domaine TypeScript en
 * camelCase. Toute donnée renvoyée au client passe par ces mappers : aucune
 * ligne brute de la base n'est exposée telle quelle (colonnes internes,
 * provider_id, etc.).
 */

import { DELIVERY_CONFIG } from "./config";
import {
  COVERAGE_LEVELS,
  DELIVERY_MODES,
  DELIVERY_RATE_MODELS,
  type CoverageLevel,
  type DeliveryMode,
  type DeliveryRateModel,
} from "./constants";
import type {
  DeliveryRate,
  DeliveryZone,
  SellerDeliverySettings,
  SellerPickupPoint,
} from "./types";

export type DbRow = Record<string, unknown>;

export function asString(value: unknown, fallback = ""): string {
  return typeof value === "string" && value.length > 0 ? value : fallback;
}

export function asNullableString(value: unknown): string | null {
  return typeof value === "string" && value.length > 0 ? value : null;
}

/** Supabase renvoie les colonnes NUMERIC sous forme de chaîne : on convertit. */
export function asNumber(value: unknown): number | null {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string" && value.trim().length > 0) {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : null;
  }
  return null;
}

export function asInt(value: unknown, fallback: number): number {
  const parsed = asNumber(value);
  return parsed === null ? fallback : Math.round(parsed);
}

export function asBool(value: unknown, fallback = false): boolean {
  return typeof value === "boolean" ? value : fallback;
}

const MODE_SET: readonly string[] = Object.values(DELIVERY_MODES);
const RATE_MODEL_SET: readonly string[] = Object.values(DELIVERY_RATE_MODELS);
const COVERAGE_SET: readonly string[] = Object.values(COVERAGE_LEVELS);

function asMode(value: unknown, fallback: DeliveryMode): DeliveryMode {
  return typeof value === "string" && MODE_SET.includes(value)
    ? (value as DeliveryMode)
    : fallback;
}

function asRateModel(value: unknown, fallback: DeliveryRateModel): DeliveryRateModel {
  return typeof value === "string" && RATE_MODEL_SET.includes(value)
    ? (value as DeliveryRateModel)
    : fallback;
}

function asCoverage(value: unknown, fallback: CoverageLevel): CoverageLevel {
  return typeof value === "string" && COVERAGE_SET.includes(value)
    ? (value as CoverageLevel)
    : fallback;
}

function asModeArray(value: unknown): DeliveryMode[] {
  if (!Array.isArray(value)) return [];
  const out: DeliveryMode[] = [];
  for (const item of value) {
    if (typeof item === "string" && MODE_SET.includes(item)) {
      const mode = item as DeliveryMode;
      if (!out.includes(mode)) out.push(mode);
    }
  }
  return out;
}

/* ───────────────────────────── Zones desservies ─────────────────────────── */

export function mapZoneRow(row: DbRow): DeliveryZone {
  return {
    id: asString(row.id),
    sellerId: asString(row.seller_id),
    coverageLevel: asCoverage(row.coverage_level, COVERAGE_LEVELS.LOCAL),
    countryCode: asString(row.country_code, DELIVERY_CONFIG.defaultCountryCode),
    cityId: asNullableString(row.city_id),
    name: asString(row.name),
    zoneCode: asNullableString(row.zone_code),
    minDays: asNumber(row.min_days),
    maxDays: asNumber(row.max_days),
    isActive: asBool(row.is_active, true),
  };
}

export function toZoneRow(value: DeliveryZone): DbRow {
  return {
    seller_id: value.sellerId,
    coverage_level: value.coverageLevel,
    country_code: value.countryCode,
    city_id: value.cityId,
    name: value.name,
    zone_code: value.zoneCode,
    min_days: value.minDays === null ? null : Math.round(value.minDays),
    max_days: value.maxDays === null ? null : Math.round(value.maxDays),
    is_active: value.isActive,
  };
}

/* ──────────────────────────────── Tarifs ───────────────────────────────── */

export function mapRateRow(row: DbRow): DeliveryRate {
  return {
    id: asString(row.id),
    sellerId: asString(row.seller_id),
    zoneId: asNullableString(row.zone_id),
    mode: asMode(row.mode, DELIVERY_MODES.IBXPRESS_DRIVER),
    rateModel: asRateModel(row.rate_model, DELIVERY_RATE_MODELS.SELLER_FLAT),
    flatAmount: asNumber(row.flat_amount),
    baseAmount: asNumber(row.base_amount),
    pricePerKm: asNumber(row.price_per_km),
    pricePerKg: asNumber(row.price_per_kg),
    minAmount: asNumber(row.min_amount),
    maxAmount: asNumber(row.max_amount),
    maxWeightKg: asNumber(row.max_weight_kg),
    maxParcelValue: asNumber(row.max_parcel_value),
    currency: asString(row.currency, DELIVERY_CONFIG.defaultCurrency),
    isActive: asBool(row.is_active, true),
  };
}

export function toRateRow(value: DeliveryRate): DbRow {
  return {
    seller_id: value.sellerId ?? null,
    zone_id: value.zoneId,
    mode: value.mode,
    rate_model: value.rateModel,
    flat_amount: value.flatAmount,
    base_amount: value.baseAmount,
    price_per_km: value.pricePerKm,
    price_per_kg: value.pricePerKg,
    min_amount: value.minAmount,
    max_amount: value.maxAmount,
    max_weight_kg: value.maxWeightKg,
    max_parcel_value: value.maxParcelValue,
    currency: value.currency,
    is_active: value.isActive,
  };
}

/* ──────────────────────── Point de collecte vendeur ───────────────────── */

export function mapPickupPointRow(row: DbRow): SellerPickupPoint {
  return {
    id: asString(row.id),
    sellerId: asString(row.seller_id),
    label: asString(row.label),
    contactName: asNullableString(row.contact_name),
    contactPhone: asNullableString(row.contact_phone),
    addressLine: asString(row.address_line),
    city: asNullableString(row.city),
    countryCode: asString(row.country_code, DELIVERY_CONFIG.defaultCountryCode),
    lat: asNumber(row.lat),
    lng: asNumber(row.lng),
    instructions: asNullableString(row.instructions),
    isDefault: asBool(row.is_default, false),
    isActive: asBool(row.is_active, true),
  };
}

export function toPickupPointRow(value: SellerPickupPoint): DbRow {
  return {
    seller_id: value.sellerId ?? null,
    label: value.label,
    contact_name: value.contactName,
    contact_phone: value.contactPhone,
    address_line: value.addressLine,
    city: value.city,
    country_code: value.countryCode,
    lat: value.lat,
    lng: value.lng,
    instructions: value.instructions,
    is_default: value.isDefault,
    is_active: value.isActive,
  };
}

/* ───────────────────── Paramètres de livraison vendeur ──────────────────── */

export function mapSettingsRow(row: DbRow): SellerDeliverySettings {
  return {
    sellerId: asString(row.seller_id),
    enabledModes: asModeArray(row.enabled_modes),
    defaultMode: asMode(row.default_mode, DELIVERY_MODES.SELLER_PICKUP),
    supportsLocal: asBool(row.supports_local, true),
    supportsNational: asBool(row.supports_national, false),
    supportsInternational: asBool(row.supports_international, false),
    countryCode: asString(row.country_code, DELIVERY_CONFIG.defaultCountryCode),
    currency: asString(row.currency, DELIVERY_CONFIG.defaultCurrency),
    minDays: asInt(row.min_days, 1),
    maxDays: asInt(row.max_days, 5),
    defaultRateModel: asRateModel(row.default_rate_model, DELIVERY_RATE_MODELS.SELLER_FLAT),
    freeDeliveryAbove: asNumber(row.free_delivery_above),
    acceptsCod: asBool(row.accepts_cod, false),
    requiresQuote: asBool(row.requires_quote, false),
    notes: asNullableString(row.notes),
  };
}

export function toSettingsRow(value: SellerDeliverySettings): DbRow {
  return {
    seller_id: value.sellerId,
    enabled_modes: value.enabledModes,
    default_mode: value.defaultMode,
    supports_local: value.supportsLocal,
    supports_national: value.supportsNational,
    supports_international: value.supportsInternational,
    country_code: value.countryCode,
    currency: value.currency,
    min_days: value.minDays,
    max_days: value.maxDays,
    default_rate_model: value.defaultRateModel,
    free_delivery_above: value.freeDeliveryAbove,
    accepts_cod: value.acceptsCod,
    requires_quote: value.requiresQuote,
    notes: value.notes,
  };
}

/**
 * Configuration par défaut d'un vendeur qui n'a encore rien enregistré.
 * Valeurs neutres : tous les modes sont laissés désactivés SAUF le retrait
 * chez le vendeur, qui ne dépend d'aucun tiers (§2).
 */
export function buildDefaultSettings(sellerId: string): SellerDeliverySettings {
  return {
    sellerId,
    enabledModes: [DELIVERY_MODES.SELLER_PICKUP],
    defaultMode: DELIVERY_MODES.SELLER_PICKUP,
    supportsLocal: true,
    supportsNational: false,
    supportsInternational: false,
    countryCode: DELIVERY_CONFIG.defaultCountryCode,
    currency: DELIVERY_CONFIG.defaultCurrency,
    minDays: 1,
    maxDays: 5,
    defaultRateModel: DELIVERY_RATE_MODELS.SELLER_FLAT,
    freeDeliveryAbove: null,
    acceptsCod: false,
    requiresQuote: false,
    notes: null,
  };
}
