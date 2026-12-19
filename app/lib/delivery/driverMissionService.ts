/**
 * IBXpress – Livraison : missions côté livreur (SERVEUR UNIQUEMENT).
 *
 * - liste les missions ouvertes pour lesquelles le livreur est ÉLIGIBLE (§11) ;
 * - masque les données sensibles tant que la mission n'est pas acceptée (§12) ;
 * - accepte / refuse via les RPC SQL atomiques (§33).
 *
 * L'éligibilité est recalculée à chaque appel depuis la base : un livreur
 * suspendu ou au-delà de sa capacité ne voit aucune mission.
 */

import { HttpError } from "../http";
import { notifyMissionAccepted } from "../notifications/integrations";
import { assertDbOk } from "../supabaseServer";
import { DELIVERY_CONFIG } from "./config";
import { DELIVERY_STATUS, type DeliveryStatus } from "./constants";
import {
  checkDriverEligibility,
  computeProximityRank,
  type EligibilityReason,
} from "./eligibility";
import { getDriverLevelDefinition } from "./driverLevels";
import { mapDriverRow } from "./driverMappers";
import { isDriverLocationBlocked } from "./locationPolicy";
import { describeRetakeTooSoon } from "./missionCooldown";
import { assertDriverLocationAvailable } from "./locationService";
import { mapDeliveryEventRow, mapDeliveryOrderRow } from "./missionMappers";
import type { ServiceClient } from "./missionService";
import {
  assessMissionRisk,
  maskMissionForDriver,
  type MissionRiskAssessment,
} from "./missionVisibility";
import type { DbRow } from "./mappers";
import { asString } from "./mappers";
import {
  buildDriverMissionPreview,
  type DriverMissionPreview,
} from "./driverPreview";
import type { DeliveryEvent, DeliveryOrder, DriverParcelSummary, DriverProfile } from "./types";
import { buildDriverParcelSummary } from "./parcelSummary";

/** Statuts correspondant à une mission « en cours » pour le livreur. */
export const DRIVER_ACTIVE_STATUSES: readonly DeliveryStatus[] = [
  DELIVERY_STATUS.DRIVER_ASSIGNED,
  DELIVERY_STATUS.DRIVER_ACCEPTED,
  DELIVERY_STATUS.DRIVER_EN_ROUTE_TO_PICKUP,
  DELIVERY_STATUS.DRIVER_ARRIVED_PICKUP,
  DELIVERY_STATUS.PICKUP_VERIFICATION,
  DELIVERY_STATUS.PICKED_UP,
  DELIVERY_STATUS.IN_TRANSIT,
  DELIVERY_STATUS.DRIVER_ARRIVED_DELIVERY,
  DELIVERY_STATUS.DELIVERY_VERIFICATION,
];

/**
 * Statuts d'une mission TERMINÉE pour le livreur : elles ne sont plus « en
 * cours », mais elles restent dans son historique (travail et rémunération
 * conservés, décision produit).
 */
export const DRIVER_CLOSED_STATUSES: readonly DeliveryStatus[] = [
  DELIVERY_STATUS.DELIVERED,
  DELIVERY_STATUS.CANCELLED,
  DELIVERY_STATUS.RETURNED_TO_SELLER,
  DELIVERY_STATUS.FAILED,
];

export interface DriverMissionView {
  shopName?: string|null;
  offerExpiresAt?:string|null;
  urgent?:boolean;
  direct?: boolean;
  mission: DeliveryOrder;
  events: DeliveryEvent[];
  risk: MissionRiskAssessment;
  payoutAmount: number | null;
  proximityRank: number | null;
  /**
   * Ce que le livreur peut savoir du colis : catégorie générale, taille, poids,
   * nombre d'articles, fragile, valeur. Jamais le contenu commercial exact.
   */
  parcelSummary: DriverParcelSummary;
  /**
   * §6/§20.5 – date limite à partir de laquelle CE livreur peut reprendre cette
   * mission : il l'a refusée ou libérée il y a moins de 24 h (migration 49).
   *
   * `null` = reprise libre. La mission reste **visible** dans son espace : c'est
   * l'acceptation qui est refusée, et la décision est prise en base (ici on ne
   * fait qu'afficher la date qu'elle renvoie).
   */
  retakeBlockedUntil: string | null;
}

