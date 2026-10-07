/**
 * IBXpress – Livraison : service de mission (SERVEUR UNIQUEMENT).
 *
 * Responsabilités :
 *  - créer une expédition pour UN vendeur d'une commande, en calculant les
 *    montants côté serveur (§7, §20) et en figeant un snapshot ;
 *  - écrire le journal d'événements immuable (§27) ;
 *  - appliquer les transitions de statut de façon ATOMIQUE (RPC SQL, §33).
 *
 * Règles clés :
 *  - le prix n'est JAMAIS fourni par le client ;
 *  - aucune donnée n'est recalculée après confirmation (§7) ;
 *  - le montant du livreur reste nul tant que la livraison n'a pas eu lieu (§21).
 */

import { HttpError } from "../http";
import { assertDbOk, createServiceClient } from "../supabaseServer";
import {
  COVERAGE_LEVELS,
  DELIVERY_EVENT_SOURCES,
  DELIVERY_EVENT_TYPES,
  DELIVERY_MODES,
  DELIVERY_RATE_MODELS,
  DELIVERY_STATUS,
  type CoverageLevel,
  type DeliveryMode,
  type DeliveryStatus,
} from "./constants";
import { DELIVERY_CONFIG } from "./config";
import { mapRateRow } from "./mappers";
import {
  completeDropoffFromAddress,
  mapDeliveryEventRow,
  mapDeliveryOrderRow,
  toCoordinate,
  toDeliveryOrderInsertRow,
  type DeliveryAddressSource,
} from "./missionMappers";
import {
  MISSION_ACTIONS,
  canPerformMissionAction,
  type MissionActor,
} from "./missionPermissions";
import { isValidPoint } from "./maps/geo";
import type { GeoPoint } from "./maps/types";
import { applyFreeDeliveryThreshold, computeDeliveryFee, splitDeliveryAmounts } from "./pricing";
import { estimateTrip } from "./tripDistance";
import type { DeliveryEvent, DeliveryOrder, DeliveryPlace } from "./types";
import type { MissionCreateValue } from "./validation";
import type { DbRow } from "./mappers";

export type ServiceClient = ReturnType<typeof createServiceClient>;

/* ─────────────────────── Journal d'événements (§27) ─────────────────────── */

export interface RecordEventInput {
  deliveryId: string;
  orderId: string | null;
  eventType: string;
  actorType: string;
  actorId: string | null;
  statusFrom?: DeliveryStatus | null;
  statusTo?: DeliveryStatus | null;
  source?: string;
  metadata?: Record<string, unknown>;
  lat?: number | null;
  lng?: number | null;
}

/**
 * Ajoute un événement au journal (INSERT uniquement : le journal est immuable).
 * Utilisé pour les événements qui ne changent pas le statut (devis, notes...).
 */
export async function recordDeliveryEvent(
  supabase: ServiceClient,
  input: RecordEventInput,
): Promise<DeliveryEvent> {
  const { data, error } = await supabase
    .from("delivery_events")
    .insert({
      delivery_id: input.deliveryId,
      order_id: input.orderId,
      event_type: input.eventType,
      actor_type: input.actorType,
      actor_id: input.actorId,
      status_from: input.statusFrom ?? null,
      status_to: input.statusTo ?? null,
      source: input.source ?? DELIVERY_EVENT_SOURCES.API,
      metadata: input.metadata ?? {},
      lat: input.lat ?? null,
      lng: input.lng ?? null,
    })
    .select("*")
    .maybeSingle();

  assertDbOk(error, "delivery_events");
  if (!data) throw new HttpError(500, "Le journal de livraison n'a pas pu être écrit.");
  return mapDeliveryEventRow(data);
}

/* ───────────────────────────── Chargements ─────────────────────────────── */

export async function loadMission(
  supabase: ServiceClient,
  missionId: string,
): Promise<DeliveryOrder | null> {
  const { data, error } = await supabase
    .from("delivery_orders")
    .select("*")
    .eq("id", missionId)
    .maybeSingle();

  assertDbOk(error, "delivery_orders");
  return data ? mapDeliveryOrderRow(data) : null;
}

export async function loadMissionEvents(
  supabase: ServiceClient,
  missionId: string,
): Promise<DeliveryEvent[]> {
  const { data, error } = await supabase
    .from("delivery_events")
    .select("*")
    .eq("delivery_id", missionId)
    .order("created_at", { ascending: true });

  assertDbOk(error, "delivery_events");
  return (data ?? []).map((row) => mapDeliveryEventRow(row));
}

