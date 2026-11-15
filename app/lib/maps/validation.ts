/**
 * IBXpress – Cartes : validation des entrées (module PUR).
 * Aucune valeur reçue du client n'est utilisée sans contrôle.
 */

import { MAP_ERRORS, type MapErrorCode, type GeoPoint } from "./types";

export interface RouteInput {
  origin: GeoPoint;
  destination: GeoPoint;
  profile: string;
  leg: "pickup" | "dropoff" | null;
}

export type ValidationResult<T> = { ok: true; value: T } | { ok: false; code: MapErrorCode; message: string };

function toPoint(raw: unknown): GeoPoint | null {
  const obj = raw as Record<string, unknown> | null;
  if (!obj) return null;

  const lat = Number(obj.lat);
  const lng = Number(obj.lng);
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;
  if (lat < -90 || lat > 90 || lng < -180 || lng > 180) return null;
  if (Math.abs(lat) < 1e-6 && Math.abs(lng) < 1e-6) return null;

  return { lat, lng };
}

const ALLOWED_PROFILES = new Set(["driving-car", "driving-hgv", "cycling-regular", "foot-walking"]);

export function validateRouteInput(payload: unknown): ValidationResult<RouteInput> {
  const body = payload as Record<string, unknown> | null;

  const origin = toPoint(body?.origin);
  if (!origin) return { ok: false, code: MAP_ERRORS.BAD_INPUT, message: "Point de départ invalide." };

  const destination = toPoint(body?.destination);
  if (!destination) return { ok: false, code: MAP_ERRORS.BAD_INPUT, message: "Destination invalide." };

  const profileRaw = typeof body?.profile === "string" ? body.profile.trim() : "";
  const profile = profileRaw.length > 0 ? profileRaw : "driving-car";
  if (!ALLOWED_PROFILES.has(profile)) {
    return { ok: false, code: MAP_ERRORS.BAD_INPUT, message: "Profil d'itinéraire non supporté." };
  }

  const legRaw = typeof body?.leg === "string" ? body.leg.trim() : "";
  const leg = legRaw === "pickup" || legRaw === "dropoff" ? legRaw : null;

  return { ok: true, value: { origin, destination, profile, leg } };
}

export const MIN_QUERY_LENGTH = 3;

/** Requête de recherche : 3 caractères minimum, longueur bornée. */
export function validateQuery(raw: unknown, maxLength = 160): ValidationResult<string> {
  const text = typeof raw === "string" ? raw.replace(/\s+/g, " ").trim() : "";
  if (text.length < MIN_QUERY_LENGTH) {
    return { ok: false, code: MAP_ERRORS.BAD_INPUT, message: "Saisissez au moins 3 caractères." };
  }
  if (text.length > maxLength) {
    return { ok: false, code: MAP_ERRORS.BAD_INPUT, message: "Recherche trop longue." };
  }
  return { ok: true, value: text };
}