export interface DriverMissionsResult {
  driver: DriverProfile;
  activeForMissions: boolean;
  /** §16 : localisation indisponible → aucune nouvelle mission proposée. */
  locationBlocked: boolean;
  locationBlockReason: string | null;
  active: DriverMissionView[];
  available: DriverMissionView[];
  /**
   * HISTORIQUE : missions TERMINÉES de ce livreur (livrées, annulées, échouées).
   * Une mission terminée ne disparaît pas : le livreur garde la trace de son
   * travail et de sa rémunération.
   */
  history: DriverMissionView[];
  /** Nombre de missions ouvertes écartées par le contrôle d'éligibilité. */
  rejectedCount: number;
  /**
   * Motifs distincts ayant écarté des missions ouvertes (§11). Permet à
   * l'espace livreur d'expliquer une liste vide au lieu d'un « aucune mission »
   * muet (diagnostic support : vérification, zone, poids, valeur…).
   */
  rejectedReasons: EligibilityReason[];
  /** Niveau de vérification minimal exigé par le niveau courant (§9). */
  requiredVerificationLevel: number | null;
}

export async function loadDriverProfile(
  supabase: ServiceClient,
  driverId: string,
): Promise<DriverProfile | null> {
  const { data, error } = await supabase
    .from("delivery_drivers")
    .select("*")
    .eq("id", driverId)
    .maybeSingle();

  assertDbOk(error, "delivery_drivers");
  return data ? mapDriverRow(data) : null;
}

async function loadMissionEventsMap(
  supabase: ServiceClient,
  missionIds: string[],
): Promise<Map<string, DeliveryEvent[]>> {
  const map = new Map<string, DeliveryEvent[]>();
  if (missionIds.length === 0) return map;

  for (const id of missionIds) map.set(id, []);

  const { data, error } = await supabase
    .from("delivery_events")
    .select("*")
    .in("delivery_id", missionIds)
    .order("created_at", { ascending: true });
  assertDbOk(error, "delivery_events");

  for (const row of (data ?? []) as DbRow[]) {
    const event = mapDeliveryEventRow(row);
    map.get(event.deliveryId)?.push(event);
  }
  return map;
}

/** Codes de zone pour un ensemble de missions (une seule requête). */
async function loadZoneCodes(
  supabase: ServiceClient,
  zoneIds: string[],
): Promise<Map<string, string | null>> {
  const map = new Map<string, string | null>();
  const unique = [...new Set(zoneIds.filter((id) => id.length > 0))];
  if (unique.length === 0) return map;

  const { data, error } = await supabase
    .from("delivery_zones")
    .select("id, zone_code")
    .in("id", unique);
  assertDbOk(error, "delivery_zones");

  for (const row of (data ?? []) as DbRow[]) {
    map.set(
      String(row.id),
      row.zone_code === null || row.zone_code === undefined ? null : String(row.zone_code),
    );
  }
  return map;
}

/* ─────────────────────── Missions du livreur (§11, §12) ─────────────────── */

/**
 * §6/§20.5 – missions que CE livreur ne peut pas encore reprendre : il les a
 * refusées ou libérées il y a moins de 24 h (migration 49).
 *
 * La décision est prise en base ; ce module relit seulement la date limite
 * qu'elle renvoie. Si la lecture échoue (migration non appliquée), aucune date
 * n'est affichée, mais l'acceptation reste protégée par `delivery_accept_mission`
 * — l'interface n'est jamais la source de vérité.
 */
async function loadRetakeBlocks(
  supabase: ServiceClient,
  driverId: string,
  missionIds: string[],
): Promise<Map<string, string>> {
  const map = new Map<string, string>();
  if (missionIds.length === 0) return map;

  const { data, error } = await supabase.rpc("delivery_driver_retake_blocks", {
    p_driver_id: driverId,
    p_delivery_ids: missionIds,
  });

  if (error) {
    console.error("[delivery-api] retake blocks:", error.message);
    return map;
  }

  for (const row of (data ?? []) as DbRow[]) {
    const deliveryId = row.delivery_id === undefined ? "" : String(row.delivery_id);
    const until = row.blocked_until;
    if (deliveryId.length > 0 && until !== null && until !== undefined) {
      map.set(deliveryId, String(until));
    }
  }

  return map;
}

/* ───────────────── APERÇU d'une mission NON acceptée (§12) ───────────────── */

