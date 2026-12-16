/**
 * IBXpress – Livraison : estimation de distance et de durée (§4, §7).
 *
 * SERVEUR UNIQUEMENT.
 *
 * RÈGLES APPLIQUÉES (§7) :
 *  - la distance est calculée via le fournisseur cartographique s'il est
 *    configuré ; sinon, uniquement une estimation géométrique clairement
 *    étiquetée `straight_line` (si la configuration l'autorise) ;
 *  - une fois l'expédition CONFIRMÉE (ou payée), la distance n'est plus
 *    recalculée : le montant payé par l'acheteur ne bouge plus tout seul ;
 *  - toute estimation est journalisée (`DISTANCE_ESTIMATED`) avec sa nature,
 *    afin que personne ne confonde une mesure et une approximation.
 */

import { HttpError } from "../http";
import { assertDbOk } from "../supabaseServer";
import { DELIVERY_CONFIG } from "./config";
import { DELIVERY_EVENT_TYPES, DELIVERY_STATUS, type DeliveryStatus } from "./constants";
import { describeEstimate, isValidPoint, straightLineEstimate } from "./maps/geo";
import { getMapsProvider } from "./maps";
import type { DistanceKind } from "./maps/types";
import type { ServiceClient } from "./missionService";
import type { DeliveryOrder } from "./types";

/** Statuts pendant lesquels une estimation peut être (re)calculée. */
const DISTANCE_EDITABLE_STATUSES: readonly DeliveryStatus[] = [
  DELIVERY_STATUS.CREATED,
  DELIVERY_STATUS.WAITING_FOR_DRIVER,
  DELIVERY_STATUS.DRIVER_ASSIGNED,
];

export interface MissionDistanceOutcome {
  distanceKm: number;
  durationMinutes: number;
  kind: DistanceKind;
  provider: string;
  label: string;
  /** false si la valeur n'a pas été réécrite (identique à la valeur stockée). */
  persisted: boolean;
}

export async function estimateMissionDistance(
  supabase: ServiceClient,
  params: { mission: DeliveryOrder; actorId: string | null; actorType: string },
): Promise<MissionDistanceOutcome> {
  const { mission, actorId, actorType } = params;

  if (mission.confirmedAt && !DISTANCE_EDITABLE_STATUSES.includes(mission.status)) {
    throw new HttpError(
      409,
      "L'expédition est confirmée : la distance n'est plus recalculée automatiquement.",
      { status: mission.status, confirmedAt: mission.confirmedAt },
    );
  }

  if (!DISTANCE_EDITABLE_STATUSES.includes(mission.status)) {
    throw new HttpError(409, "La distance ne peut plus être modifiée à ce stade de la mission.", {
      status: mission.status,
    });
  }

  const from = { lat: mission.pickup.lat ?? Number.NaN, lng: mission.pickup.lng ?? Number.NaN };
  const to = { lat: mission.dropoff.lat ?? Number.NaN, lng: mission.dropoff.lng ?? Number.NaN };

  if (!isValidPoint(from) || !isValidPoint(to)) {
    throw new HttpError(
      400,
      "Coordonnées de collecte ou de livraison manquantes : la distance ne peut pas être calculée.",
      { pickupMissing: !isValidPoint(from), dropoffMissing: !isValidPoint(to) },
    );
  }

  if((from.lat===to.lat&&from.lng===to.lng)||(from.lat===0&&from.lng===0)||(to.lat===0&&to.lng===0)){
    throw new HttpError(409,"Distance indisponible. Vérifiez les deux points du trajet.");
  }
  const provider = getMapsProvider();

  let outcome: MissionDistanceOutcome | null = null;

  if (provider.configured) {
    const route = await provider.estimateRoute(from, to);
    if (route) {
      outcome = { ...route, label: describeEstimate(route), persisted: true };
    }
  }

  if (!outcome) {
    if (!DELIVERY_CONFIG.maps.allowStraightLineEstimate) {
      throw new HttpError(
        503,
        "Aucun fournisseur cartographique n'est configuré : la distance réelle ne peut pas être calculée.",
      );
    }
    const estimate = straightLineEstimate(from, to);
    if (!estimate) {
      throw new HttpError(400, "Coordonnées invalides : estimation impossible.");
    }
    outcome = { ...estimate, label: describeEstimate(estimate), persisted: true };
  }

  if(!Number.isFinite(outcome.distanceKm)||outcome.distanceKm<0.05)throw new HttpError(409,"Distance indisponible.");
  const changed =
    mission.pricing.distanceKm !== outcome.distanceKm ||
    mission.pricing.durationMinutes !== outcome.durationMinutes;

  if (changed) {
    const { error } = await supabase
      .from("delivery_orders")
      .update({
        distance_km: outcome.distanceKm,
        duration_minutes: outcome.durationMinutes,
      })
      .eq("id", mission.id);
    assertDbOk(error, "delivery_orders");
  }

  const { error: eventError } = await supabase.from("delivery_events").insert({
    delivery_id: mission.id,
    order_id: mission.orderId,
    event_type: DELIVERY_EVENT_TYPES.DISTANCE_ESTIMATED,
    actor_type: actorType,
    actor_id: actorId,
    status_from: mission.status,
    status_to: mission.status,
    source: "api",
    metadata: {
      distanceKm: outcome.distanceKm,
      durationMinutes: outcome.durationMinutes,
      kind: outcome.kind,
      provider: outcome.provider,
      previousDistanceKm: mission.pricing.distanceKm,
    },
  });
  assertDbErr(eventError);

  return { ...outcome, persisted: changed };
}

function assertDbErr(error: { message: string } | null): void {
  if (error) {
    console.error("[delivery-api] distance event:", error.message);
    throw new HttpError(500, "L'estimation n'a pas pu être journalisée.");
  }
}
