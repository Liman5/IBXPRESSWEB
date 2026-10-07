/**
 * IBXpress – Livraison : politique d'itinéraire affiché (§9, §13).
 *
 * Module PUR : il décide QUEL trajet montrer à qui et à quel moment du flux
 * métier. Le flux reste celui de la plateforme (§6/§9/§13) :
 *
 *   Client → commande → vendeur → colis prêt → coursier → collecte → trajet
 *   → livraison → confirmation.
 *
 * RÈGLE : le trajet montré suit l'étape réelle de la mission.
 *  - avant la collecte : livreur → vendeur ;
 *  - après la collecte : livreur → client ;
 *  - sans position de livreur (mission pas encore acceptée, ou suivi perdu) :
 *    vendeur → client, c'est-à-dire le trajet de référence de l'expédition.
 *
 * Aucune étape inventée : un statut inconnu retombe sur le trajet de référence.
 */

import { DELIVERY_STATUS, type DeliveryStatus } from "./constants";
import type { GeoPoint } from "./maps/types";

export const MISSION_ITINERARY_LEG = {
  /** Le livreur se rend chez le vendeur (ou y retourne lors d'un retour). */
  TO_PICKUP: "to_pickup",
  /** Le livreur se rend chez le client. */
  TO_DROPOFF: "to_dropoff",
  /** Trajet de référence de l'expédition : vendeur → client. */
  SELLER_TO_BUYER: "seller_to_buyer",
} as const;

export type MissionItineraryLeg =
  (typeof MISSION_ITINERARY_LEG)[keyof typeof MISSION_ITINERARY_LEG];

export const MISSION_ITINERARY_LEG_VALUES: readonly MissionItineraryLeg[] = [
  MISSION_ITINERARY_LEG.TO_PICKUP,
  MISSION_ITINERARY_LEG.TO_DROPOFF,
  MISSION_ITINERARY_LEG.SELLER_TO_BUYER,
];

export function isMissionItineraryLeg(value: unknown): value is MissionItineraryLeg {
  return (
    typeof value === "string" &&
    (MISSION_ITINERARY_LEG_VALUES as readonly string[]).includes(value)
  );
}

export const MISSION_ITINERARY_LEG_LABELS: Record<MissionItineraryLeg, string> = {
  to_pickup: "Trajet du livreur vers le vendeur",
  to_dropoff: "Trajet du livreur vers le client",
  seller_to_buyer: "Trajet vendeur → client",
};

/** Statuts où le colis n'est PAS encore dans les mains du livreur. */
const BEFORE_PICKUP: readonly DeliveryStatus[] = [
  DELIVERY_STATUS.CREATED,
  DELIVERY_STATUS.WAITING_FOR_DRIVER,
  DELIVERY_STATUS.DRIVER_ASSIGNED,
  DELIVERY_STATUS.DRIVER_ACCEPTED,
  DELIVERY_STATUS.DRIVER_EN_ROUTE_TO_PICKUP,
  DELIVERY_STATUS.DRIVER_ARRIVED_PICKUP,
  DELIVERY_STATUS.PICKUP_VERIFICATION,
  DELIVERY_STATUS.REASSIGNMENT_REQUIRED,
  /* Retour au vendeur : le livreur se déplace de nouveau vers le vendeur. */
  DELIVERY_STATUS.RETURN_REQUIRED,
  DELIVERY_STATUS.RETURN_ASSIGNED,
  DELIVERY_STATUS.RETURN_PICKUP,
  DELIVERY_STATUS.RETURN_IN_TRANSIT,
  DELIVERY_STATUS.RETURNED_TO_SELLER,
];

/** Statuts où le colis est chez le livreur (ou déjà livré). */
const AFTER_PICKUP: readonly DeliveryStatus[] = [
  DELIVERY_STATUS.PICKED_UP,
  DELIVERY_STATUS.IN_TRANSIT,
  DELIVERY_STATUS.DRIVER_ARRIVED_DELIVERY,
  DELIVERY_STATUS.DELIVERY_VERIFICATION,
  DELIVERY_STATUS.DELIVERED,
  DELIVERY_STATUS.DISPUTED,
  DELIVERY_STATUS.INCIDENT,
];

/**
 * Détermine le trajet à afficher. `hasDriverPoint` = une position de livreur est
 * réellement connue (mission acceptée ET suivi actif) : sans elle, on montre le
 * trajet de référence de l'expédition — jamais un trajet depuis un point inventé.
 */
export function resolveItineraryLeg(
  status: DeliveryStatus,
  hasDriverPoint: boolean,
): MissionItineraryLeg {
  if (!hasDriverPoint) return MISSION_ITINERARY_LEG.SELLER_TO_BUYER;
  if (BEFORE_PICKUP.includes(status)) return MISSION_ITINERARY_LEG.TO_PICKUP;
  if (AFTER_PICKUP.includes(status)) return MISSION_ITINERARY_LEG.TO_DROPOFF;
  return MISSION_ITINERARY_LEG.SELLER_TO_BUYER;
}

export interface ItineraryEndpoints {
  leg: MissionItineraryLeg;
  from: GeoPoint;
  to: GeoPoint;
}

/**
 * Sélectionne départ et arrivée du trajet affiché.
 * Renvoie `null` si les coordonnées indispensables manquent : l'appelant
 * affiche alors les adresses connues et l'état dégradé (aucun blocage du flux).
 */
export function selectItineraryEndpoints(args: {
  status: DeliveryStatus;
  pickup: GeoPoint | null;
  dropoff: GeoPoint | null;
  driver: GeoPoint | null;
  /** Force un trajet précis (bouton « voir le trajet vers le vendeur/client »). */
  requestedLeg?: MissionItineraryLeg | null;
}): ItineraryEndpoints | null {
  const { pickup, dropoff, driver } = args;
  const leg = args.requestedLeg ?? resolveItineraryLeg(args.status, driver !== null);

  if (leg === MISSION_ITINERARY_LEG.TO_PICKUP) {
    if (driver && pickup) return { leg, from: driver, to: pickup };
    return pickup && dropoff ? { leg: MISSION_ITINERARY_LEG.SELLER_TO_BUYER, from: pickup, to: dropoff } : null;
  }

  if (leg === MISSION_ITINERARY_LEG.TO_DROPOFF) {
    if (driver && dropoff) return { leg, from: driver, to: dropoff };
    return pickup && dropoff ? { leg: MISSION_ITINERARY_LEG.SELLER_TO_BUYER, from: pickup, to: dropoff } : null;
  }

  return pickup && dropoff ? { leg: MISSION_ITINERARY_LEG.SELLER_TO_BUYER, from: pickup, to: dropoff } : null;
}