/**
 * Aperçu d'une mission encore dans le pool : trajet + DISTANCES (calculées sur
 * les positions exactes) mais **coordonnées arrondies** et aucun contact.
 *
 * Refusé si la mission est déjà prise, si le livreur n'y est pas éligible, ou si
 * sa localisation est bloquée : l'aperçu suit exactement les mêmes règles que la
 * liste des missions.
 */
export async function loadDriverMissionPreview(
  supabase: ServiceClient,
  params: {
    driverId: string;
    missionId: string;
    driverPosition: { lat: number; lng: number } | null;
  },
): Promise<DriverMissionPreview> {
  const driver = await loadDriverProfile(supabase, params.driverId);
  if (!driver) throw new HttpError(404, "Aucune fiche livreur pour ce compte.");

  if (isDriverLocationBlocked(driver)) {
    throw new HttpError(
      409,
      "Localisation indisponible : activez votre localisation pour consulter les missions.",
    );
  }

  const { data, error } = await supabase
    .from("delivery_orders")
    .select("*")
    .eq("id", params.missionId)
    .maybeSingle();

  assertDbOk(error, "delivery_orders");
  if (!data) throw new HttpError(404, "Livraison introuvable.");

  const mission = mapDeliveryOrderRow(data as DbRow);

  if (mission.status !== DELIVERY_STATUS.WAITING_FOR_DRIVER || mission.driverId !== null) {
    throw new HttpError(
      409,
      "Cette mission n'est plus disponible : elle a déjà été acceptée ou retirée.",
    );
  }

  const candidate=await supabase.rpc("delivery_candidates",{p_driver:params.driverId,p_id:mission.id});
  if(!candidate.data?.length) throw new HttpError(403,"Cette proposition est indisponible.");
  const level = getDriverLevelDefinition(driver.level);
  const zoneCodes = await loadZoneCodes(supabase, [mission.zoneId ?? ""]);
  const zoneCode = mission.zoneId ? (zoneCodes.get(mission.zoneId) ?? null) : null;

  const eligibility = checkDriverEligibility(
    {
      id: driver.id,
      userId: driver.userId,
      status: driver.status,
      level: driver.level,
      verificationLevel: driver.verificationLevel,
      isAvailable: driver.isAvailable,
      activeDeliveries: driver.activeDeliveries,
      countryCode: driver.countryCode,
      zones: null,
    },
    level,
    {
      id: mission.id,
      countryCode: mission.countryCode,
      zoneCode,
      coverageLevel: mission.coverageLevel,
      parcelValue: mission.parcel.value,
      weightKg: mission.parcel.weightKg,
      requiresFragileHandling: mission.parcel.isFragile,
    },
  );

  if (!eligibility.eligible) {
    throw new HttpError(403, "Cette mission ne figure pas dans vos missions disponibles.", {
      reasons: eligibility.reasons,
    });
  }

  const preview = buildDriverMissionPreview({
    pickup: {
      address: mission.pickup.address,
      city: mission.pickup.city,
      countryCode: mission.pickup.countryCode ?? "",
      lat: mission.pickup.lat,
      lng: mission.pickup.lng,
    },
    dropoff: {
      address: mission.dropoff.address,
      city: mission.dropoff.city,
      countryCode: mission.dropoff.countryCode ?? "",
      lat: mission.dropoff.lat,
      lng: mission.dropoff.lng,
    },
    driver: params.driverPosition,
    precisionDegrees: DELIVERY_CONFIG.location.sharedPrecisionDegrees,
  });

  if (!preview) {
    throw new HttpError(
      409,
      "Les coordonnées de cette mission ne sont pas encore disponibles : réessayez plus tard.",
    );
  }

  return preview;
}

