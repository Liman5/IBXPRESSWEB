/**
 * IBXpress – Livraison : APERÇU d'une mission pour un livreur qui ne l'a PAS
 * encore acceptée (module PUR).
 *
 * RÈGLE DEMANDÉE : le livreur voit le trajet et les DISTANCES réelles
 * (lui → vendeur, lui → client, vendeur → client), mais **jamais les coordonnées
 * exactes** avant l'acceptation : les points transmis sont arrondis (même
 * précision que la position partagée, `location.sharedPrecisionDegrees`).
 *
 * Aucune base, aucun réseau : couvert par tests/delivery/driverPreview.test.ts.
 */

import { buildGoogleMapsDirectionsLink } from "../maps/deepLink";
import { describeLocationIncoherence } from "./locationCoherence";
import type { GeoPoint } from "../maps/types";

/** Précision d'arrondi par défaut (~550 m) : celle des positions partagées. */
export const PREVIEW_PRECISION_DEGREES = 0.005;

export interface PreviewPoint {
  /** Toujours vide avant acceptation : l'adresse exacte n'est pas transmise. */
  address: string;
  city: string | null;
  countryCode: string;
  lat: number;
  lng: number;
  /** true = coordonnées volontairement arrondies. */
  approximate: boolean;
  /** Libellé à afficher (« Zone de collecte : Lomé »). */
  label: string;
}

export interface DriverMissionPreview {
  preview: true;
  pickup: PreviewPoint;
  dropoff: PreviewPoint;
  /** Position du livreur telle qu'elle lui est renvoyée (arrondie). */
  driver: { lat: number; lng: number } | null;
  /** Tracé d'aperçu : 2 points (trait droit), explicitement approximatif. */
  route: {
    points: Array<{ lat: number; lng: number }>;
    distanceKm: number | null;
    durationMinutes: number | null;
    label: string;
    approximate: true;
  };
  distances: {
    /** Distance livreur → vendeur (calculée sur les positions EXACTES). */
    driverToPickupKm: number | null;
    /** Distance livreur → client. */
    driverToDropoffKm: number | null;
    /** Distance vendeur → client (celle du trajet). */
    pickupToDropoffKm: number | null;
  };
  /** Lien Google Maps « itinéraire » vers la zone de collecte (arrondie). */
  mapsUrl: string | null;
  /** Phrase expliquant la limite : aucune coordonnée exacte avant acceptation. */
  notice: string;
  /**
   * Alerte de cohérence (ville annoncée vs position GPS), ou `null`.
   * Affichée au livreur AVANT qu'il ne parte au mauvais endroit.
   */
  warning: string | null;
}

const EARTH_RADIUS_KM = 6371;

function toRadians(degrees: number): number {
  return (degrees * Math.PI) / 180;
}

