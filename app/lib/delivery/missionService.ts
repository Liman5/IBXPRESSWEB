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
import {
  checkModeConsistency,
  describeMissingModeReason,
  describePickupOnlyOrder,
  isPickupMode,
  modeLabel,
} from "./modeConsistency";
import { mapRateRow } from "./mappers";
import { asNullableString } from "./mappers";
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
import { notifyChat } from "../chat/notify";
import { notifyEvent } from "../notifications/service";
import { formatOrderReference } from "../orders/orderReference";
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

async function networkCommission(supabase: ServiceClient):Promise<number> {
  if(process.env.TRUST_SETTINGS_APPLY!=="enabled")return DELIVERY_CONFIG.platformDeliveryFeePercent;
  const result=await supabase.from("trust_config").select("values_json").maybeSingle();
  assertDbOk(result.error,"barème de livraison");
  return result.data ? Number(result.data.values_json.commission)/100 : DELIVERY_CONFIG.platformDeliveryFeePercent;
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
    .select("id, user_id, status, address_id, payment_status, payment_method, delivery_method")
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

  if (orderStatus === "pending") {
    const invoice = await supabase.from("chat_invoices").select("*").eq("order_id", input.orderId).maybeSingle();
    if (invoice.error && invoice.error.code !== "42P01" && invoice.error.code !== "PGRST205") {
      assertDbOk(invoice.error, "chat_invoices");
    }
    if (invoice.data?.wallet_transaction_id) {
      throw new HttpError(409, "Confirmez la prise en charge de cette commande dans la conversation avant de l’expédier.");
    }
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

  /*
   * ═══ E5 — OPTIONS D'EXÉCUTION ════════════════════════════════════════════════
   *
   *   * transporteur externe : REFUSÉ tant que l'intégration et le suivi réels ne
   *     sont pas prêts. Aucune fausse expédition ne doit pouvoir être créée ;
   *   * « je livre moi-même » : seulement avec le mode `seller_driver` (le
   *     vendeur est l'exécutant, aucun membre d'équipe n'est créé).
   */
  if (input.mode === DELIVERY_MODES.EXTERNAL_CARRIER) {
    throw new HttpError(
      409,
      "Le transporteur externe est indisponible pour le moment : choisissez le réseau IBXpress, votre équipe, ou livrez vous-même.",
      { mode: input.mode, unavailable: true },
    );
  }

  if (input.selfDelivery && input.mode !== DELIVERY_MODES.SELLER_DRIVER) {
    throw new HttpError(
      400,
      "« Je livre moi-même » ne s'applique qu'à une livraison exécutée par le vendeur.",
      { mode: input.mode, selfDelivery: true },
    );
  }

  /*
   * ═══ E4 — UNE SEULE VÉRITÉ DU MODE ═══════════════════════════════════════════
   *
   * Le mode de référence est celui du CLIENT : `order_deliveries.mode` (ce qu'il
   * a choisi et payé au panier). Sans ce contrôle, le vendeur choisissait
   * librement un autre mode dans son écran d'expédition : mesuré en base, des
   * missions étaient exécutées dans un mode différent de celui payé, sans aucune
   * trace ni information de l'acheteur.
   *
   * Un changement reste POSSIBLE (livreur indisponible, adresse particulière…)
   * mais il exige un MOTIF, il est journalisé (`MODE_OVERRIDDEN`) et annoncé au
   * client. Un changement silencieux est refusé.
   */
  const choiceRes = await supabase
    .from("order_deliveries")
    .select("mode, amount, currency, price_kind, status, selected_zone_id")
    .eq("order_id", input.orderId)
    .eq("seller_id", sellerId)
    .maybeSingle();

  /* Base non migrée (table absente) : on conserve le comportement historique. */
  const choiceTableMissing =
    choiceRes.error !== null && /order_deliveries|does not exist|schema cache/i.test(choiceRes.error.message ?? "");

  const clientChoice = choiceTableMissing ? null : ((choiceRes.data ?? null) as DbRow | null);
  const clientMode = clientChoice?.mode ? String(clientChoice.mode) : null;

  /*
   * ═══ E6 — RETRAIT CHEZ LE VENDEUR : AUCUNE EXPÉDITION ═══════════════════════
   *
   * Le retrait est un workflow distinct : le client vient chercher son colis et
   * la remise est prouvée par un CODE DE RETRAIT émis sur la COMMANDE
   * (`orderPickupService`). Aucun livreur n'intervient, donc aucune mission ne
   * doit pouvoir être créée — même « pour rendre service ».
   *
   * Sans ce refus, E4 laissait passer la création MOYENNANT UN MOTIF (le mode
   * diffère de celui payé) : un vendeur pouvait donc expédier une commande que
   * le client avait choisie en retrait. Le motif n'est pas une autorisation de
   * changer la nature de la réception.
   */
  if (isPickupMode(clientMode)) {
    throw new HttpError(409, describePickupOnlyOrder(), {
      clientMode,
      pickupOnly: true,
    });
  }

  /*
   * Défense en profondeur : les commandes ANTÉRIEURES n'ont pas toujours de ligne
   * `order_deliveries` (10 missions sur 12 mesurées sans choix client). Le mode
   * enregistré sur la commande fait alors référence : s'il vaut « retrait », la
   * création est refusée pour la même raison.
   */
  if (clientMode === null && isPickupMode(asNullableString(order.delivery_method))) {
    throw new HttpError(409, describePickupOnlyOrder(), {
      clientMode: "seller_pickup",
      pickupOnly: true,
      source: "orders.delivery_method",
    });
  }

  /*
   * Décision déléguée au module PUR `modeConsistency` : même règle testée
   * unitairement, aucune divergence possible entre le service et les tests.
   */
  const consistency = checkModeConsistency({
    clientMode,
    requestedMode: input.mode,
    reason: input.modeOverrideReason,
  });
  const modeChanged = consistency.modeChanged;
  const overrideReason = consistency.reason;

  if (consistency.needsReason) {
    throw new HttpError(409, describeMissingModeReason(clientMode ?? "", input.mode), {
      clientMode,
      requestedMode: input.mode,
      needsOverrideReason: true,
    });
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

  /*
   * ═══ PRIX DÉJÀ PAYÉ PAR LE CLIENT : AUCUN RECALCUL ═════════════════════════
   *
   * Quand la commande a été réglée, `order_deliveries.amount` est le montant
   * EXACT encaissé pour la livraison. Le mode choisi par le VENDEUR ne change
   * plus ce montant : il ne décide que de QUI le reçoit — réseau IBXpress (le
   * livreur) ou équipe / lui-même (le vendeur, qui rémunère son équipe).
   *
   * Sans cela, un vendeur sans tarif pour « son équipe » obtenait « sur devis »
   * sur une commande DÉJÀ PAYÉE : il devait retourner au chat pour un prix déjà
   * réglé.
   */
  const paidDeliveryAmount =
    clientChoice && clientChoice.amount !== null && clientChoice.amount !== undefined
      ? Math.round(Number(clientChoice.amount) * 100) / 100
      : null;
  const paidDeliveryCurrency =
    clientChoice?.currency === null || clientChoice?.currency === undefined
      ? sellerCurrency
      : String(clientChoice.currency);
  const pricingCurrency = paidDeliveryAmount !== null ? paidDeliveryCurrency : sellerCurrency;

  const freeAbove = settings.free_delivery_above;
  let deliveryFee = paidDeliveryAmount !== null ? paidDeliveryAmount : pricingResult.fee;

  /* Le seuil « livraison offerte » ne s'applique qu'à un prix RECALCULÉ. */
  if (paidDeliveryAmount === null && deliveryFee !== null) {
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
          currency: pricingCurrency,
          platformFeePercent: await networkCommission(supabase),
          /* Équipe du vendeur ou livraison par lui-même : la part livraison lui revient. */
          sellerExecutes: input.mode === DELIVERY_MODES.SELLER_DRIVER,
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
    /* E5 : « je livre moi-même » — marqueur explicite, aucun faux membre d'équipe. */
    sellerSelfDelivery: input.selfDelivery === true,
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
      /* Devise réellement utilisée : celle du montant payé s'il existe. */
      currency: pricingCurrency,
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
    /*
     * E5 — « Je livre moi-même » exige la colonne de la migration 104. Sans
     * elle, l'expédition serait ambiguë (mode seller_driver sans membre ni
     * marqueur) : on refuse clairement au lieu de créer une mission bancale.
     */
    if (input.selfDelivery === true && /seller_self_delivery/i.test(inserted.error.message ?? "")) {
      throw new HttpError(
        503,
        "La livraison par vous-même n'est pas encore activée : exécutez prisma/sql/104_seller_self_delivery.sql.",
        { migration: "104_seller_self_delivery" },
      );
    }

    console.warn(
      "[delivery-api] migration 50 ou 104 absente : expédition créée sans les colonnes optionnelles.",
    );
    const {
      dropoff_formatted_address: _formatted,
      dropoff_accuracy_m: _accuracy,
      seller_self_delivery: _selfDelivery,
      ...withoutOptional
    } = insertRow;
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
      /* E5 : trace lisible de « qui exécute » dès la création. */
      selfDelivery: mission.sellerSelfDelivery === true,
    },
  });

  /*
   * E5 — Le vendeur livre lui-même : on l'inscrit au journal comme une
   * assignation d'exécutant, distincte d'une assignation d'équipe.
   */
  if (mission.sellerSelfDelivery) {
    await recordDeliveryEvent(supabase, {
      deliveryId: mission.id,
      orderId: mission.orderId,
      eventType: DELIVERY_EVENT_TYPES.SELLER_SELF_ASSIGNED,
      actorType,
      actorId,
      statusFrom: DELIVERY_STATUS.CREATED,
      statusTo: DELIVERY_STATUS.CREATED,
      metadata: { executor: "seller", sellerId },
    });
  }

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

  /*
   * E4 — TRACE + INFORMATION DU CLIENT quand le mode exécuté diffère du mode payé.
   *
   * L'expédition est déjà créée : cette annonce ne doit JAMAIS la faire échouer
   * (le journal en base reste la garantie). Le client reçoit un message système
   * dans son fil vendeur + une notification.
   */
  if (modeChanged) {
    await recordDeliveryEvent(supabase, {
      deliveryId: mission.id,
      orderId: mission.orderId,
      eventType: DELIVERY_EVENT_TYPES.MODE_OVERRIDDEN,
      actorType,
      actorId,
      statusFrom: DELIVERY_STATUS.CREATED,
      statusTo: DELIVERY_STATUS.CREATED,
      metadata: {
        clientMode,
        missionMode: input.mode,
        reason: overrideReason,
        clientAmount: clientChoice?.amount ?? null,
        clientCurrency: clientChoice?.currency ?? null,
        clientPriceKind: clientChoice?.price_kind ?? null,
      },
    });

    await announceModeOverride(supabase, {
      orderId: mission.orderId,
      buyerId: orderOwnerId,
      sellerId,
      clientMode: clientMode ?? input.mode,
      missionMode: input.mode,
      reason: overrideReason,
    });
  }

  return mission;
}