export async function listDriverMissions(
  supabase: ServiceClient,
  driverId: string,
  single?:string, historyOffset=0,
): Promise<DriverMissionsResult> {
  const driver = await loadDriverProfile(supabase, driverId);
  if (!driver) throw new HttpError(404, "Aucune fiche livreur pour ce compte.");

  // §16 : tant que la localisation est indisponible, aucune mission n'est
  // proposée — la règle est appliquée côté serveur, pas dans l'interface.
  const locationBlocked = isDriverLocationBlocked(driver);

  const level = getDriverLevelDefinition(driver.level);

  const driverSnapshot = {
    id: driver.id,
    userId: driver.userId,
    status: driver.status,
    level: driver.level,
    verificationLevel: driver.verificationLevel,
    isAvailable: driver.isAvailable,
    activeDeliveries: driver.activeDeliveries,
    countryCode: driver.countryCode,
    zones: null,
  };

  const activeRes = await supabase
    .from("delivery_orders")
    .select("*")
    .eq("driver_id", driverId)
    .in("status", [...DRIVER_ACTIVE_STATUSES, DELIVERY_STATUS.RETURN_ASSIGNED, DELIVERY_STATUS.RETURN_PICKUP, DELIVERY_STATUS.RETURN_IN_TRANSIT])
    .match(single?{id:single}:{})
    .order("created_at", { ascending: false });
  assertDbOk(activeRes.error, "delivery_orders");

  const activeMissions = ((activeRes.data ?? []) as DbRow[]).map((row) => mapDeliveryOrderRow(row));

  const pool=await supabase.rpc("delivery_candidates",{p_driver:driverId,p_id:single??null});
  assertDbOk(pool.error,"delivery_candidates");
  type Candidate={mission_id:string;direct:boolean;shop_name:string|null;expires_at:string|null};
  const candidates=new Map<string,Candidate>((pool.data??[]).map((r:Candidate)=>[r.mission_id,r]));
  const directIds=[...candidates.values()].filter(c=>c.direct).map(c=>c.mission_id);
 const urgent=directIds.length?await supabase.from("delivery_direct").select("delivery_id").in("delivery_id",directIds).eq("driver_id",driverId).eq("urgent",true):null;
 const urgentIds=new Set(urgent?.data?.map(row=>row.delivery_id));
 const openRes = !candidates.size?{data:[],error:null}:await supabase
    .from("delivery_orders")
    .select("*")
    .eq("status", DELIVERY_STATUS.WAITING_FOR_DRIVER)
    .in("id", [...candidates.keys()].slice(0,100))
    .order("created_at", { ascending: true })
    .limit(100);
  assertDbOk(openRes.error, "delivery_orders");

  const openMissions = ((openRes.data ?? []) as DbRow[]).map((row) => mapDeliveryOrderRow(row));

  /*
   * HISTORIQUE : les missions terminées restent accessibles (30 dernières).
   * Sans cela, une mission livrée disparaissait de l'espace du livreur.
   */
  const historyRes = await supabase
    .from("delivery_orders")
    .select("*")
    .eq("driver_id", driverId)
    .in("status", DRIVER_CLOSED_STATUSES as unknown as string[])
    .order("created_at", { ascending: false })
    .match(single?{id:single}:{})
    .range(historyOffset,historyOffset+29);

  const historyMissions = historyRes.error
    ? []
    : ((historyRes.data ?? []) as DbRow[]).map((row) => mapDeliveryOrderRow(row));

  const zoneCodes = await loadZoneCodes(
    supabase,
    openMissions.map((mission) => mission.zoneId ?? ""),
  );

  const eventsMap = await loadMissionEventsMap(supabase, [
    ...activeMissions.map((mission) => mission.id),
    ...openMissions.map((mission) => mission.id),
  ]);

  /*
   * FICHE COLIS (informations visibles par le livreur) : la nature et les
   * caractéristiques logistiques viennent de la mission NON masquée ; la
   * description libre du vendeur n'est utilisée QUE pour déduire la catégorie et
   * n'est jamais transmise. Le nombre d'articles vient de `order_items`
   * (données déjà en base : aucune nouvelle table, aucune migration).
   */
  const itemCounts = await loadOrderItemCounts(supabase, [
    ...activeMissions,
    ...openMissions,
    ...historyMissions,
  ]);

  // §6/§20.5 – missions encore bloquées pour CE livreur (refus ou libération
  // de moins de 24 h). Elles restent visibles ci-dessous.
  const retakeBlocks = await loadRetakeBlocks(
    supabase,
    driverId,
    openMissions.map((mission) => mission.id),
  );

  let rejectedCount = 0;
  const rejectedReasons: EligibilityReason[] = [];
  const available: DriverMissionView[] = [];

  for (const mission of locationBlocked ? [] : openMissions) {
    const zoneCode = mission.zoneId ? (zoneCodes.get(mission.zoneId) ?? null) : null;

    const eligibility = checkDriverEligibility(driverSnapshot, level, {
      id: mission.id,
      countryCode: mission.countryCode,
      zoneCode,
      coverageLevel: mission.coverageLevel,
      parcelValue: mission.parcel.value,
      weightKg: mission.parcel.weightKg,
      requiresFragileHandling: mission.parcel.isFragile,
    });

    if (!eligibility.eligible) {
      rejectedCount += 1;
      for (const reason of eligibility.reasons) {
        if (!rejectedReasons.includes(reason)) rejectedReasons.push(reason);
      }
      continue;
    }

    available.push({
      urgent:urgentIds.has(mission.id),
      direct:!!candidates.get(mission.id)?.direct,
      shopName:candidates.get(mission.id)?.shop_name,
      offerExpiresAt:candidates.get(mission.id)?.expires_at,
      // §12 : les coordonnées et contacts restent masqués avant l'acceptation.
      mission: maskMissionForDriver(mission, { accepted: false }),
      events: [],
      risk: assessMissionRisk(mission, level),
      payoutAmount: mission.pricing.driverAmount,
      parcelSummary: buildMissionParcelSummary(mission, itemCounts),
      proximityRank: computeProximityRank({
        driverCity: driver.city,
        driverZone: null,
        pickupCity: mission.pickup.city,
        missionZone: zoneCode,
      }),
      // §6/§20.5 : mission visible, mais reprise possible seulement après le
      // délai de 24 h si ce livreur l'a refusée ou libérée.
      retakeBlockedUntil: retakeBlocks.get(mission.id) ?? null,
    });
  }

  // File d'attente : les plus proches d'abord, puis les plus anciennes (FIFO).
  available.sort((a, b) => {
    const proximityA = a.proximityRank ?? Number.POSITIVE_INFINITY;
    const proximityB = b.proximityRank ?? Number.POSITIVE_INFINITY;
    if (proximityA !== proximityB) return proximityA - proximityB;
    return a.mission.createdAt.localeCompare(b.mission.createdAt);
  });

  return {
    driver,
    activeForMissions: driver.status === "approved",
    locationBlocked,
    locationBlockReason: driver.locationBlockReason,
    active: activeMissions.map((mission) => ({
      mission: maskMissionForDriver(mission, { accepted: true }),
      events: eventsMap.get(mission.id) ?? [],
      risk: assessMissionRisk(mission, level),
      payoutAmount: mission.pricing.driverAmount,
      parcelSummary: buildMissionParcelSummary(mission, itemCounts),
      proximityRank: null,
      // Une mission en cours a été acceptée : aucun délai de reprise en vigueur.
      retakeBlockedUntil: null,
    })),
    available,
    /*
     * HISTORIQUE : missions terminées, dans l'ordre du plus récent au plus ancien.
     * Masquage « accepté » (le livreur a bien exécuté ces courses) ; les fins de
     * course ne portent plus d'événements détaillés pour garder la réponse légère.
     */
    history: historyMissions.map((mission) => ({
      mission: maskMissionForDriver(mission, { accepted: true }),
      events: [],
      risk: assessMissionRisk(mission, level),
      payoutAmount: mission.pricing.driverAmount,
      parcelSummary: buildMissionParcelSummary(mission, itemCounts),
      proximityRank: null,
      retakeBlockedUntil: null,
    })),
    rejectedCount,
    rejectedReasons,
    requiredVerificationLevel: level?.requiredVerificationLevel ?? null,
  };
}