export interface MissionBundle {
  mission: DeliveryOrder;
  events: DeliveryEvent[];
}

export async function loadMissionBundle(
  supabase: ServiceClient,
  missionId: string,
): Promise<MissionBundle | null> {
  const mission = await loadMission(supabase, missionId);
  if (!mission) return null;
  const events = await loadMissionEvents(supabase, missionId);
  return { mission, events };
}

/* ──────────────────────── Création d'une mission (§6, §7) ───────────────── */

export interface CreateMissionParams {
  actorType: MissionActor;
  actorId: string;
  isAdmin: boolean;
  input: MissionCreateValue;
}

/** Une expédition ne peut être créée que sur une commande non expédiée. */
export const ORDER_STATUSES_ALLOWING_DELIVERY: readonly string[] = ["pending", "confirmed"];

/**
 * États de paiement qui AUTORISENT l'expédition d'une commande.
 *
 * POURQUOI CETTE GARDE : rien n'empêchait d'expédier — puis de LIVRER — une
 * commande jamais réglée. On a réellement observé des commandes `delivered` avec
 * `payment_status = 'unpaid'` : le vendeur livrait sans être payé, et le client
 * découvrait une dette à traiter plus tard. Au lancement, c'est intenable.
 *
 *   paid          → réglé (portefeuille ou partenaire) ;
 *   cod_pending   → paiement à la livraison accordé : le livreur encaisse les frais ;
 *   cod_collected → frais déjà encaissés par le livreur ;
 *   cod_incident  → incident déclaré, la décision revient à l'administration.
 */
export const PAYMENT_STATUSES_ALLOWING_DELIVERY: readonly string[] = [
  "paid",
  "cod_pending",
  "cod_collected",
  "cod_incident",
];

/**
 * Une commande peut-elle être expédiée au regard de son paiement ?
 *
 * Un état VIDE (colonne absente d'une base non migrée) ne bloque pas : l'objectif
 * est de fermer le trou, pas de paralyser une installation en cours de mise à jour.
 * Un état explicite `unpaid`/`pending`, en revanche, refuse l'expédition.
 */
export function paymentAllowsDelivery(paymentStatus: unknown): boolean {
  const value = typeof paymentStatus === "string" ? paymentStatus.trim().toLowerCase() : "";
  if (value.length === 0) return true;
  return PAYMENT_STATUSES_ALLOWING_DELIVERY.includes(value);
}

/** Colonne absente (migration non appliquée) : PostgREST 204 / PostgreSQL 42703. */
function isMissingColumnError(error: { code?: string; message?: string } | null): boolean {
  if (!error) return false;
  return (
    error.code === "PGRST204" ||
    error.code === "42703" ||
    /column .* does not exist/i.test(error.message ?? "")
  );
}

/**
 * Adresse enregistrée par l'acheteur pour sa commande (position + pays).
 *
 * LECTURE SEULE, tolérante : une adresse absente, supprimée ou illisible ne doit
 * jamais empêcher la création de l'expédition — elle prive simplement le livreur
 * de la position exacte, ce qui est signalé dans le journal du serveur.
 */
async function loadDeliveryAddress(
  supabase: ServiceClient,
  addressId: unknown,
): Promise<DeliveryAddressSource | null> {
  const id = typeof addressId === "string" && addressId.length > 0 ? addressId : null;
  if (!id) return null;

  const { data, error } = await supabase
    .from("addresses")
    .select("lat, lng, country, formatted_address, accuracy_m")
    .eq("id", id)
    .maybeSingle();

  if (error) {
    console.warn("[delivery-api] adresse de livraison illisible:", error.message);
    return null;
  }
  if (!data) return null;

  return {
    lat: toCoordinate(data.lat),
    lng: toCoordinate(data.lng),
    country: typeof data.country === "string" ? data.country : null,
    formattedAddress:
      typeof data.formatted_address === "string" && data.formatted_address.trim().length > 0
        ? data.formatted_address
        : null,
    accuracyM: toCoordinate(data.accuracy_m),
  };
}

