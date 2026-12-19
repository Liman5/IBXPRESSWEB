/**
 * IBXpress – Livraison : conversion base ⇄ domaine pour les missions (§6, §27).
 *
 * Les montants et les adresses de collecte/livraison sont des SNAPSHOTS : écrits
 * une seule fois à la création, jamais recalculés ensuite (§7).
 */

import {
  COVERAGE_LEVELS,
  DELIVERY_MODES,
  DELIVERY_RATE_MODELS,
  type CoverageLevel,
  type DeliveryMode,
  type DeliveryRateModel,
  type DeliveryStatus,
} from "./constants";
import { asBool, asNullableString, asNumber, asString, type DbRow } from "./mappers";
import type {
  DeliveryEvent,
  DeliveryOrder,
  DeliveryOrderPricing,
  DeliveryParcel,
  DeliveryPlace,
} from "./types";

function asMode(value: unknown): DeliveryMode {
  return typeof value === "string" &&
    (Object.values(DELIVERY_MODES) as readonly string[]).includes(value)
    ? (value as DeliveryMode)
    : DELIVERY_MODES.IBXPRESS_DRIVER;
}

function asRateModel(value: unknown): DeliveryRateModel {
  return typeof value === "string" &&
    (Object.values(DELIVERY_RATE_MODELS) as readonly string[]).includes(value)
    ? (value as DeliveryRateModel)
    : DELIVERY_RATE_MODELS.QUOTE;
}

function asCoverage(value: unknown): CoverageLevel {
  return typeof value === "string" &&
    (Object.values(COVERAGE_LEVELS) as readonly string[]).includes(value)
    ? (value as CoverageLevel)
    : COVERAGE_LEVELS.LOCAL;
}

function asStatus(value: unknown): DeliveryStatus {
  return asString(value, "created") as DeliveryStatus;
}

function asNullableStatus(value: unknown): DeliveryStatus | null {
  return typeof value === "string" && value.length > 0 ? (value as DeliveryStatus) : null;
}

function asMetadata(value: unknown): Record<string, unknown> {
  if (typeof value === "object" && value !== null && !Array.isArray(value)) {
    return value as Record<string, unknown>;
  }
  return {};
}

export function mapDeliveryEventRow(row: DbRow): DeliveryEvent {
  return {
    id: asString(row.id),
    deliveryId: asString(row.delivery_id),
    orderId: asNullableString(row.order_id),
    eventType: asString(row.event_type),
    actorType: asString(row.actor_type, "system"),
    actorId: asNullableString(row.actor_id),
    statusFrom: asNullableStatus(row.status_from),
    statusTo: asNullableStatus(row.status_to),
    source: asString(row.source, "api"),
    metadata: asMetadata(row.metadata),
    lat: asNumber(row.lat),
    lng: asNumber(row.lng),
    createdAt: asString(row.created_at),
  };
}

/** Ligne d'insertion d'une mission (construite par le service serveur). */
export interface DeliveryOrderInsertValues {
  orderId: string;
  sellerId: string;
  buyerId: string;
  mode: DeliveryMode;
  status: DeliveryStatus;
  /** E5 : « je livre moi-même » (aucun membre d'équipe). */
  sellerSelfDelivery?: boolean;
  countryCode: string;
  coverageLevel: CoverageLevel;
  zoneId: string | null;
  rateId: string | null;
  pickupPointId: string | null;
  pickup: DeliveryPlace;
  dropoff: DeliveryPlace;
  parcel: DeliveryParcel;
  pricing: DeliveryOrderPricing;
  createdBy: string;
}