/* ─────────────────────── Actions atomiques (§33) ─────────────────────────── */

function translateRpcError(message: string, fallback: string): HttpError {
  if (message.includes("CONFLIT_LIVRAISON")) {
    const parts = message.split("CONFLIT_LIVRAISON:");
    const detail = parts.length > 1 ? parts[1].trim() : "";

    if (detail.length > 0) {
      // §6/§20.5 : le délai de reprise (migration 49) arrive sous forme machine
      // (`RETAKE_TOO_SOON|<epoch>`) — on le reformule en phrase lisible. Tout
      // autre conflit métier conserve le message de la base.
      return new HttpError(409, describeRetakeTooSoon(detail) ?? detail);
    }

    return new HttpError(409, fallback);
  }
  console.error("[delivery-api] rpc:", message);
  return new HttpError(500, fallback);
}

function firstRow(data: unknown): DbRow | null {
  const rows = Array.isArray(data) ? data : data ? [data] : [];
  const row = rows[0] as DbRow | undefined;
  return row ?? null;
}

/**
 * Nombre d'articles du VENDEUR concerné, par commande.
 *
 * Source : `order_items` — donnée déjà présente, donc aucune nouvelle table ni
 * migration. Un échec de lecture n'est jamais bloquant : la fiche colis reste
 * affichée sans le compteur (jamais un chiffre inventé).
 */