export async function createMission(
  supabase: ServiceClient,
  params: CreateMissionParams,
): Promise<DeliveryOrder> {
  const { actorType, actorId, isAdmin, input } = params;
  const { dropoff: requestedDropoff } = input;

  /* 1. La commande doit exister et l'appelant doit y être autorisé. */
  const orderRes = await supabase
    .from("orders")
    .select("id, user_id, status, address_id, payment_status, payment_method")
    .eq("id", input.orderId)
    .maybeSingle();
  assertDbOk(orderRes.error, "orders");
  if (!orderRes.data) throw new HttpError(404, "Commande introuvable.");

  const order = orderRes.data as DbRow;
  const orderOwnerId = String(order.user_id);
  const orderStatus = String(order.status);

  /**
   * 1bis. L'adresse de livraison appartient à l'acheteur : sa POSITION exacte
   * (et son pays) complètent la demande quand l'appelant ne les fournit pas —
   * sans elles, le livreur n'a ni itinéraire ni distance. Le texte de l'adresse
   * n'est jamais réécrit, et une coordonnée explicitement transmise reste
   * prioritaire. Une adresse illisible ne bloque jamais la création.
   */
  const dropoff = completeDropoffFromAddress(
    requestedDropoff,
    await loadDeliveryAddress(supabase, order.address_id),
  );

  if (actorType === "buyer" && orderOwnerId !== actorId) {
    throw new HttpError(403, "Vous n'avez pas accès à cette commande.");
  }
  if (!ORDER_STATUSES_ALLOWING_DELIVERY.includes(orderStatus)) {
    throw new HttpError(
      409,
      `Cette commande ne peut plus recevoir d'expédition (statut : ${orderStatus}).`,
    );
  }

  /**
   * 1ter. GARDE DE PAIEMENT (§3) : on n'expédie pas une commande non réglée.
   *
   * Sans ce contrôle, un vendeur pouvait livrer une commande jamais payée — le
   * cas s'est produit. Le paiement à la livraison reste autorisé : dans ce cas le
   * livreur encaisse les frais de livraison à la remise.
   */
  const orderPaymentStatus = (order as DbRow).payment_status;
  if (!paymentAllowsDelivery(orderPaymentStatus)) {
    throw new HttpError(
      409,
      "Cette commande n'est pas réglée : demandez le paiement au client avant de l'expédier. "
        + "(Le paiement à la livraison, accordé dans une facture, l'autorise : il reste alors "
        + "à encaisser les frais de livraison à la remise.)",
    );
  }

  /* 2. Détermination du vendeur concerné + montant produit (§20). */
  const itemsRes = await supabase
    .from("order_items")
    .select("product_id, quantity, unit_price")
    .eq("order_id", input.orderId);
  assertDbOk(itemsRes.error, "order_items");

  const items = (itemsRes.data ?? []) as Array<{
    product_id: string;
    quantity: number;
    unit_price: number | string;
  }>;
  if (items.length === 0) {
    throw new HttpError(409, "Cette commande ne contient aucun article.");
  }

  const productIds = [...new Set(items.map((item) => String(item.product_id)))];
  const productsRes = await supabase.from("products").select("id, seller_id").in("id", productIds);
  assertDbOk(productsRes.error, "products");

  const sellerByProduct = new Map<string, string>();
  for (const row of (productsRes.data ?? []) as DbRow[]) {
    sellerByProduct.set(String(row.id), String(row.seller_id));
  }

  const amountBySeller = new Map<string, number>();
  for (const item of items) {
    const sellerId = sellerByProduct.get(String(item.product_id));
    if (!sellerId) continue;
    const lineTotal = Number(item.unit_price) * Number(item.quantity);
    amountBySeller.set(sellerId, (amountBySeller.get(sellerId) ?? 0) + lineTotal);
  }

  const sellers = [...amountBySeller.keys()];
  if (sellers.length === 0) {
    throw new HttpError(409, "Impossible d'identifier le vendeur de cette commande.");
  }

  let sellerId = input.sellerId ?? null;
  if (sellerId) {
    if (!amountBySeller.has(sellerId)) {
      throw new HttpError(403, "Cette commande ne contient aucun article de ce vendeur.");
    }
  } else if (sellers.length === 1) {
    sellerId = sellers[0];
  } else {
    throw new HttpError(
      400,
      "Commande multi-vendeurs : précisez le vendeur de l'expédition (sellerId).",
    );
  }

  if (actorType === "seller") {
    const callerSellerId = await loadSellerIdForUser(supabase, actorId);
    if (!callerSellerId || callerSellerId !== sellerId) {
      throw new HttpError(403, "Vous n'êtes pas le vendeur de cette expédition.");
    }
  }

  const productAmount = amountBySeller.get(sellerId) ?? 0;

  /* 3. Options de livraison du vendeur (§2). */
  const settingsRes = await supabase
    .from("seller_delivery_settings")
    .select("*")
    .eq("seller_id", sellerId)
    .maybeSingle();
  assertDbOk(settingsRes.error, "seller_delivery_settings");
  if (!settingsRes.data) {
    throw new HttpError(409, "Ce vendeur n'a pas encore configuré ses options de livraison.");
  }
  const settings = settingsRes.data as DbRow;
  const enabledModes = (Array.isArray(settings.enabled_modes) ? settings.enabled_modes : []) as string[];
  if (!enabledModes.includes(input.mode)) {
    throw new HttpError(409, "Ce mode de livraison n'est pas proposé par ce vendeur.");
  }
  const sellerCurrency = String(settings.currency ?? DELIVERY_CONFIG.defaultCurrency);
  const sellerCountry = String(settings.country_code ?? DELIVERY_CONFIG.defaultCountryCode);

  /* 4. Le pays de livraison doit être explicitement activé (§2). */
  const countryRes = await supabase
    .from("delivery_countries")
    .select("country_code, is_active")
    .eq("country_code", dropoff.countryCode)
    .maybeSingle();
  assertDbOk(countryRes.error, "delivery_countries");
  if (!countryRes.data || countryRes.data.is_active !== true) {
    throw new HttpError(
      409,
      `La livraison vers ${dropoff.countryCode} n'est pas activée par IBXpress.`,
    );
  }

  /* 5. Zone éventuelle (§2) : elle porte son niveau de couverture. */
  let zoneRow: DbRow | null = null;
  if (input.zoneId) {
    const zoneRes = await supabase
      .from("delivery_zones")
      .select("*")
      .eq("id", input.zoneId)
      .maybeSingle();
    assertDbOk(zoneRes.error, "delivery_zones");
    if (!zoneRes.data || String(zoneRes.data.seller_id) !== sellerId) {
      throw new HttpError(404, "Zone de livraison introuvable pour ce vendeur.");
    }
    zoneRow = zoneRes.data as DbRow;
  }

  /* 6. Point de collecte du vendeur (§6). */
  const pointsRes = await supabase
    .from("seller_pickup_points")
    .select("*")
    .eq("seller_id", sellerId)
    .eq("is_active", true)
    .order("is_default", { ascending: false })
    .order("created_at", { ascending: true });
  assertDbOk(pointsRes.error, "seller_pickup_points");
  const points = (pointsRes.data ?? []) as DbRow[];

  let point: DbRow | null = null;
  if (input.pickupPointId) {
    point = points.find((row) => String(row.id) === input.pickupPointId) ?? null;
    if (!point) throw new HttpError(404, "Point de collecte introuvable pour ce vendeur.");
  } else {
    point = points.find((row) => row.is_default === true) ?? points[0] ?? null;
  }
  if (!point) {
    throw new HttpError(
      409,
      "Ce vendeur n'a pas de point de collecte : le livreur ne saurait pas où récupérer le colis.",
    );
  }

  /*
   * Niveau de couverture. Phase 3 : déduit de la zone choisie, du pays, puis de
   * la ville. L'arbitrage réel par distance arrive avec le MapsProvider (Phase 8).
   */
  let coverageLevel: CoverageLevel = COVERAGE_LEVELS.LOCAL;
  if (zoneRow && typeof zoneRow.coverage_level === "string") {
    coverageLevel = zoneRow.coverage_level as CoverageLevel;
  } else if (dropoff.countryCode !== sellerCountry) {
    coverageLevel = COVERAGE_LEVELS.INTERNATIONAL;
  } else {
    const pickupCity = String(point.city ?? "").trim().toLowerCase();
    const dropoffCity = String(dropoff.city ?? "").trim().toLowerCase();
    if (pickupCity.length > 0 && dropoffCity.length > 0 && pickupCity !== dropoffCity) {
      coverageLevel = COVERAGE_LEVELS.NATIONAL;
    }
  }

  const coverageAllowed =
    coverageLevel === COVERAGE_LEVELS.LOCAL
      ? settings.supports_local !== false
      : coverageLevel === COVERAGE_LEVELS.NATIONAL
        ? settings.supports_national === true
        : settings.supports_international === true;

  if (!coverageAllowed) {
    throw new HttpError(
      409,
      `Ce vendeur ne propose pas la livraison ${coverageLevel} vers cette destination.`,
    );
  }

  /* 7. Tarif applicable (§3) : ligne dédiée, sinon tarif général du mode. */
  const ratesRes = await supabase
    .from("delivery_rates")
    .select("*")
    .eq("seller_id", sellerId)
    .eq("mode", input.mode)
    .eq("is_active", true);
  assertDbOk(ratesRes.error, "delivery_rates");
  const rates = (ratesRes.data ?? []) as DbRow[];

  let rateRow: DbRow | null = null;
  if (input.rateId) {
    rateRow = rates.find((row) => String(row.id) === input.rateId) ?? null;
    if (!rateRow) {
      throw new HttpError(404, "Tarif de livraison introuvable pour ce vendeur et ce mode.");
    }
  } else if (zoneRow) {
    rateRow =
      rates.find((row) => row.zone_id !== null && String(row.zone_id) === String(zoneRow?.id)) ??
      null;
  }
  if (!rateRow) rateRow = rates.find((row) => row.zone_id === null) ?? null;

  /* 8. Calcul du prix CÔTÉ SERVEUR (§3, §7, §20). */
  /**
   * DISTANCE vendeur → acheteur, mesurée AVANT le calcul du prix.
   *
   * Un tarif « base + prix/km » ne peut pas être chiffré sans elle : sans cette
   * estimation, le vendeur qui a configuré 50 FCFA/km obtenait systématiquement
   * « sur devis », alors que la distance est calculable depuis son point de
   * collecte et l'adresse de livraison. Le résultat est étiqueté (« itinéraire »
   * ou approximation à vol d'oiseau) et mémorisé sur la mission.
   */
  const pointCoords: GeoPoint | null =
    point.lat === null || point.lat === undefined || point.lng === null || point.lng === undefined
      ? null
      : { lat: Number(point.lat), lng: Number(point.lng) };

  const dropoffPoint: GeoPoint | null =
    dropoff.lat === null || dropoff.lat === undefined || dropoff.lng === null || dropoff.lng === undefined
      ? null
      : { lat: Number(dropoff.lat), lng: Number(dropoff.lng) };

  const tripDistance = await estimateTrip(
    pointCoords && isValidPoint(pointCoords) ? pointCoords : null,
    dropoffPoint && isValidPoint(dropoffPoint) ? dropoffPoint : null,
  );

  const pricingResult = rateRow
    ? computeDeliveryFee({
        rate: mapRateRow(rateRow),
        distanceKm: tripDistance ? tripDistance.distanceKm : null,
        weightKg: input.parcel.weightKg,
        parcelValue: input.parcel.value,
      })
    : {
        fee: null,
        currency: sellerCurrency,
        model: DELIVERY_RATE_MODELS.QUOTE,
        breakdown: [],
        requiresQuote: true,
      };

  const freeAbove = settings.free_delivery_above;
  let deliveryFee = pricingResult.fee;
  if (deliveryFee !== null) {
    deliveryFee = applyFreeDeliveryThreshold(
      deliveryFee,
      productAmount,
      freeAbove === null || freeAbove === undefined ? null : Number(freeAbove),
      sellerCurrency,
    ).fee;
  }

  const split =
    deliveryFee === null
      ? null
      : splitDeliveryAmounts({
          productAmount,
          deliveryFee,
          currency: sellerCurrency,
          platformFeePercent: DELIVERY_CONFIG.platformDeliveryFeePercent,
        });

  const requiresQuote = deliveryFee === null;

  const pickup: DeliveryPlace = {
    address: String(point.address_line ?? ""),
    city: point.city === null || point.city === undefined ? null : String(point.city),
    lat: point.lat === null || point.lat === undefined ? null : Number(point.lat),
    lng: point.lng === null || point.lng === undefined ? null : Number(point.lng),
    contactName:
      point.contact_name === null || point.contact_name === undefined
        ? null
        : String(point.contact_name),
    contactPhone:
      point.contact_phone === null || point.contact_phone === undefined
        ? null
        : String(point.contact_phone),
    instructions:
      point.instructions === null || point.instructions === undefined
        ? null
        : String(point.instructions),
  };

  /* 9. Création de la mission : snapshot figé (§7). */
  const insertRow = toDeliveryOrderInsertRow({
    orderId: input.orderId,
    sellerId,
    buyerId: orderOwnerId,
    mode: input.mode,
    status: DELIVERY_STATUS.CREATED,
    countryCode: sellerCountry,
    coverageLevel,
    zoneId: zoneRow ? String(zoneRow.id) : null,
    rateId: rateRow ? String(rateRow.id) : null,
    pickupPointId: String(point.id),
    pickup,
    dropoff: {
      address: dropoff.address,
      city: dropoff.city,
      countryCode: dropoff.countryCode,
      lat: dropoff.lat,
      lng: dropoff.lng,
      contactName: dropoff.contactName,
      contactPhone: dropoff.contactPhone,
      instructions: dropoff.instructions,
    },
    parcel: input.parcel,
    pricing: {
      rateModel: pricingResult.model,
      currency: sellerCurrency,
      // Distance mesurée à la création (itinéraire ou approximation étiquetée).
      distanceKm: tripDistance ? tripDistance.distanceKm : null,
      durationMinutes: tripDistance ? tripDistance.durationMinutes : null,
      productAmount,
      deliveryFee,
      platformFee: split ? split.platformFee : null,
      sellerAmount: split ? split.sellerAmount : null,
      // §21 : la rémunération du livreur n'est jamais acquise à la création.
      driverAmount: split ? split.driverAmount : null,
      requiresQuote,
      quoteAmount: null,
      quoteValidatedAt: null,
    },
    createdBy: actorId,
  });

  /**
   * Insertion TOLÉRANTE : `dropoff_formatted_address` et `dropoff_accuracy_m`
   * viennent de la migration 50. Sur une base qui ne l'a pas encore reçue,
   * PostgreSQL refuse l'insertion (« column does not exist ») : on la rejoue
   * sans ces deux colonnes plutôt que de bloquer la livraison (§14).
   */
  let inserted = await supabase
    .from("delivery_orders")
    .insert(insertRow)
    .select("*")
    .maybeSingle();

  if (inserted.error && isMissingColumnError(inserted.error)) {
    console.warn(
      "[delivery-api] migration 50 absente : expédition créée sans adresse reconnue ni précision GPS.",
    );
    const { dropoff_formatted_address: _formatted, dropoff_accuracy_m: _accuracy, ...withoutOptional } =
      insertRow;
    inserted = await supabase
      .from("delivery_orders")
      .insert(withoutOptional)
      .select("*")
      .maybeSingle();
  }

  assertDbOk(inserted.error, "delivery_orders");
  if (!inserted.data) throw new HttpError(500, "L'expédition n'a pas pu être créée.");

  const mission = mapDeliveryOrderRow(inserted.data);

  /* 10. Journal (§27) : création + éventuelle demande de devis. */
  await recordDeliveryEvent(supabase, {
    deliveryId: mission.id,
    orderId: mission.orderId,
    eventType: DELIVERY_EVENT_TYPES.DELIVERY_CREATED,
    actorType,
    actorId,
    statusFrom: null,
    statusTo: DELIVERY_STATUS.CREATED,
    metadata: {
      mode: input.mode,
      rateModel: pricingResult.model,
      rateId: mission.rateId,
      zoneId: mission.zoneId,
      coverageLevel,
      productAmount,
      deliveryFee,
      driverAmount: split ? split.driverAmount : null,
      requiresQuote,
    },
  });

  if (requiresQuote) {
    await recordDeliveryEvent(supabase, {
      deliveryId: mission.id,
      orderId: mission.orderId,
      eventType: DELIVERY_EVENT_TYPES.QUOTE_REQUESTED,
      actorType: "system",
      actorId: null,
      statusFrom: DELIVERY_STATUS.CREATED,
      statusTo: DELIVERY_STATUS.CREATED,
      metadata: { reason: pricingResult.reason ?? "model_requires_quote" },
    });
  }

  return mission;
}




