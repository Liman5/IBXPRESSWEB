/**
 * IBXpress – Livraison : plan d'itinéraire d'une mission (module PUR) (§6, §9).
 *
 * Ce module décide QUELLES informations cartographiques existent réellement pour
 * une expédition — à partir des données déjà stockées par le backend — et
 * lesquelles manquent. Il ne fait AUCUN appel réseau : le calcul du tracé est
 * fait par le fournisseur (Routes API) dans `missionRouteService.ts`.
 *
 * Règle §34 : les coordonnées affichées proviennent du suivi partagé (arrondi
 * pour l'acheteur / le vendeur, exact seulement pour l'administration).
 */

import { isValidPoint, straightLineEstimate } from "./geo";
import { describeEstimate } from "./geo";
import type { GeoPoint } from "./types";

/** Rôles des points d'une expédition (identiques côté web et mobile). */
export type RouteRole = "pickup" | "dropoff" | "driver";

export interface RouteMarker {
  role: RouteRole;
  label: string;
  address: string | null;
  city: string | null;
  lat: number;
  lng: number;
  recordedAt: string | null;
  /** true = coordonnée arrondie volontairement (§34). */
  approximate: boolean;
}

export interface RouteLegPlan {
  from: RouteRole;
  to: RouteRole;
  fromLabel: string;
  toLabel: string;
  fromPoint: GeoPoint;
  toPoint: GeoPoint;
}

export interface MissionRouteInput {
  pickup: { address?: string | null; city?: string | null; lat?: number | null; lng?: number | null };
  dropoff: { address?: string | null; city?: string | null; lat?: number | null; lng?: number | null };
  /** Position de suivi du livreur (déjà arrondie selon le lecteur). */
  driver: { lat: number; lng: number; recordedAt: string | null; approximate: boolean } | null;
  /** Étape en cours, pour désigner le trajet prioritaire. */
  objective: "to_pickup" | "to_dropoff";
}

export interface MissionRoutePlan {
  markers: RouteMarker[];
  legs: RouteLegPlan[];
  /** Rôle du trajet à mettre en avant selon l'étape de la mission. */
  primaryLeg: "to_pickup" | "to_dropoff" | null;
  /** Motifs techniques destinés à l'interface (« coordonnées manquantes »…). */
  warnings: string[];
}

function toPoint(source: { lat?: number | null; lng?: number | null }): GeoPoint | null {
  const point = { lat: Number(source.lat), lng: Number(source.lng) };
  return isValidPoint(point) ? point : null;
}

function labelFor(role: RouteRole, city?: string | null): string {
  if (role === "pickup") return "Point de collecte (vendeur)";
  if (role === "dropoff") return "Adresse de livraison (client)";
  return "Position du livreur";
}

/**
 * Construit les marqueurs et les trajets réellement calculables.
 *
 * Aucune donnée n'est inventée : un point sans coordonnées valides est absent et
 * signalé dans `warnings`.
 */
export function buildMissionRoutePlan(input: MissionRouteInput): MissionRoutePlan {
  const markers: RouteMarker[] = [];
  const warnings: string[] = [];

  const pickup = toPoint(input.pickup);
  const dropoff = toPoint(input.dropoff);
  const driver =
    input.driver && isValidPoint({ lat: input.driver.lat, lng: input.driver.lng })
      ? { lat: input.driver.lat, lng: input.driver.lng }
      : null;

  if (pickup) {
    markers.push({
      role: "pickup",
      label: labelFor("pickup"),
      address: input.pickup.address ?? null,
      city: input.pickup.city ?? null,
      lat: pickup.lat,
      lng: pickup.lng,
      recordedAt: null,
      approximate: false,
    });
  } else {
    warnings.push("pickup_coordinates_missing");
  }

  if (dropoff) {
    markers.push({
      role: "dropoff",
      label: labelFor("dropoff"),
      address: input.dropoff.address ?? null,
      city: input.dropoff.city ?? null,
      lat: dropoff.lat,
      lng: dropoff.lng,
      recordedAt: null,
      approximate: false,
    });
  } else {
    warnings.push("dropoff_coordinates_missing");
  }

  if (driver && input.driver) {
    markers.push({
      role: "driver",
      label: labelFor("driver"),
      address: null,
      city: null,
      lat: driver.lat,
      lng: driver.lng,
      recordedAt: input.driver.recordedAt,
      approximate: input.driver.approximate,
    });
  } else if (input.driver === null) {
    warnings.push("driver_position_unavailable");
  }

  const legs: RouteLegPlan[] = [];

  if (driver && pickup) {
    legs.push({
      from: "driver",
      to: "pickup",
      fromLabel: labelFor("driver"),
      toLabel: labelFor("pickup"),
      fromPoint: driver,
      toPoint: pickup,
    });
  }

  if (pickup && dropoff) {
    legs.push({
      from: "pickup",
      to: "dropoff",
      fromLabel: labelFor("pickup"),
      toLabel: labelFor("dropoff"),
      fromPoint: pickup,
      toPoint: dropoff,
    });
  }

  const hasRequestedLeg =
    input.objective === "to_pickup"
      ? legs.some((leg) => leg.from === "driver" && leg.to === "pickup")
      : legs.some((leg) => leg.from === "pickup" && leg.to === "dropoff");

  return {
    markers,
    legs,
    primaryLeg: hasRequestedLeg ? input.objective : legs.length > 0 ? (legs[0].from === "driver" ? "to_pickup" : "to_dropoff") : null,
    warnings,
  };
}

/** Estimation de repli (droit entre les deux points) clairement étiquetée. */
export function fallbackLegGeometry(leg: RouteLegPlan): {
  points: GeoPoint[];
  distanceKm: number;
  durationMinutes: number;
  kind: "straight_line";
  provider: string;
  label: string;
} | null {
  const estimate = straightLineEstimate(leg.fromPoint, leg.toPoint);
  if (!estimate) return null;

  return {
    points: [leg.fromPoint, leg.toPoint],
    distanceKm: estimate.distanceKm,
    durationMinutes: estimate.durationMinutes,
    kind: "straight_line",
    provider: estimate.provider,
    label: describeEstimate(estimate),
  };
}
