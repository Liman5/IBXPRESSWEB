/**
 * IBXpress – Livraison : tracé d'itinéraire destiné à l'affichage cartographique
 * (§4, §9, §16, §34).
 *
 * SERVEUR UNIQUEMENT. La clé Google (Routes API) ne quitte jamais le backend :
 * le Web et le mobile reçoivent des POINTS déjà décodés, jamais une clé, jamais
 * une URL Google. Ils ne peuvent donc pas déclencher d'appel facturé.
 *
 * Aucune donnée n'est écrite en base : c'est une VUE (lecture seule). Le calcul
 * de distance officiel — celui qui facture l'acheteur — reste
 * `estimateMissionDistance` (distanceService.ts) et n'est pas modifié (§7).
 *
 * Robustesse (Phase 14) : sans clé, sans réseau ou en cas de quota atteint, la
 * réponse reste exploitable — positions connues + estimation étiquetée
 * `straight_line`, jamais une erreur qui bloquerait la livraison.
 */

import { DELIVERY_CONFIG } from "./config";
import { DELIVERY_STATUS } from "./constants";
import { loadMissionTracking } from "./locationService";
import { describeMapsStatus, getMapsProvider } from "./maps";
import {
  decodePolyline,
  haversineKm,
  isValidPoint,
  simplifyPoints,
  straightLineEstimate,
} from "./maps/geo";
import type { GeoPoint, MapsStatus, RouteWithGeometry } from "./maps/types";
import type { ServiceClient } from "./missionService";
import type { DeliveryOrder } from "./types";

/** Statuts pendant lesquels le coursier se rend encore chez le vendeur. */
const TO_PICKUP_STATUSES: readonly string[] = [
  DELIVERY_STATUS.CREATED,
  DELIVERY_STATUS.WAITING_FOR_DRIVER,
  DELIVERY_STATUS.DRIVER_ASSIGNED,
  DELIVERY_STATUS.DRIVER_ACCEPTED,
  DELIVERY_STATUS.DRIVER_EN_ROUTE_TO_PICKUP,
  DELIVERY_STATUS.DRIVER_ARRIVED_PICKUP,
  DELIVERY_STATUS.PICKUP_VERIFICATION,
  DELIVERY_STATUS.REASSIGNMENT_REQUIRED,
  DELIVERY_STATUS.RETURN_ASSIGNED,
  DELIVERY_STATUS.RETURN_PICKUP,
];

export type RouteEndpointRole = "pickup" | "dropoff" | "driver";

export interface RouteEndpoint {
  role: RouteEndpointRole;
  /** Texte affichable : adresse, ou libellé de suivi pour le coursier. */
  label: string;
  point: GeoPoint;
  /**
   * false = coordonnée volontairement arrondie (position du coursier vue par
   * l'acheteur / le vendeur, §5 et §34). L'interface doit l'indiquer.
   */
  exact: boolean;
}

export interface MissionRoutePathView {
  missionId: string;
  status: string;
  /** Segment courant : rejoindre la collecte, puis rejoindre le client. */
  leg: "to_pickup" | "to_dropoff";
  /** Itinéraire affichable, ou null si aucun point de départ n'est connu. */
  route: RouteWithGeometry | null;
  /** Distance à vol d'oiseau coursier → cible (repère, non contractuelle). */
  straightLineKm: number | null;
  endpoints: RouteEndpoint[];
  /** Suivi du coursier (état §16) — arrondi sauf pour l'administration. */
  tracking: {
    status: string;
    label: string;
    lastAt: string | null;
    secondsSinceLast: number | null;
    lost: boolean;
  };
  maps: MapsStatus;
  /** Explication lorsque `route` est null, ou avertissement de repli. */
  message: string | null;
}

function pointOrNull(lat: number | null, lng: number | null): GeoPoint | null {
  const candidate = { lat: lat ?? Number.NaN, lng: lng ?? Number.NaN };
  return isValidPoint(candidate) ? candidate : null;
}