/** Identifiant de la boutique de l'utilisateur (ou null). */
export async function loadSellerIdForUser(
  supabase: ServiceClient,
  userId: string,
): Promise<string | null> {
  const { data, error } = await supabase
    .from("seller_profiles")
    .select("id")
    .eq("user_id", userId)
    .maybeSingle();

  assertDbOk(error, "seller_profiles");
  return data?.id ? String(data.id) : null;
}

/* ─────────────── Transition atomique + journal (§27, §33) ───────────────── */

export interface ApplyTransitionParams {
  missionId: string;
  expectedStatus: DeliveryStatus;
  newStatus: DeliveryStatus;
  eventType: string;
  actorType: string;
  actorId: string | null;
  metadata?: Record<string, unknown>;
  markConfirmed?: boolean;
  markCancelled?: boolean;
  cancelReason?: string | null;
  source?: string;
}

/**
 * Applique une transition de statut ET écrit l'événement dans la même
 * transaction (RPC SQL). `expectedStatus` agit comme un verrou optimiste :
 * si la mission a changé d'état entre-temps, l'appel échoue en 409.
 */
export async function applyMissionTransition(
  supabase: ServiceClient,
  params: ApplyTransitionParams,
): Promise<DeliveryOrder> {
  const { data, error } = await supabase.rpc("delivery_apply_transition", {
    p_delivery_id: params.missionId,
    p_expected_status: params.expectedStatus,
    p_new_status: params.newStatus,
    p_event_type: params.eventType,
    p_actor_type: params.actorType,
    p_actor_id: params.actorId,
    p_metadata: params.metadata ?? {},
    p_mark_confirmed: params.markConfirmed ?? false,
    p_mark_cancelled: params.markCancelled ?? false,
    p_cancel_reason: params.cancelReason ?? null,
    p_source: params.source ?? DELIVERY_EVENT_SOURCES.API,
  });

  if (error) {
    if (/Transition impossible/i.test(error.message)) {
      throw new HttpError(
        409,
        "La mission a changé d'état entre-temps. Rechargez la page avant de réessayer.",
      );
    }
    console.error("[delivery-api] transition:", error.message);
    throw new HttpError(500, "La transition de livraison n'a pas pu être appliquée.");
  }

  const rows = Array.isArray(data) ? data : data ? [data] : [];
  const row = rows[0] as DbRow | undefined;
  if (!row) throw new HttpError(500, "La transition de livraison n'a pas abouti.");

  return mapDeliveryOrderRow(row);
}

