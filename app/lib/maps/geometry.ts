/**
 * IBXpress – Cartes : clés de cache, arrondi des coordonnées, écart au tracé.
 * MODULE PUR : testable sans réseau ni base.
 */

import type { GeoPoint } from "./types";

/** Arrondi d'une coordonnée servant de clé de cache (≈ 1 m à 5 décimales). */
export function roundCoordinate(value: number, decimals: number): number {
  if (!Number.isFinite(value)) return 0;
  const factor = 10 ** Math.max(0, Math.min(decimals, 8));
  return Math.round(value * factor) / factor;
}

/**
 * Clé de cache d'itinéraire : coordonnées arrondies des DEUX extrémités.
 * Deux demandes à quelques mètres près partagent donc la même entrée.
 */
export function routeCacheKey(origin: GeoPoint, destination: GeoPoint, profile: string, decimals: number): string {
  const pair = (p: GeoPoint) => `${roundCoordinate(p.lat, decimals)},${roundCoordinate(p.lng, decimals)}`;
  return `${profile}|${pair(origin)}|${pair(destination)}`;
}

/**
 * Normalisation d'adresse : minuscules, espaces compactés, ponctuation de fin
 * retirée, accents conservés (une adresse peut être accentuée à Lomé).
 * Une même adresse écrite différemment ne doit PAS provoquer un 2ᵉ géocodage.
 */
export function normalizeAddress(input: string): string {
  const cleaned = String(input ?? "")
    .normalize("NFC")
    .toLowerCase()
    .replace(/[\n\r\t]+/g, " ")
    .replace(/\s+/g, " ")
    .replace(/^[\s,;.\-]+/, "")
    .replace(/[\s,;.\-]+$/, "")
    .trim();
  return cleaned;
}

export function geocodeCacheKey(address: string, kind: "search" | "autocomplete" = "search"): string {
  return `${kind}|${normalizeAddress(address)}`;
}

/** Distance grand public (haversine) en mètres. */
export function haversineMeters(a: GeoPoint, b: GeoPoint): number {
  const R = 6371000;
  const toRad = (d: number) => (d * Math.PI) / 180;
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const lat1 = toRad(a.lat);
  const lat2 = toRad(b.lat);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)));
}

/** Distance d'un point au segment [a,b] (projection planaire, suffisante < 50 km). */
function distanceToSegmentMeters(p: GeoPoint, a: GeoPoint, b: GeoPoint): number {
  const latRef = (a.lat + b.lat) / 2;
  const mPerDegLat = 111132;
  const mPerDegLng = 111320 * Math.cos((latRef * Math.PI) / 180);

  const ax = 0;
  const ay = 0;
  const bx = (b.lng - a.lng) * mPerDegLng;
  const by = (b.lat - a.lat) * mPerDegLat;
  const px = (p.lng - a.lng) * mPerDegLng;
  const py = (p.lat - a.lat) * mPerDegLat;

  const dx = bx - ax;
  const dy = by - ay;
  const lengthSq = dx * dx + dy * dy;

  if (lengthSq === 0) return Math.hypot(px - ax, py - ay);

  const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / lengthSq));
  return Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
}

/**
 * Écart du livreur au tracé enregistré (mètres) : distance minimale à LA
 * polyligne. C'est cette valeur qui décide d'un recalcul — jamais la simple
 * progression du livreur (qui ne doit déclencher AUCUN appel).
 */
export function deviationFromPolylineMeters(point: GeoPoint, polyline: GeoPoint[]): number {
  if (polyline.length === 0) return Number.POSITIVE_INFINITY;
  if (polyline.length === 1) return haversineMeters(point, polyline[0]);

  let min = Number.POSITIVE_INFINITY;
  for (let i = 0; i < polyline.length - 1; i += 1) {
    const d = distanceToSegmentMeters(point, polyline[i], polyline[i + 1]);
    if (d < min) min = d;
  }
  return min;
}

export interface RecomputeInput {
  deviationMeters: number;
  /** Dernier calcul d'itinéraire (epoch ms), `null` si aucun. */
  lastComputedAt: number | null;
  now: number;
  thresholdMeters: number;
  minIntervalMs: number;
}

export type RecomputeDecision = { recompute: true; reason: "no_route" | "deviation" } | { recompute: false; reason: "on_track" | "too_soon" };

/**
 * Politique de recalcul : écart supérieur au seuil **ET** délai minimum écoulé.
 * Sans tracé connu → on calcule ; sinon on n'appelle le fournisseur qu'en cas
 * de vrai écart (protection du quota).
 */
export function decideRecompute(input: RecomputeInput): RecomputeDecision {
  if (input.lastComputedAt === null) return { recompute: true, reason: "no_route" };

  const elapsed = input.now - input.lastComputedAt;
  if (elapsed < input.minIntervalMs) return { recompute: false, reason: "too_soon" };
  if (input.deviationMeters > input.thresholdMeters) return { recompute: true, reason: "deviation" };

  return { recompute: false, reason: "on_track" };
}