/** Distance à vol d'oiseau, en kilomètres. */
export function haversineKm(a: GeoPoint, b: GeoPoint): number {
  const dLat = toRadians(b.lat - a.lat);
  const dLng = toRadians(b.lng - a.lng);
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRadians(a.lat)) * Math.cos(toRadians(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * EARTH_RADIUS_KM * Math.asin(Math.min(1, Math.sqrt(h)));
}

/** Arrondit une coordonnée (jamais de position exacte dans l'aperçu). */
export function coarsenPoint(point: GeoPoint, precisionDegrees: number): GeoPoint {
  if (!Number.isFinite(point.lat) || !Number.isFinite(point.lng)) return point;
  const precision = precisionDegrees > 0 ? precisionDegrees : PREVIEW_PRECISION_DEGREES;
  const round = (value: number) => Math.round(value / precision) * precision;
  return {
    lat: Number(round(point.lat).toFixed(6)),
    lng: Number(round(point.lng).toFixed(6)),
  };
}

function usable(point: { lat?: number | null; lng?: number | null }): boolean {
  return (
    typeof point.lat === "number" &&
    typeof point.lng === "number" &&
    Number.isFinite(point.lat) &&
    Number.isFinite(point.lng) &&
    point.lat >= -90 &&
    point.lat <= 90 &&
    point.lng >= -180 &&
    point.lng <= 180 &&
    !(Math.abs(point.lat) < 1e-6 && Math.abs(point.lng) < 1e-6)
  );
}

/** « 850 m » sous le kilomètre, « 3,2 km » au-delà. */
export function formatDistance(km: number | null): string {
  if (km === null || !Number.isFinite(km) || km < 0) return "distance inconnue";
  if(km===0)return "Distance indisponible";
  if (km < 1) return `${Math.round((km * 1000) / 10) * 10} m`;
  return `${km.toFixed(1).replace(".", ",")} km`;
}

export interface PreviewPlaceInput {
  address: string;
  city: string | null;
  countryCode: string;
  lat: number | null;
  lng: number | null;
}

function buildPoint(place: PreviewPlaceInput, precisionDegrees: number): PreviewPoint | null {
  if (!usable(place)) return null;
  const coarse = coarsenPoint({ lat: place.lat as number, lng: place.lng as number }, precisionDegrees);
  const city = place.city && place.city.trim().length > 0 ? place.city.trim() : null;
  return {
    // L'adresse exacte n'est JAMAIS transmise avant acceptation.
    address: "",
    city,
    countryCode: place.countryCode,
    lat: coarse.lat,
    lng: coarse.lng,
    approximate: true,
    label: city ? `Zone de ${city}` : "Zone à préciser",
  };
}

/**
 * Construit l'aperçu d'une mission non acceptée.
 *
 * Les DISTANCES sont calculées sur les positions EXACTES (elles ne révèlent pas
 * le point : 3,2 km ne localise pas un domicile), mais les coordonnées renvoyées
 * sont arrondies. Aucun contact, aucune adresse, aucun contenu de colis.
 */
export function buildDriverMissionPreview(params: {
  pickup: PreviewPlaceInput;
  dropoff: PreviewPlaceInput;
  driver: { lat: number; lng: number } | null;
  precisionDegrees?: number;
}): DriverMissionPreview | null {
  const precision = params.precisionDegrees ?? PREVIEW_PRECISION_DEGREES;
  const pickup = buildPoint(params.pickup, precision);
  const dropoff = buildPoint(params.dropoff, precision);
  if (!pickup || !dropoff) return null;

  const pickupExact = { lat: params.pickup.lat as number, lng: params.pickup.lng as number };
  const dropoffExact = { lat: params.dropoff.lat as number, lng: params.dropoff.lng as number };
  const driver =
    params.driver && usable(params.driver)
      ? coarsenPoint({ lat: params.driver.lat, lng: params.driver.lng }, precision)
      : null;

  const pickupToDropoffKm = haversineKm(pickupExact, dropoffExact);
  const driverToPickupKm = driver ? haversineKm(params.driver as GeoPoint, pickupExact) : null;
  const driverToDropoffKm = driver ? haversineKm(params.driver as GeoPoint, dropoffExact) : null;

  return {
    preview: true,
    pickup,
    dropoff,
    driver,
    route: {
      points: [
        { lat: pickup.lat, lng: pickup.lng },
        { lat: dropoff.lat, lng: dropoff.lng },
      ],
      distanceKm: Math.round(pickupToDropoffKm * 100) / 100,
      durationMinutes: null,
      label: "Aperçu du trajet (coordonnées approximatives)",
      approximate: true,
    },
    distances: {
      driverToPickupKm: driverToPickupKm === null ? null : Math.round(driverToPickupKm * 100) / 100,
      driverToDropoffKm: driverToDropoffKm === null ? null : Math.round(driverToDropoffKm * 100) / 100,
      pickupToDropoffKm: Math.round(pickupToDropoffKm * 100) / 100,
    },
    mapsUrl: buildGoogleMapsDirectionsLink(
      { lat: pickup.lat, lng: pickup.lng },
      driver ? { lat: driver.lat, lng: driver.lng } : null,
    ),
    notice:
      "Aperçu : les coordonnées exactes du vendeur et du client sont communiquées après l'acceptation de la mission.",
    warning: describeLocationIncoherence({
      pickup: { city: params.pickup.city, lat: params.pickup.lat, lng: params.pickup.lng },
      dropoff: { city: params.dropoff.city, lat: params.dropoff.lat, lng: params.dropoff.lng },
    }),
  };
}