/* ───────────────────────────── Actions (§8, §33) ────────────────────────── */

export interface MissionActionParams {
  mission: DeliveryOrder;
  actorType: MissionActor;
  actorId: string | null;
}

/**
 * Confirmation de l'expédition (§1 : « commande payée/confirmée »).
 * Refusée tant qu'un devis n'est pas validé (§3, modèle 5).
 */
export async function confirmMission(
  supabase: ServiceClient,
  params: MissionActionParams,
): Promise<DeliveryOrder> {
  const { mission, actorType, actorId } = params;

  const decision = canPerformMissionAction(actorType, MISSION_ACTIONS.CONFIRM, {
    status: mission.status,
    requiresQuote: mission.pricing.requiresQuote,
    deliveryFee: mission.pricing.deliveryFee,
    targetStatus: DELIVERY_STATUS.WAITING_FOR_DRIVER,
  });
  if (!decision.allowed) throw new HttpError(409, decision.reason ?? "Action non autorisée.");

  return applyMissionTransition(supabase, {
    missionId: mission.id,
    expectedStatus: mission.status,
    newStatus: DELIVERY_STATUS.WAITING_FOR_DRIVER,
    eventType: DELIVERY_EVENT_TYPES.DELIVERY_CONFIRMED,
    actorType,
    actorId,
    markConfirmed: true,
    metadata: {
      deliveryFee: mission.pricing.deliveryFee,
      driverAmount: mission.pricing.driverAmount,
      mode: mission.mode,
    },
  });
}

