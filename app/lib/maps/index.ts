/**
 * IBXpress – Cartes : façade fournisseur (SERVEUR). Un seul point de bascule.
 *
 * `MAP_PROVIDER=osm` (défaut) → OpenRouteService. AUCUN appel Google n'est émis
 * (ni itinéraire, ni carte, ni géocodage) : c'est garanti ici, pas dans l'UI.
 * `MAP_PROVIDER=google` → l'ancien code Google reprend la main (non supprimé).
 *
 * Toutes les réponses respectent le MÊME contrat (`types.ts`) pour le web et le
 * mobile, quel que soit le fournisseur.
 */

import { describeMapsConfig, getMapsConfig } from "./config";
import { readGeocodeCache, readRouteCache, writeGeocodeCache, writeRouteCache } from "./cache";
import { MapUpstreamError, autocompleteAddress, fetchRoute, geocodeAddress, mapErrorMessage } from "./orsClient";
import { reserveQuota } from "./rateLimit";
import {
  MAP_ERRORS,
  type AutocompleteSuggestion,
  type GeocodeResult,
  type GeoPoint,
  type MapErrorBody,
  type RouteResult,
} from "./types";

export class MapServiceError extends Error {
  readonly code: MapErrorBody["code"];
  readonly status: number;
  readonly retryAfterSeconds: number | undefined;

  constructor(code: MapErrorBody["code"], status: number, message: string, retryAfterSeconds?: number) {
    super(message);
    this.name = "MapServiceError";
    this.code = code;
    this.status = status;
    this.retryAfterSeconds = retryAfterSeconds;
  }

  toBody(): MapErrorBody {
    return {
      error: this.code,
      code: this.code,
      message: this.message,
      ...(this.retryAfterSeconds ? { retryAfterSeconds: this.retryAfterSeconds } : {}),
    };
  }
}

function httpStatusFor(code: MapErrorBody["code"]): number {
  switch (code) {
    case MAP_ERRORS.BAD_INPUT:
      return 400;
    case MAP_ERRORS.UNAUTHORIZED:
    case MAP_ERRORS.NOT_CONFIGURED:
      return 503;
    case MAP_ERRORS.NOT_FOUND:
      return 404;
    case MAP_ERRORS.QUOTA:
      return 429;
    case MAP_ERRORS.TIMEOUT:
      return 504;
    default:
      return 502;
  }
}

function toServiceError(error: unknown): MapServiceError {
  if (error instanceof MapUpstreamError) {
    return new MapServiceError(error.code, httpStatusFor(error.code), error.message, error.retryAfterSeconds ?? undefined);
  }
  if (error instanceof MapServiceError) return error;
  return new MapServiceError(MAP_ERRORS.UPSTREAM, 502, mapErrorMessage(MAP_ERRORS.UPSTREAM));
}

export interface RouteRequest {
  origin: GeoPoint;
  destination: GeoPoint;
  profile?: string;
  leg?: "pickup" | "dropoff" | null;
  cacheScope?: "shared" | "private";
}

/**
 * Itinéraire : cache d'abord (aucun quota consommé), puis fournisseur.
 * Calculé UNE fois par paire de coordonnées arrondies.
 */
export async function getRoute(request: RouteRequest): Promise<RouteResult> {
  const config = getMapsConfig();
  const profile = request.profile ?? config.ors.profile;

  const cached = await readRouteCache(request.origin, request.destination, profile, request.leg ?? undefined, request.cacheScope);
  if (cached) return cached;

  if (config.provider === "none") {
    throw new MapServiceError(MAP_ERRORS.NOT_CONFIGURED, 503, mapErrorMessage(MAP_ERRORS.NOT_CONFIGURED));
  }

  /* Code Google conservé et isolé : SEULE cette branche peut l'appeler. */
  if (config.provider === "google") return getGoogleRoute(request);

  try {
    const quota = await reserveQuota("directions");
    if (!quota.allowed) {
      throw new MapServiceError(
        MAP_ERRORS.QUOTA,
        429,
        quota.scope === "day"
          ? "Quota quotidien d'itinéraires atteint. Réessayez demain."
          : "Trop de demandes d'itinéraire. Réessayez dans un instant.",
        quota.retryAfterSeconds,
      );
    }

    const route = await fetchRoute(request.origin, request.destination, profile);
    await writeRouteCache(request.origin, request.destination, route, request.cacheScope);
    return { ...route, leg: request.leg ?? undefined };
  } catch (error) {
    throw toServiceError(error);
  }
}