export function toDeliveryOrderInsertRow(values: DeliveryOrderInsertValues): DbRow {
  return {
    order_id: values.orderId,
    seller_id: values.sellerId,
    buyer_id: values.buyerId,
    mode: values.mode,
    status: values.status,
    /* E5 : marqueur « le vendeur livre lui-même » (colonne de la migration 104). */
    seller_self_delivery: values.sellerSelfDelivery === true,
    country_code: values.countryCode,
    coverage_level: values.coverageLevel,
    zone_id: values.zoneId,
    rate_id: values.rateId,
    pickup_point_id: values.pickupPointId,
    pickup_address: values.pickup.address,
    pickup_city: values.pickup.city,
    pickup_lat: values.pickup.lat,
    pickup_lng: values.pickup.lng,
    pickup_contact_name: values.pickup.contactName ?? null,
    pickup_contact_phone: values.pickup.contactPhone ?? null,
    pickup_instructions: values.pickup.instructions ?? null,
    dropoff_address: values.dropoff.address,
    dropoff_city: values.dropoff.city,
    dropoff_country_code: values.dropoff.countryCode ?? "TG",
    dropoff_lat: values.dropoff.lat,
    dropoff_lng: values.dropoff.lng,
    dropoff_instructions: values.dropoff.instructions ?? null,
    dropoff_contact_name: values.dropoff.contactName ?? null,
    dropoff_contact_phone: values.dropoff.contactPhone ?? null,
    // Colonnes ajoutées par la migration 50 : si elle n'est pas encore
    // appliquée, l'insertion est rejouée sans elles (voir `missionService`).
    dropoff_formatted_address: values.dropoff.formattedAddress ?? null,
    dropoff_accuracy_m: values.dropoff.accuracyM ?? null,
    parcel_description: values.parcel.description,
    parcel_value: values.parcel.value,
    parcel_weight_kg: values.parcel.weightKg,
    ...(values.parcel.volumeLitres!=null?{parcel_volume_litres:values.parcel.volumeLitres}:{}),
    parcel_is_fragile: values.parcel.isFragile,
    rate_model: values.pricing.rateModel,
    currency: values.pricing.currency,
    distance_km: values.pricing.distanceKm,
    duration_minutes: values.pricing.durationMinutes,
    product_amount: values.pricing.productAmount,
    delivery_fee: values.pricing.deliveryFee,
    platform_fee: values.pricing.platformFee,
    seller_amount: values.pricing.sellerAmount,
    driver_amount: values.pricing.driverAmount,
    requires_quote: values.pricing.requiresQuote,
    quote_amount: values.pricing.quoteAmount,
    quote_validated_by: null,
    quote_validated_at: values.pricing.quoteValidatedAt,
    created_by: values.createdBy,
  };
}

/** Convertit une ligne `delivery_orders` en objet de domaine (snapshot inclus). */
export function mapDeliveryOrderRow(row: DbRow): DeliveryOrder {
  const pickup: DeliveryPlace = {
    address: asString(row.pickup_address),
    city: asNullableString(row.pickup_city),
    lat: asNumber(row.pickup_lat),
    lng: asNumber(row.pickup_lng),
    contactName: asNullableString(row.pickup_contact_name),
    contactPhone: asNullableString(row.pickup_contact_phone),
    instructions: asNullableString(row.pickup_instructions),
  };

  const dropoff: DeliveryPlace = {
    address: asString(row.dropoff_address),
    city: asNullableString(row.dropoff_city),
    countryCode: asString(row.dropoff_country_code, "TG"),
    lat: asNumber(row.dropoff_lat),
    lng: asNumber(row.dropoff_lng),
    contactName: asNullableString(row.dropoff_contact_name),
    contactPhone: asNullableString(row.dropoff_contact_phone),
    instructions: asNullableString(row.dropoff_instructions),
    formattedAddress: asNullableString(row.dropoff_formatted_address),
    accuracyM: asNumber(row.dropoff_accuracy_m),
  };

  const parcel: DeliveryParcel = {
    description: asNullableString(row.parcel_description),
    value: asNumber(row.parcel_value) ?? 0,
    weightKg: asNumber(row.parcel_weight_kg),
    ...(row.parcel_volume_litres!=null?{volumeLitres:asNumber(row.parcel_volume_litres)}:{}),
    isFragile: asBool(row.parcel_is_fragile, false),
  };

  const pricing: DeliveryOrderPricing = {
    rateModel: asRateModel(row.rate_model),
    currency: asString(row.currency, "XOF"),
    distanceKm: asNumber(row.distance_km),
    durationMinutes: asNumber(row.duration_minutes),
    productAmount: asNumber(row.product_amount) ?? 0,
    deliveryFee: asNumber(row.delivery_fee),
    platformFee: asNumber(row.platform_fee),
    sellerAmount: asNumber(row.seller_amount),
    driverAmount: asNumber(row.driver_amount),
    requiresQuote: asBool(row.requires_quote, false),
    quoteAmount: asNumber(row.quote_amount),
    quoteValidatedAt: asNullableString(row.quote_validated_at),
  };

  return {
    id: asString(row.id),
    orderId: asString(row.order_id),
    sellerId: asString(row.seller_id),
    buyerId: asString(row.buyer_id),
    mode: asMode(row.mode),
    status: asStatus(row.status),
    countryCode: asString(row.country_code, "TG"),
    coverageLevel: asCoverage(row.coverage_level),
    zoneId: asNullableString(row.zone_id),
    rateId: asNullableString(row.rate_id),
    pickupPointId: asNullableString(row.pickup_point_id),
    pickup,
    dropoff,
    parcel,
    pricing,
    driverId: asNullableString(row.driver_id),
    sellerDriverId: asNullableString(row.seller_driver_id),
  /* E5 : colonne de la migration 104 ; absente = false (base non migrée). */
  sellerSelfDelivery: row.seller_self_delivery === true,
    assignedAt: asNullableString(row.assigned_at),
    pickedUpAt: asNullableString(row.picked_up_at),
    deliveredAt: asNullableString(row.delivered_at),
    confirmedAt: asNullableString(row.confirmed_at),
    cancelledAt: asNullableString(row.cancelled_at),
    cancelReason: asNullableString(row.cancel_reason),
    createdAt: asString(row.created_at),
    updatedAt: asString(row.updated_at),
  };
}