async function loadOrderItemCounts(
  supabase: ServiceClient,
  missions: DeliveryOrder[],
): Promise<Map<string, { items: number; products: number }>> {
  const counts = new Map<string, { items: number; products: number }>();
  const targets = missions.filter((mission) => mission.orderId && mission.sellerId);
  if (targets.length === 0) return counts;

  const orderIds = [...new Set(targets.map((mission) => mission.orderId))];
  const { data, error } = await supabase
    .from("order_items")
    .select("order_id, seller_id, product_id, quantity")
    .in("order_id", orderIds);

  if (error) {
    console.warn("[delivery-api] comptage des articles indisponible :", error.message);
    return counts;
  }

  const wanted = new Set(targets.map((mission) => `${mission.orderId}:${mission.sellerId}`));
  const productsByKey = new Map<string, Set<string>>();

  for (const row of (data ?? []) as DbRow[]) {
    const key = `${asString(row.order_id)}:${asString(row.seller_id)}`;
    if (!wanted.has(key)) continue;

    const quantity = Number(row.quantity ?? 0) || 0;
    const current = counts.get(key) ?? { items: 0, products: 0 };
    current.items += quantity;
    counts.set(key, current);

    const products = productsByKey.get(key) ?? new Set<string>();
    const productId = asString(row.product_id);
    if (productId.length > 0) products.add(productId);
    productsByKey.set(key, products);
  }

  for (const [key, products] of productsByKey) {
    const current = counts.get(key);
    if (current) current.products = products.size;
  }

  return counts;
}

/**
 * Fiche colis d'une mission, construite depuis la mission NON masquée.
 * C'est le seul endroit où la description du vendeur est lue : elle n'en sort
 * que sous forme de catégorie générale.
 */
function buildMissionParcelSummary(
  mission: DeliveryOrder,
  counts: Map<string, { items: number; products: number }>,
): DriverParcelSummary {
  const count = counts.get(`${mission.orderId}:${mission.sellerId}`) ?? null;
  return buildDriverParcelSummary({
    description: mission.parcel.description,
    weightKg: mission.parcel.weightKg,
    isFragile: mission.parcel.isFragile,
    value: mission.parcel.value,
    itemCount: count?.items ?? null,
    productCount: count?.products ?? null,
  });
}

export async function acceptDriverMission(
  supabase: ServiceClient,
  params: { missionId: string; driverId: string },
): Promise<DeliveryOrder> {
  // §16 : contrôle serveur AVANT la RPC — un livreur sans localisation ne peut
  // pas accepter de nouvelle mission.
  await assertDriverLocationAvailable(supabase, params.driverId);

  const { data, error } = await supabase.rpc("delivery_accept_mission", {
    p_delivery_id: params.missionId,
    p_driver_id: params.driverId,
  });

  if (error) {
    throw translateRpcError(
      error.message,
      "La mission n'a pas pu être acceptée. Actualisez la liste et réessayez.",
    );
  }

  const row = firstRow(data);
  if (!row) throw new HttpError(500, "L'acceptation de la mission n'a pas abouti.");

  /*
   * E10 — le VENDEUR est prévenu qu'un livreur a accepté la mission : sans cela
   * il n'avait aucun signal entre « expédition créée » et « livrée ». Best-effort :
   * un échec de notification ne remet pas en cause l'acceptation.
   */
  await notifyMissionAccepted(supabase, { missionId: params.missionId });

  return mapDeliveryOrderRow(row);
}

export async function declineDriverMission(
  supabase: ServiceClient,
  params: { missionId: string; driverId: string; reason: string | null },
): Promise<DeliveryOrder> {
  const candidate=await supabase.rpc("delivery_candidates",{p_driver:params.driverId,p_id:params.missionId});
  if(!candidate.data?.length)throw new HttpError(409,"Cette proposition est indisponible.");
  const { data, error } = await supabase.rpc("delivery_decline_mission", {
    p_delivery_id: params.missionId,
    p_driver_id: params.driverId,
    p_reason: params.reason,
  });

  if (error) {
    throw translateRpcError(error.message, "Le refus de la mission n'a pas pu être enregistré.");
  }

  const row = firstRow(data);
  if (!row) throw new HttpError(500, "Le refus de la mission n'a pas abouti.");
  return maskMissionForDriver(mapDeliveryOrderRow(row),{accepted:false});
}