export interface CancelMissionParams extends MissionActionParams {
  reason: string | null;
}

/**
 * Annulation d'une mission avant collecte (§17 : état exceptionnel).
 * Le droit d'annuler dépend de l'acteur ET du statut courant (§33).
 */
export async function cancelMission(
  supabase: ServiceClient,
  params: CancelMissionParams,
): Promise<DeliveryOrder> {
  const { mission, actorType, actorId, reason } = params;

  const decision = canPerformMissionAction(actorType, MISSION_ACTIONS.CANCEL, {
    status: mission.status,
    requiresQuote: mission.pricing.requiresQuote,
    deliveryFee: mission.pricing.deliveryFee,
    targetStatus: DELIVERY_STATUS.CANCELLED,
  });
  if (!decision.allowed) throw new HttpError(409, decision.reason ?? "Action non autorisée.");

  return applyMissionTransition(supabase, {
    missionId: mission.id,
    expectedStatus: mission.status,
    newStatus: DELIVERY_STATUS.CANCELLED,
    eventType: DELIVERY_EVENT_TYPES.DELIVERY_CANCELLED,
    actorType,
    actorId,
    markCancelled: true,
    cancelReason: reason,
    metadata: { reason, previousStatus: mission.status },
  });
}

/** Seuil de livraison offerte du vendeur (§2). */
async function loadFreeDeliveryAbove(
  supabase: ServiceClient,
  sellerId: string,
): Promise<number | null> {
  const { data, error } = await supabase
    .from("seller_delivery_settings")
    .select("free_delivery_above")
    .eq("seller_id", sellerId)
    .maybeSingle();

  assertDbOk(error, "seller_delivery_settings");
  if (!data || data.free_delivery_above === null || data.free_delivery_above === undefined) {
    return null;
  }
  const parsed = Number(data.free_delivery_above);
  return Number.isFinite(parsed) ? parsed : null;
}