/** Branche Google (inactive tant que `MAP_PROVIDER` ≠ `google`). */
async function getGoogleRoute(request: RouteRequest): Promise<RouteResult> {
  const [{ getMapsProvider }, { decodePolylineSampled }] = await Promise.all([
    import("../delivery/maps/index"),
    import("../delivery/maps/polyline"),
  ]);

  const provider = getMapsProvider("google");
  if (!provider.routePath) {
    throw new MapServiceError(MAP_ERRORS.NOT_CONFIGURED, 503, mapErrorMessage(MAP_ERRORS.NOT_CONFIGURED));
  }

  const path = await provider.routePath(request.origin, request.destination);
  if (!path || !path.encodedPolyline) {
    throw new MapServiceError(MAP_ERRORS.NOT_FOUND, 404, mapErrorMessage(MAP_ERRORS.NOT_FOUND));
  }

  const points = decodePolylineSampled(path.encodedPolyline);
  if (points.length < 2) {
    throw new MapServiceError(MAP_ERRORS.NOT_FOUND, 404, mapErrorMessage(MAP_ERRORS.NOT_FOUND));
  }

  return {
    provider: "google",
    profile: request.profile ?? "driving-car",
    distanceKm: Number(path.distanceKm ?? 0),
    durationMin: Number(path.durationMinutes ?? 0),
    points,
    cached: false,
    leg: request.leg ?? undefined,
  };
}

/* ──────────────────────── Géocodage / suggestions ──────────────────────── */

export async function geocode(query: string): Promise<GeocodeResult[]> {
  const config = getMapsConfig();

  const cached = await readGeocodeCache(query, "search");
  if (cached) return cached;

  if (config.provider === "none") {
    throw new MapServiceError(MAP_ERRORS.NOT_CONFIGURED, 503, mapErrorMessage(MAP_ERRORS.NOT_CONFIGURED));
  }

  if (config.provider === "google") {
    const results = await getGoogleGeocode(query);
    await writeGeocodeCache(query, results, "search");
    return results;
  }

  try {
    const quota = await reserveQuota("geocode");
    if (!quota.allowed) {
      throw new MapServiceError(
        MAP_ERRORS.QUOTA,
        429,
        quota.scope === "day"
          ? "Quota quotidien de recherche d'adresse atteint. Réessayez demain."
          : "Trop de recherches d'adresse. Réessayez dans un instant.",
        quota.retryAfterSeconds,
      );
    }

    const results = await geocodeAddress(query);
    await writeGeocodeCache(query, results, "search");
    return results;
  } catch (error) {
    throw toServiceError(error);
  }
}

export async function autocomplete(query: string): Promise<AutocompleteSuggestion[]> {
  const config = getMapsConfig();

  /* Le cache d'autocomplétion est la 1ʳᵉ économie de quota. */
  const cached = await readGeocodeCache(query, "autocomplete");
  if (cached) {
    return cached.map((r) => ({ label: r.label, lat: r.lat, lng: r.lng, confidence: r.confidence }));
  }

  if (config.provider === "none") return [];

  if (config.provider === "google") {
    const results = (await getGoogleGeocode(query)).map((r) => ({
      label: r.label,
      lat: r.lat,
      lng: r.lng,
      confidence: r.confidence,
    }));
    await writeGeocodeCache(query, results, "autocomplete");
    return results;
  }

  try {
    const quota = await reserveQuota("autocomplete");
    /* Les suggestions ne doivent jamais bloquer la saisie : tableau vide. */
    if (!quota.allowed) return [];

    const results = await autocompleteAddress(query);
    /* Le cache n'accepte que des coordonnées connues : on filtre les suggestions
       dépourvues de position (une simple étiquette ne sert pas au cache). */
    const geocodable = results
      .filter((r): r is AutocompleteSuggestion & { lat: number; lng: number } => r.lat !== null && r.lng !== null)
      .map((r) => ({ label: r.label, lat: r.lat, lng: r.lng, confidence: r.confidence }));
    await writeGeocodeCache(query, geocodable, "autocomplete");
    return results;
  } catch (error) {
    console.warn(`[maps] autocomplete indisponible : ${toServiceError(error).code}`);
    return [];
  }
}

async function getGoogleGeocode(query: string): Promise<GeocodeResult[]> {
  const { getMapsProvider } = await import("../delivery/maps/index");
  const provider = getMapsProvider();

  const result = await provider.geocode(query);
  if (!result) return [];

  return [
    {
      label: result.formattedAddress,
      lat: Number(result.lat),
      lng: Number(result.lng),
      confidence: null,
    },
  ];
}

/** Statut public (aucun secret) : sert à l'UI et au diagnostic. */
export function mapsStatus() {
  return describeMapsConfig();
}