/**
 * §6 / §20.5 – le livreur affecté ne peut plus assurer la collecte.
 *
 * Deux étapes atomiques en base, jamais un simple effacement de `driver_id` :
 * 1. `delivery_release_assignment` → statut `reassignment_required`, le livreur
 * est détaché, la ligne acceptée de `delivery_offers` est conservée avec la
 * date et le motif de libération, événement `REASSIGNMENT_REQUIRED` ;
 * 2. `delivery_requeue_mission` → la mission repart immédiatement dans le pool
 * (`waiting_for_driver`) et redevient visible des autres livreurs,
 * événement `MISSION_REQUEUED`.
 *
 * Refus après collecte : le colis est déjà chez le livreur, cela relève du
 * circuit de retour (§16), pas d'une réattribution.
 */
/**
 * Message destiné à l'utilisateur quand la re-diffusion échoue.
 *
 * L'erreur SQL exacte est conservée dans le texte : sans elle, la mission
 * restait invisible des **tous** les livreurs sans la moindre trace visible
 * (l'ancien code se contentait d'un `console.error`).
 */
function describeRequeueFailure(sqlMessage: string): string {
  if (/42804|delivery_status_enum/i.test(sqlMessage)) {
    // Référence technique pour l'exploitant, jamais pour le livreur.
    console.warn(
      "[delivery] remise en pool impossible (SQL 42804) : exécuter " +
        "prisma/sql/48_fix_requeue_status_enum.sql puis " +
        "npx tsx scripts/_requeue-stuck-missions.mts --apply",
    );
    return (
      "La mission n'a pas pu être remise à disposition des livreurs. " +
      "Réessayez dans quelques minutes ; si le problème persiste, signalez-le au support IBXpress."
    );
  }
  return `La mission n'a pas pu être remise à disposition des livreurs (${sqlMessage}).`;
}

export interface ReleaseMissionResult {
  released: DeliveryOrder;
  requeued: DeliveryOrder | null;
  /**
   * Renseigné quand la re-diffusion immédiate a échoué. La mission reste alors
   * en `reassignment_required`, c'est-à-dire **hors du pool** : plus aucun
   * livreur ne peut la voir ni la reprendre. L'appelant doit relayer ce
   * message à l'utilisateur (auparavant : échec totalement silencieux).
   */
  requeueWarning: string | null;
}

export async function releaseDriverMission(
  supabase: ServiceClient,
  params: { missionId: string; driverId: string; actorId?: string | null; reason: string | null },
): Promise<ReleaseMissionResult> {
  const { data, error } = await supabase.rpc("delivery_release_assignment", {
    p_delivery_id: params.missionId,
    p_driver_id: params.driverId,
    p_actor_id: params.actorId ?? null,
    p_reason: params.reason,
  });

  if (error) {
    throw translateRpcError(
      error.message,
      "La mission n'a pas pu être libérée. Actualisez la liste et réessayez.",
    );
  }

  const releasedRow = firstRow(data);
  if (!releasedRow) throw new HttpError(500, "La libération de la mission n'a pas abouti.");
  const released = mapDeliveryOrderRow(releasedRow);

  // Re-diffusion immédiate : sans elle, la mission resterait bloquée en
  // `reassignment_required` et aucun livreur ne pourrait la reprendre.
  const { data: requeueData, error: requeueError } = await supabase.rpc(
    "delivery_requeue_mission",
    {
      p_delivery_id: params.missionId,
      p_actor_id: params.actorId ?? null,
      p_actor_type: "driver",
    },
  );

  if (requeueError) {
    // La libération a réussi : on signale le blocage sans la perdre.
    console.error("[delivery-api] requeue:", requeueError.message);
    return {
      released,
      requeued: null,
      requeueWarning: describeRequeueFailure(requeueError.message),
    };
  }

  const requeuedRow = firstRow(requeueData);
  return {
    released,
    requeued: requeuedRow ? mapDeliveryOrderRow(requeuedRow) : null,
    requeueWarning: null,
  };
}
