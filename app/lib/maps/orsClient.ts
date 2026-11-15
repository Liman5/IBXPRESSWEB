/**
 * IBXpress – Cartes : client OpenRouteService (HeiGIT). SERVEUR UNIQUEMENT.
 *
 * Vérifié en interrogeant réellement l'API :
 *   * itinéraire  : GET {base}/openrouteservice/v2/directions/{profil}/geojson
 *   * géocodage   : GET {base}/pelias/v1/search
 *   * suggestions : GET {base}/pelias/v1/autocomplete
 *   * en-tête     : `Authorization: <clé>` — SANS « Bearer »
 *   * coordonnées : toujours [longitude, latitude]
 *   * erreurs     : 401 en-tête absent · 403 clé/plan refusé · 429 quota
 *
 * La clé n'apparaît dans AUCUN message d'erreur, AUCUN log, AUCUNE réponse.
 */

import { getMapsConfig, type MapsRuntimeConfig } from "./config";
import {
  MAP_ERRORS,
  type AutocompleteSuggestion,
  type GeocodeResult,
  type GeoPoint,
  type MapErrorCode,
  type RouteResult,
} from "./types";

export class MapUpstreamError extends Error {
  readonly code: MapErrorCode;
  readonly status: number;
  readonly retryAfterSeconds: number | null;
  readonly rateLimit: Record<string, string> | null;

  constructor(
    code: MapErrorCode,
    status: number,
    message: string,
    retryAfterSeconds: number | null = null,
    rateLimit: Record<string, string> | null = null,
  ) {
    super(message);
    this.name = "MapUpstreamError";
    this.code = code;
    this.status = status;
    this.retryAfterSeconds = retryAfterSeconds;
    this.rateLimit = rateLimit;
  }
}

/** Message utilisateur par code (jamais de détail interne). */
export function mapErrorMessage(code: MapErrorCode): string {
  switch (code) {
    case MAP_ERRORS.NOT_CONFIGURED:
      return "Le service de carte n'est pas configuré.";
    case MAP_ERRORS.UNAUTHORIZED:
      return "Le service d'itinéraire n'est pas configuré (clé absente).";
    case MAP_ERRORS.FORBIDDEN:
      return "L'accès au service d'itinéraire est refusé.";
    case MAP_ERRORS.QUOTA:
      return "Quota d'itinéraires atteint pour l'instant. Réessayez dans un moment.";
    case MAP_ERRORS.NOT_FOUND:
      return "Adresse ou itinéraire introuvable.";
    case MAP_ERRORS.TIMEOUT:
      return "Le service d'itinéraire ne répond pas. Réessayez.";
    case MAP_ERRORS.BAD_INPUT:
      return "Adresse incomplète : précisez votre recherche.";
    default:
      return "Service d'itinéraire momentanément indisponible.";
  }
}

function readRateLimitHeaders(headers: Headers): Record<string, string> | null {
  const out: Record<string, string> = {};
  headers.forEach((value, key) => {
    const lower = key.toLowerCase();
    if (lower.startsWith("x-ratelimit") || lower === "retry-after" || lower.startsWith("x-ors")) {
      out[key] = value;
    }
  });
  return Object.keys(out).length > 0 ? out : null;
}

/** Journal SANS secret : ni clé, ni URL, seulement l'état et les quotas. */
export function logMapUsage(
  kind: "directions" | "geocode" | "autocomplete",
  status: number,
  rateLimit: Record<string, string> | null,
): void {
  const limits = rateLimit
    ? Object.entries(rateLimit)
        .map(([k, v]) => `${k}=${v}`)
        .join(" ")
    : "en-têtes de quota absents";
  console.log(`[maps] ${kind} status=${status} ${limits}`);
}

function buildHeaders(config: MapsRuntimeConfig): HeadersInit {
  /* PAS d'en-tête `Accept` : HeiGIT renvoie 406 Not Acceptable sur les
     directions si `Accept: application/json` est envoyé (vérifié en direct). */
  const headers: Record<string, string> = {};
  /* Brut, sans « Bearer » : format accepté par HeiGIT. */
  if (config.ors.apiKey) headers.Authorization = config.ors.apiKey;
  return headers;
}