/**
 * E4 — Annonce au CLIENT d'un changement de mode de livraison.
 *
 * Écrit un message SYSTÈME dans le fil acheteur ↔ vendeur (s'il existe) puis
 * notifie le client. Ne lève jamais : l'expédition est déjà créée, et le journal
 * `delivery_events` porte déjà la trace du changement.
 */
async function announceModeOverride(
  supabase: ServiceClient,
  params: {
    orderId: string;
    buyerId: string;
    sellerId: string;
    clientMode: string;
    missionMode: string;
    reason: string;
  },
): Promise<void> {
  try {
    const label = modeLabel;
    const reference = formatOrderReference(params.orderId);

    const { data: conversation } = await supabase
      .from("conversations")
      .select("id")
      .eq("buyer_id", params.buyerId)
      .eq("seller_id", params.sellerId)
      .eq("status", "open")
      .maybeSingle();

    /* Pas de fil ouvert : la trace reste le journal + la fiche de la mission. */
    if (!conversation?.id) return;
    const conversationId = String(conversation.id);

    const body =
      `Commande ${reference} : la livraison sera assurée par « ${label(params.missionMode)} » `
      + `au lieu de « ${label(params.clientMode)} ». Motif du vendeur : ${params.reason}`;

    const { error } = await supabase.from("messages").insert({
      conversation_id: conversationId,
      sender_id: null,
      sender_role: "system",
      type: "system",
      body,
      metadata: {
        order: { order_id: params.orderId, reference },
        delivery: {
          clientMode: params.clientMode,
          missionMode: params.missionMode,
          reason: params.reason,
        },
      },
    });

    if (error) {
      console.warn(`[delivery] changement de mode non publié dans le fil : ${error.message}`);
      return;
    }

    await notifyChat(supabase, {
      userId: params.buyerId,
      audience: "buyer",
      type: "chat_order",
      title: "Mode de livraison modifié",
      body,
      conversationId,
      orderId: params.orderId,
    });
  } catch (error) {
    console.warn(
      `[delivery] annonce du changement de mode impossible : ${
        error instanceof Error ? error.message : String(error)
      }`,
    );
  }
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
/**
 * Prévient les livreurs ÉLIGIBLES qu'une mission vient d'entrer dans le pool.
 *
 * Pourquoi ici : `confirmMission` est le SEUL point qui fait passer une mission
 * en `waiting_for_driver` (le statut que le livreur voit dans sa liste). C'est
 * donc l'instant exact où une « tâche disponible » apparaît.
 *
 * Le radar et les notifications utilisent la même sélection serveur.
 */
export async function notifyDriversMissionAvailable(
  supabase: ServiceClient,
  mission: DeliveryOrder,
): Promise<void> {
  try {
    const city = (mission.pickup.city ?? "").trim();
    const country = (mission.dropoff.countryCode ?? "TG").trim();

    const driversRes = await supabase.rpc("delivery_candidates",{p_id:mission.id});
    if (driversRes.error) {
      console.warn(`[delivery] destinataires mission non lus : ${driversRes.error.message}`);
      return;
    }

    const rows = (driversRes.data ?? []) as Array<{ user_id: string;direct:boolean }>;
    const driverUserIds = [...new Set(rows.map((r) => String(r.user_id)))];
    if (driverUserIds.length === 0) {
      console.log(`[delivery] mission ${mission.id.slice(0, 8)} : aucun livreur disponible (${city || "toutes villes"})`);
      return;
    }

    const urgent=rows[0]?.direct&&(await supabase.from("delivery_direct").select("urgent").eq("delivery_id",mission.id).maybeSingle()).data?.urgent;
    /* L'événement `delivery.new_mission` est déjà au catalogue (public : livreurs). */
    await notifyEvent(supabase, {
      eventKey: urgent?"delivery.urgent":rows[0]?.direct?"delivery.direct_offer":"delivery.new_mission",
      recipients: driverUserIds.map((userId) => ({ userId, audience: "driver" as const })),
      params: {
        missionId: mission.id,
        city: city || null,
        countryCode: country,
        driverAmount: mission.pricing.driverAmount,
        deepLink: rows[0]?.direct?"/driver-dashboard?section=direct":"/driver-dashboard?section=missions",
      },
    });

    console.log(
      `[delivery] mission ${mission.id.slice(0, 8)} proposée à ${driverUserIds.length} livreur(s) (${city || "toutes villes"})`,
    );
  } catch (error) {
    console.warn(
      `[delivery] notification mission disponible ignorée : ${error instanceof Error ? error.message : "erreur"}`,
    );
  }
}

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

  const confirmed = await applyMissionTransition(supabase, {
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

  /* La mission devient VISIBLE : on prévient les livreurs disponibles. */
  await notifyDriversMissionAvailable(supabase, confirmed);

  return confirmed;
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
    platformFeePercent: await networkCommission(supabase),
    sellerExecutes: mission.mode === DELIVERY_MODES.SELLER_DRIVER,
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
