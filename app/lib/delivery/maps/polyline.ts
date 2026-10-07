/**
 * IBXpress – Livraison : décodage des polylignes Google (§4).
 *
 * Code PUR, sans dépendance : Routes API renvoie un tracé encodé, et le décoder
 * CÔTÉ SERVEUR évite d'imposer `google.maps.geometry` au navigateur comme un
 * décodeur supplémentaire au mobile. Les deux interfaces reçoivent donc
 * exactement la même liste de points.
 *
 * Algorithme d'encodage par polyligne de Google (précision 1e-5).
 */

import type { GeoPoint } from "./types";

/** Nombre maximal de points renvoyés par l'API (protège la taille des réponses). */
export const MAX_ROUTE_POINTS = 600;

export function decodePolyline(encoded: string): GeoPoint[] {
  const points: GeoPoint[] = [];
  if (typeof encoded !== "string" || encoded.length === 0) return points;

  let index = 0;
  let lat = 0;
  let lng = 0;

  while (index < encoded.length) {
    let shift = 0;
    let result = 0;
    let byte: number;

    do {
      if (index >= encoded.length) return points;
      byte = encoded.charCodeAt(index++) - 63;
      result |= (byte & 0x1f) << shift;
      shift += 5;
    } while (byte >= 0x20);

    lat += result & 1 ? ~(result >> 1) : result >> 1;

    shift = 0;
    result = 0;

    do {
      if (index >= encoded.length) return points;
      byte = encoded.charCodeAt(index++) - 63;
      result |= (byte & 0x1f) << shift;
      shift += 5;
    } while (byte >= 0x20);

    lng += result & 1 ? ~(result >> 1) : result >> 1;

    points.push({ lat: lat / 1e5, lng: lng / 1e5 });
  }

  return points;
}

/**
 * Décodage + échantillonnage régulier.
 *
 * Un tracé de 5 000 points n'apporte rien à l'affichage : on conserve toujours
 * le premier et le dernier point (départ/arrivée exacts) et on échantillonne le
 * reste à intervalle régulier.
 */
export function decodePolylineSampled(encoded: string, maxPoints = MAX_ROUTE_POINTS): GeoPoint[] {
  const points = decodePolyline(encoded);
  if (points.length <= maxPoints) return points;

  const step = Math.ceil(points.length / maxPoints);
  const sampled: GeoPoint[] = [];

  for (let i = 0; i < points.length; i += step) {
    sampled.push(points[i]);
  }

  const last = points[points.length - 1];
  const previous = sampled[sampled.length - 1];
  if (previous.lat !== last.lat || previous.lng !== last.lng) {
    sampled.push(last);
  }

  return sampled;
}

/**
 * Encode une liste de points (utilisé par les tests et un éventuel cache) :
 * permet de vérifier que le décodage serveur est bien l'inverse exact.
 */
export function encodePolyline(points: readonly GeoPoint[]): string {
  let encoded = "";
  let lastLat = 0;
  let lastLng = 0;

  for (const point of points) {
    const lat = Math.round(point.lat * 1e5);
    const lng = Math.round(point.lng * 1e5);
    encoded += encodeValue(lat - lastLat);
    encoded += encodeValue(lng - lastLng);
    lastLat = lat;
    lastLng = lng;
  }

  return encoded;
}

function encodeValue(value: number): string {
  let current = value < 0 ? ~(value << 1) : value << 1;
  let output = "";

  while (current >= 0x20) {
    output += String.fromCharCode((0x20 | (current & 0x1f)) + 63);
    current >>= 5;
  }

  output += String.fromCharCode(current + 63);
  return output;
}