function classifyStatus(status: number): MapErrorCode {
  if (status === 401) return MAP_ERRORS.UNAUTHORIZED;
  if (status === 403) return MAP_ERRORS.FORBIDDEN;
  if (status === 429) return MAP_ERRORS.QUOTA;
  if (status === 404) return MAP_ERRORS.NOT_FOUND;
  return MAP_ERRORS.UPSTREAM;
}

async function requestJson(
  url: string,
  config: MapsRuntimeConfig,
  kind: "directions" | "geocode" | "autocomplete",
  body?: unknown,
): Promise<unknown> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), config.ors.timeoutMs);

  let response: Response;
  try {
    response = await fetch(url, {
      /* ORS HeiGIT n'accepte PAS GET sur /ors/v2/directions : POST obligatoire. */
      method: body === undefined ? "GET" : "POST",
      headers: body === undefined ? buildHeaders(config) : { ...buildHeaders(config), "Content-Type": "application/json" },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      signal: controller.signal,
      cache: "no-store",
    });
  } catch (error) {
    const aborted = error instanceof Error && error.name === "AbortError";
    const code = aborted ? MAP_ERRORS.TIMEOUT : MAP_ERRORS.UPSTREAM;
    logMapUsage(kind, aborted ? 0 : -1, null);
    throw new MapUpstreamError(code, aborted ? 0 : -1, mapErrorMessage(code));
  } finally {
    clearTimeout(timer);
  }

  const rateLimit = readRateLimitHeaders(response.headers);
  logMapUsage(kind, response.status, rateLimit);

  if (!response.ok) {
    const code = classifyStatus(response.status);
    const retryAfter = Number(response.headers.get("retry-after"));
    throw new MapUpstreamError(
      code,
      response.status,
      mapErrorMessage(code),
      Number.isFinite(retryAfter) && retryAfter > 0 ? retryAfter : null,
      rateLimit,
    );
  }

  try {
    return (await response.json()) as unknown;
  } catch {
    throw new MapUpstreamError(MAP_ERRORS.UPSTREAM, response.status, mapErrorMessage(MAP_ERRORS.UPSTREAM), null, rateLimit);
  }
}

function asNumber(value: unknown): number | null {
  const n = typeof value === "number" ? value : Number(value);
  return Number.isFinite(n) ? n : null;
}

/** GeoJSON LineString → points {lat,lng}. Aucune librairie de décodage. */
function parseGeoJsonRoute(payload: unknown): GeoPoint[] {
  const obj = payload as Record<string, unknown> | null;
  const features = (obj?.features as unknown[]) ?? [];
  if (!Array.isArray(features) || features.length === 0) return [];

  const first = features[0] as Record<string, unknown>;
  const geometry = (first?.geometry as Record<string, unknown>) ?? {};
  const coordinates = (geometry?.coordinates as unknown[]) ?? [];
  if (!Array.isArray(coordinates)) return [];

  const points: GeoPoint[] = [];
  for (const item of coordinates) {
    if (!Array.isArray(item) || item.length < 2) continue;
    /* ORS renvoie [lon, lat] : on inverse pour exposer {lat,lng}. */
    const lng = asNumber(item[0]);
    const lat = asNumber(item[1]);
    if (lat === null || lng === null) continue;
    points.push({ lat, lng });
  }
  return points;
}

function parseGeoJsonSummary(payload: unknown): { distanceKm: number; durationMin: number } {
  const obj = payload as Record<string, unknown> | null;
  const features = (obj?.features as unknown[]) ?? [];
  const first = (Array.isArray(features) ? features[0] : null) as Record<string, unknown> | null;
  const properties = (first?.properties as Record<string, unknown>) ?? {};
  const summary = (properties?.summary as Record<string, unknown>) ?? {};

  const distanceM = asNumber(summary.distance) ?? asNumber(properties.distance) ?? 0;
  const durationS = asNumber(summary.duration) ?? asNumber(properties.duration) ?? 0;

  return {
    distanceKm: Math.round((distanceM / 1000) * 100) / 100,
    durationMin: Math.round((durationS / 60) * 10) / 10,
  };
}