export interface ValidateQuoteParams extends MissionActionParams {
  amount: number;
}

/**
 * Validation d'un devis de livraison (§3, modèle 5).
 *
 * Le tarif est écrit AVANT la confirmation de l'expédition : c'est la seule
 * fenêtre autorisée (§7 : aucun recalcul après engagement de l'acheteur).
 * Le montant du livreur est recalculé à partir de la répartition serveur (§20).
 */
export async function validateMissionQuote(
  supabase: ServiceClient,
  params: ValidateQuoteParams,
): Promise<DeliveryOrder> {
  const { mission, actorType, actorId, amount } = params;

  const decision = canPerformMissionAction(actorType, MISSION_ACTIONS.VALIDATE_QUOTE, {
    status: mission.status,
    requiresQuote: mission.pricing.requiresQuote,
    deliveryFee: mission.pricing.deliveryFee,
    quoteAmount: amount,
    targetStatus: mission.status,
  });
  if (!decision.allowed) throw new HttpError(409, decision.reason ?? "Action non autorisée.");

  const freeAbove = await loadFreeDeliveryAbove(supabase, mission.sellerId);
  const applied = applyFreeDeliveryThreshold(
    amount,
    mission.pricing.productAmount,
    freeAbove,
    mission.pricing.currency,
  ).fee;

  const split = splitDeliveryAmounts({
    productAmount: mission.pricing.productAmount,
    deliveryFee: applied,
    currency: mission.pricing.currency,
    platformFeePercent: DELIVERY_CONFIG.platformDeliveryFeePercent,
  });

  const { data, error } = await supabase
    .from("delivery_orders")
    .update({
      delivery_fee: applied,
      platform_fee: split.platformFee,
      seller_amount: split.sellerAmount,
      driver_amount: split.driverAmount,
      requires_quote: false,
      quote_amount: applied,
      quote_validated_by: actorId,
      quote_validated_at: new Date().toISOString(),
    })
    .eq("id", mission.id)
    // Verrou : le devis n'est modifiable que tant que l'expédition n'est pas confirmée.
    .eq("status", DELIVERY_STATUS.CREATED)
    .select("*")
    .maybeSingle();

  assertDbOk(error, "delivery_orders");
  if (!data) {
    throw new HttpError(
      409,
      "Le tarif ne peut plus être modifié : l'expédition a déjà été confirmée ou annulée.",
    );
  }

  const updated = mapDeliveryOrderRow(data);

  await recordDeliveryEvent(supabase, {
    deliveryId: mission.id,
    orderId: mission.orderId,
    eventType: DELIVERY_EVENT_TYPES.QUOTE_VALIDATED,
    actorType,
    actorId,
    statusFrom: updated.status,
    statusTo: updated.status,
    metadata: {
      quoteAmount: applied,
      deliveryFee: applied,
      driverAmount: split.driverAmount,
      previousRequiresQuote: mission.pricing.requiresQuote,
    },
  });

  return updated;
}