/**
 * Coordonnées civiles enregistrées par l'acheteur (table `addresses`).
 *
 * `formattedAddress` et `accuracyM` sont facultatifs : tous les appelants ne
 * chargent pas ces colonnes (et un acheteur peut ne jamais avoir mesuré sa
 * position). Absents = inconnus, jamais inventés.
 */
export interface DeliveryAddressSource {
  lat: number | null;
  lng: number | null;
  country: string | null;
  formattedAddress?: string | null;
  accuracyM?: number | null;
}

/**
 * Coordonnée SQL (NUMERIC, souvent renvoyée en texte par PostgREST) → nombre.
 *
 * ATTENTION : `Number(null)` vaut **0** et `Number("")` vaut **0**. Une
 * conversion naïve transformerait donc une position ABSENTE en coordonnée
 * (0, 0) — soit un point au large du golfe de Guinée, pire qu'aucune position.
 * Seuls un nombre fini ou un texte numérique non vide sont acceptés.
 */
export function toCoordinate(value: unknown): number | null {
  if (typeof value === "number") return Number.isFinite(value) ? value : null;
  if (typeof value === "string" && value.trim().length > 0) {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : null;
  }
  return null;
}

/**
 * Complète l'adresse de livraison d'une expédition avec ce que l'ACHETEUR a
 * défini pour sa commande (`orders.address_id` → `addresses`).
 *
 * Règle : le texte de l'adresse reste celui de l'acheteur, jamais réécrit. On
 * n'ajoute que ce qui manque et qui sert au livreur dans sa course :
 *   * `lat` / `lng` — sans elles, aucun itinéraire ni distance n'est calculable
 *     (« Coordonnées de collecte ou de livraison manquantes ») ;
 *   * `countryCode` — seulement s'il n'a pas été fourni explicitement (une
 *     valeur par défaut ne doit pas masquer le pays réel de l'adresse).
 *
 * Une coordonnée fournie explicitement par l'appelant n'est jamais écrasée.
 * Une adresse dont la position est (0, 0) — sentinelle d'une mesure jamais
 * faite — est traitée comme SANS position : on n'envoie pas le livreur au large.
 */
export function completeDropoffFromAddress<
  T extends {
    countryCode: string;
    countryProvided?: boolean;
    lat: number | null;
    lng: number | null;
    formattedAddress?: string | null;
    accuracyM?: number | null;
  },
>(
  dropoff: T,
  address: DeliveryAddressSource | null,
): T & { formattedAddress: string | null; accuracyM: number | null } {
  if (!address) {
    return {
      ...dropoff,
      formattedAddress: dropoff.formattedAddress ?? null,
      accuracyM: dropoff.accuracyM ?? null,
    };
  }

  const country = (address.country ?? "").trim().toUpperCase();
  const useAddressCountry =
    dropoff.countryProvided !== true && /^[A-Z]{2}$/.test(country);

  const addressHasPosition =
    address.lat !== null && address.lng !== null && !(address.lat === 0 && address.lng === 0);

  return {
    ...dropoff,
    lat: dropoff.lat ?? (addressHasPosition ? address.lat : null),
    lng: dropoff.lng ?? (addressHasPosition ? address.lng : null),
    countryCode: useAddressCountry ? country : dropoff.countryCode,
    // Adresse reconnue et précision : seulement si l'appelant n'en a pas fourni.
    formattedAddress: dropoff.formattedAddress ?? address.formattedAddress ?? null,
    accuracyM: dropoff.accuracyM ?? address.accuracyM ?? null,
  };
}
