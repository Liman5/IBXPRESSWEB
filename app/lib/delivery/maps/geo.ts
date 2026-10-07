/**
 * IBXpress – Livraison : géométrie PURE (aucun réseau, testable) (§7).
 *
 * L'estimation « à vol d'oiseau » sert uniquement de repli lorsqu'aucun
 * fournisseur cartographique n'est configuré. Elle est TOUJOURS identifiée
 * comme `straight_line` : elle ne doit jamais être présentée comme un
 * itinéraire réel ni servir à contester une mesure du fournisseur officiel.
 */

import { DELIVERY_CONFIG } from "../config";
import type { GeoPoint, RouteEstimate } from "./types";

const EARTH_RADIUS_KM = 6371.0088;

function toRadians(value: number): number {
  return (value * Math.PI) / 180;
}

export function isValidPoint(point: unknown): point is GeoPoint {
  const candidate = point as GeoPoint | null | undefined;
  return (
    !!candidate &&
    typeof candidate.lat === "number" &&
    typeof candidate.lng === "number" &&
    Number.isFinite(candidate.lat) &&
    Number.isFinite(candidate.lng) &&
    candidate.lat >= -90 &&
    candidate.lat <= 90 &&
    candidate.lng >= -180 &&
    candidate.lng <= 180
  );
}

/** Distance orthodromique (km) entre deux points, arrondie à 0,1 km. */
export function haversineKm(from: GeoPoint, to: GeoPoint): number {
  const dLat = toRadians(to.lat - from.lat);
  const dLng = toRadians(to.lng - from.lng);
  const lat1 = toRadians(from.lat);
  const lat2 = toRadians(to.lat);

  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLng / 2) * Math.sin(dLng / 2);

  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return roundKm(EARTH_RADIUS_KM * c);
}

export function roundKm(km: number): number {
  if (!Number.isFinite(km)) return 0;
  return Math.round(km * 10) / 10;
}

export interface StraightLineOptions {
  detourFactor?: number;
  averageSpeedKmh?: number;
}

/**
 * Estimation de repli : distance géométrique majorée d'un facteur de détour,
 * durée déduite d'une vitesse moyenne. Étiquetée `straight_line`.
 */
export function straightLineEstimate(
  from: GeoPoint,
  to: GeoPoint,
  options: StraightLineOptions = {},
): RouteEstimate | null {
  if (!isValidPoint(from) || !isValidPoint(to)) return null;

  const detour = options.detourFactor ?? DELIVERY_CONFIG.maps.straightLineDetourFactor;
  const speed = options.averageSpeedKmh ?? DELIVERY_CONFIG.maps.averageSpeedKmh;

  const distanceKm = roundKm(haversineKm(from, to) * (detour > 0 ? detour : 1));
  const durationMinutes =
    speed > 0 ? Math.max(1, Math.round((distanceKm / speed) * 60)) : 0;

  return {
    distanceKm,
    durationMinutes,
    kind: "straight_line",
    provider: "none",
  };
}

/**
 * Nombre maximal de points transmis à une interface : un tracé national peut
 * contenir plusieurs milliers de points et alourdir inutilement la réponse.
 */
export const MAX_ROUTE_POINTS = 1200;

/**
 * Décodage d'une polyligne encodée Google (algorithme officiel, aucune
 * dépendance). Utilisé UNIQUEMENT côté serveur : le navigateur et le mobile
 * reçoivent des points déjà décodés et n'ont besoin d'aucune clé Google (§4).
 */
export function decodePolyline(encoded: string): GeoPoint[] {
  const points: GeoPoint[] = [];
  if (typeof encoded !== "string" || encoded.length === 0) return points;

  let index = 0;
  let lat = 0;
  let lng = 0;

  while (index < encoded.length) {
    let result = 1;
    let shift = 0;
    let byte = 0;

    do {
      byte = encoded.charCodeAt(index++) - 63 - 1;
      result += byte << shift;
      shift += 5;
    } while (byte >= 0x1f && index < encoded.length);
    lat += result & 1 ? ~(result >> 1) : result >> 1;

    result = 1;
    shift = 0;
    do {
      byte = encoded.charCodeAt(index++) - 63 - 1;
      result += byte << shift;
      shift += 5;
    } while (byte >= 0x1f && index < encoded.length);
    lng += result & 1 ? ~(result >> 1) : result >> 1;

    points.push({ lat: lat * 1e-5, lng: lng * 1e-5 });
  }

  return points;
}

/**
 * Réduit un tracé à `max` points en conservant le départ et l'arrivée.
 * Le tracé reste fidèle à la route : seuls des points intermédiaires sont
 * écartés, jamais remplacés par une ligne droite inventée.
 */
export function simplifyPoints(points: GeoPoint[], max: number = MAX_ROUTE_POINTS): GeoPoint[] {
  if (!Array.isArray(points) || points.length <= max || max < 2) return points ?? [];

  const step = (points.length - 1) / (max - 1);
  const kept: GeoPoint[] = [];
  for (let i = 0; i < max; i += 1) {
    const source = points[Math.round(i * step)];
    if (source && isValidPoint(source)) kept.push(source);
  }

  const last = points[points.length - 1];
  if (kept.length > 0 && last && kept[kept.length - 1] !== last) kept.push(last);
  return kept;
}

/** Libellé destiné à l'interface : jamais de chiffre présenté comme exact. */
export function describeEstimate(estimate: RouteEstimate): string {
  if (estimate.kind === "route") {
    return `${estimate.distanceKm} km · environ ${estimate.durationMinutes} min (itinéraire ${estimate.provider}).`;
  }
  return `${estimate.distanceKm} km · environ ${estimate.durationMinutes} min — estimation à vol d'oiseau (aucun fournisseur cartographique configuré).`;
}
