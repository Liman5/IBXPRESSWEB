/**
 * IBXpress – Cartes : cache PARTAGÉ en base (serverless → pas de mémoire locale).
 *
 * Toutes les lectures/écritures passent par le service role : les tables
 * contiennent des adresses de clients et n'ont AUCUNE policy RLS.
 * Une table absente (migration 108 non exécutée) ne casse rien : on répond
 * simplement « pas de cache ».
 */

import type { SupabaseClient } from "@supabase/supabase-js";
import { createServiceClient, isSupabaseServerConfigured } from "../supabaseServer";
import { getMapsConfig } from "./config";
import { geocodeCacheKey, routeCacheKey } from "./geometry";
import type { GeocodeResult, GeoPoint, RouteResult } from "./types";

interface DbRow {
  [key: string]: unknown;
}

function client(): SupabaseClient | null {
  if (!isSupabaseServerConfigured()) return null;
  try {
    return createServiceClient();
  } catch {
    return null;
  }
}

function asNumber(value: unknown): number | null {
  const n = typeof value === "number" ? value : Number(value);
  return Number.isFinite(n) ? n : null;
}

function parsePoints(raw: unknown): GeoPoint[] {
  if (!Array.isArray(raw)) return [];
  const points: GeoPoint[] = [];
  for (const item of raw) {
    if (Array.isArray(item) && item.length >= 2) {
      const lat = asNumber(item[0]);
      const lng = asNumber(item[1]);
      if (lat !== null && lng !== null) points.push({ lat, lng });
      continue;
    }
    const obj = item as DbRow | null;
    const lat = asNumber(obj?.lat);
    const lng = asNumber(obj?.lng);
    if (lat !== null && lng !== null) points.push({ lat, lng });
  }
  return points;
}

/** Enregistre un itinéraire calculé (idempotent sur la clé). */
export async function writeRouteCache(origin: GeoPoint, destination: GeoPoint, route: RouteResult, scope?: "shared" | "private"): Promise<void> {
  const supabase = client();
  if (!supabase) return;

  const config = getMapsConfig();
  const decimals = config.cache.coordinateDecimals;
  const key = (scope ? scope + ":" : "") + routeCacheKey(origin, destination, route.profile, decimals);
  const expiresAt = new Date(Date.now() + config.cache.routeTtlHours * 3600_000).toISOString();

  const { error } = await supabase.from("map_route_cache").upsert(
    {
      cache_key: key,
      provider: route.provider,
      profile: route.profile,
      origin_lat: Number(origin.lat.toFixed(decimals)),
      origin_lng: Number(origin.lng.toFixed(decimals)),
      dest_lat: Number(destination.lat.toFixed(decimals)),
      dest_lng: Number(destination.lng.toFixed(decimals)),
      distance_km: route.distanceKm,
      duration_min: route.durationMin,
      /* Stocké en [[lat,lng], …] : aucune librairie de décodage côté client. */
      points: route.points.map((p) => [p.lat, p.lng]),
      expires_at: expiresAt,
    },
    { onConflict: "cache_key" },
  );

  if (error) console.warn(`[maps] cache itinéraire non écrit : ${error.message}`);
}

/** Résultat de géocodage déjà connu pour cette adresse normalisée. */
export async function readGeocodeCache(
  address: string,
  kind: "search" | "autocomplete" = "search",
): Promise<GeocodeResult[] | null> {
  const supabase = client();
  if (!supabase) return null;

  const res = await supabase
    .from("map_geocode_cache")
    .select("label, lat, lng, confidence")
    .eq("cache_key", geocodeCacheKey(address, kind))
    .gt("expires_at", new Date().toISOString())
    .maybeSingle();

  if (res.error || !res.data) return null;

  const row = res.data as DbRow;
  const lat = asNumber(row.lat);
  const lng = asNumber(row.lng);
  if (lat === null || lng === null) return null;

  return [{ label: String(row.label ?? address), lat, lng, confidence: asNumber(row.confidence) }];
}

export async function writeGeocodeCache(
  address: string,
  results: GeocodeResult[],
  kind: "search" | "autocomplete" = "search",
): Promise<void> {
  const supabase = client();
  if (!supabase || results.length === 0) return;

  const config = getMapsConfig();
  const best = results[0];
  const expiresAt = new Date(Date.now() + config.cache.geocodeTtlDays * 86400_000).toISOString();

  const { error } = await supabase.from("map_geocode_cache").upsert(
    {
      cache_key: geocodeCacheKey(address, kind),
      provider: "osm",
      label: best.label,
      lat: Number(best.lat.toFixed(6)),
      lng: Number(best.lng.toFixed(6)),
      confidence: best.confidence,
      kind,
      expires_at: expiresAt,
    },
    { onConflict: "cache_key" },
  );

  if (error) console.warn(`[maps] cache géocodage non écrit : ${error.message}`);
}

/** Purge des entrées expirées (appelée par le cron de maintenance). */
export async function purgeMapCaches(
  supabase: SupabaseClient,
): Promise<{ routes: number; geocodes: number; usage: number }> {
  const now = new Date().toISOString();
  const out = { routes: 0, geocodes: 0, usage: 0 };

  const routes = await supabase.from("map_route_cache").delete().lt("expires_at", now).select("cache_key");
  if (!routes.error) out.routes = (routes.data ?? []).length;

  const geocodes = await supabase.from("map_geocode_cache").delete().lt("expires_at", now).select("cache_key");
  if (!geocodes.error) out.geocodes = (geocodes.data ?? []).length;

  /* Compteurs de quota : 48 h de conservation, largement suffisant. */
  const cutoff = new Date(Date.now() - 48 * 3600_000).toISOString();
  const usage = await supabase.from("map_api_usage").delete().lt("updated_at", cutoff).select("scope");
  if (!usage.error) out.usage = (usage.data ?? []).length;

  return out;
}

export async function readRouteCache(
  origin: GeoPoint,
  destination: GeoPoint,
  profile: string,
  leg?: "pickup" | "dropoff",
  scope?: "shared" | "private",
): Promise<RouteResult | null> {
  const supabase = client();
  if (!supabase) return null;

  const config = getMapsConfig();
  const key = (scope ? scope + ":" : "") + routeCacheKey(origin, destination, profile, config.cache.coordinateDecimals);

  const res = await supabase
    .from("map_route_cache")
    .select("distance_km, duration_min, points, profile, provider, expires_at")
    .eq("cache_key", key)
    .gt("expires_at", new Date().toISOString())
    .maybeSingle();

  if (res.error || !res.data) return null;

  const row = res.data as DbRow;
  const points = parsePoints(row.points);
  if (points.length < 2) return null;

  return {
    provider: "osm",
    profile: String(row.profile ?? profile),
    distanceKm: asNumber(row.distance_km) ?? 0,
    durationMin: asNumber(row.duration_min) ?? 0,
    points,
    cached: true,
    leg,
  };
}