/** Itinéraire routier entre 2 points.
 *  HeiGIT : `POST {base}/ors/v2/directions/{profil}/geojson`
 *  body `{ coordinates: [[lon,lat], [lon,lat]] }` (ordre longitude, latitude). */
export async function fetchRoute(origin: GeoPoint, destination: GeoPoint, profile?: string): Promise<RouteResult> {
  const config = getMapsConfig();
  const effectiveProfile = profile ?? config.ors.profile;
  if (!config.ors.apiKey) {
    throw new MapUpstreamError(MAP_ERRORS.NOT_CONFIGURED, 0, mapErrorMessage(MAP_ERRORS.NOT_CONFIGURED));
  }

  const url = `${config.ors.baseUrl}/openrouteservice/v2/directions/${encodeURIComponent(effectiveProfile)}/geojson`;
  const payload = await requestJson(url, config, "directions", {
    coordinates: [
      [origin.lng, origin.lat],
      [destination.lng, destination.lat],
    ],
    instructions: false,
  });
  const points = parseGeoJsonRoute(payload);
  const { distanceKm, durationMin } = parseGeoJsonSummary(payload);

  if (points.length < 2) {
    throw new MapUpstreamError(MAP_ERRORS.NOT_FOUND, 0, mapErrorMessage(MAP_ERRORS.NOT_FOUND));
  }

  return { provider: "osm", profile: effectiveProfile, distanceKm, durationMin, points, cached: false };
}

interface PeliasFeature {
  properties?: Record<string, unknown>;
  geometry?: { coordinates?: unknown[] };
}

function parsePeliasFeatures(payload: unknown): GeocodeResult[] {
  const obj = payload as Record<string, unknown> | null;
  const features = (obj?.features as PeliasFeature[]) ?? [];
  if (!Array.isArray(features)) return [];

  const results: GeocodeResult[] = [];
  for (const feature of features) {
    const coords = feature?.geometry?.coordinates ?? [];
    if (!Array.isArray(coords) || coords.length < 2) continue;
    const lng = asNumber(coords[0]);
    const lat = asNumber(coords[1]);
    if (lat === null || lng === null) continue;

    const props = feature.properties ?? {};
    const label =
      typeof props.label === "string" ? props.label : typeof props.name === "string" ? props.name : "";
    const confidence = asNumber(props.confidence);

    results.push({ label: label || `${lat.toFixed(5)}, ${lng.toFixed(5)}`, lat, lng, confidence });
  }
  return results;
}

export async function geocodeAddress(query: string, limit = 5): Promise<GeocodeResult[]> {
  const config = getMapsConfig();
  if (!config.ors.apiKey) {
    throw new MapUpstreamError(MAP_ERRORS.NOT_CONFIGURED, 0, mapErrorMessage(MAP_ERRORS.NOT_CONFIGURED));
  }

  const params = new URLSearchParams({ text: query, size: String(Math.min(Math.max(limit, 1), 10)) });
  const url = `${config.ors.baseUrl}/pelias/v1/search?${params.toString()}`;
  return parsePeliasFeatures(await requestJson(url, config, "geocode"));
}

export async function autocompleteAddress(query: string, limit = 5): Promise<AutocompleteSuggestion[]> {
  const config = getMapsConfig();
  if (!config.ors.apiKey) {
    throw new MapUpstreamError(MAP_ERRORS.NOT_CONFIGURED, 0, mapErrorMessage(MAP_ERRORS.NOT_CONFIGURED));
  }

  const params = new URLSearchParams({ text: query, size: String(Math.min(Math.max(limit, 1), 10)) });
  const url = `${config.ors.baseUrl}/pelias/v1/autocomplete?${params.toString()}`;

  const results = parsePeliasFeatures(await requestJson(url, config, "autocomplete"));
  return results.map((r) => ({ label: r.label, lat: r.lat, lng: r.lng, confidence: r.confidence }));
}

