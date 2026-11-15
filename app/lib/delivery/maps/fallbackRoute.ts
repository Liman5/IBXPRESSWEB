/**
 * IBXpress – Livraison : tracé de repli (module PUR, testable).
 *
 * QUAND : le fournisseur cartographique refuse l'itinéraire (clé non autorisée,
 * Routes API non activée, quota, réseau). Sans repli, la carte n'affiche AUCUN
 * trait : le livreur voit deux points et doit deviner le chemin.
 *
 * CE QUE CE MODULE PRODUIT : un trait droit entre le départ et l'arrivée, avec
 * la distance à vol d'oiseau. Il est **toujours** étiqueté comme une estimation
 * (`approximate: true`) et dessiné en pointillés par les deux plateformes : il ne
 * doit jamais être confondu avec un itinéraire routier réel.
 */

import { haversineKm, roundKm } from "./geo";
import type { GeoPoint } from "./types";

export type FallbackLeg = "pickup" | "dropoff";

export interface StraightLineRoute {
  leg: FallbackLeg;
  /** Deux points suffisent pour un segment droit (départ → arrivée). */
  points: GeoPoint[];
  distanceKm: number;
  /** Une distance à vol d'oiseau ne donne AUCUNE durée fiable de trajet. */
  durationMinutes: null;
  provider: "estimate";
  approximate: true;
}

function isValid(point: GeoPoint | null | undefined): point is GeoPoint {
  return (
    !!point &&
    typeof point.lat === "number" &&
    typeof point.lng === "number" &&
    Number.isFinite(point.lat) &&
    Number.isFinite(point.lng) &&
    !(point.lat === 0 && point.lng === 0)
  );
}

/** Segments intermédiaires : un trait droit reste droit (aucune courbure inventée). */
const INTERMEDIATE_POINTS = 8;

/**
 * Construit le tracé de repli. Retourne `null` si les coordonnées sont
 * inutilisables ou si les deux points sont identiques — on n'affiche alors
 * simplement aucun tracé plutôt qu'une ligne fausse.
 */
export function buildStraightLineRoute(
  from: GeoPoint | null | undefined,
  to: GeoPoint | null | undefined,
  leg: FallbackLeg,
): StraightLineRoute | null {
  if (!isValid(from) || !isValid(to)) return null;
  if (from.lat === to.lat && from.lng === to.lng) return null;

  const points: GeoPoint[] = [from];
  for (let index = 1; index < INTERMEDIATE_POINTS; index += 1) {
    const ratio = index / INTERMEDIATE_POINTS;
    points.push({
      lat: from.lat + (to.lat - from.lat) * ratio,
      lng: from.lng + (to.lng - from.lng) * ratio,
    });
  }
  points.push(to);

  return {
    leg,
    points,
    distanceKm: roundKm(haversineKm(from, to)),
    durationMinutes: null,
    provider: "estimate",
    approximate: true,
  };
}
