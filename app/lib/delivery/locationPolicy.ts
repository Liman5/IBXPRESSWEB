/**
 * IBXpress – Livraison : politique de suivi de position (§15, §16, §34).
 *
 * Module PUR (aucune dépendance à React, Supabase ou Next) : il décide
 * quand une position peut être collectée, quand elle est partagée, et quand
 * un livreur doit être empêché d'accepter de nouvelles missions.
 *
 * RÉPONSES ASSUMÉES :
 *  - la position exacte n'est JAMAIS transmise au client ni au vendeur ;
 *  - aucune position n'est enregistrée hors mission active ;
 *  - le serveur ne peut pas forcer la permission système : sans localisation,
 *    il constate, journalise, crée un incident et bloque les nouvelles missions.
 */

import { DELIVERY_CONFIG } from "./config";

export const MISSION_LOCATION_STATUS = {
  UNKNOWN: "unknown",
  ACTIVE: "active",
  STALE: "stale",
  UNAVAILABLE: "unavailable",
} as const;

export type MissionLocationStatus =
  (typeof MISSION_LOCATION_STATUS)[keyof typeof MISSION_LOCATION_STATUS];

export const MISSION_LOCATION_STATUS_VALUES: readonly MissionLocationStatus[] = [
  MISSION_LOCATION_STATUS.UNKNOWN,
  MISSION_LOCATION_STATUS.ACTIVE,
  MISSION_LOCATION_STATUS.STALE,
  MISSION_LOCATION_STATUS.UNAVAILABLE,
];

export type LocationConfig = typeof DELIVERY_CONFIG.location;

export function isMissionLocationStatus(value: unknown): value is MissionLocationStatus {
  return (
    typeof value === "string" &&
    (MISSION_LOCATION_STATUS_VALUES as readonly string[]).includes(value)
  );
}

export interface LocationPointInput {
  lat: number;
  lng: number;
  accuracyM: number | null;
  speedMps: number | null;
  headingDeg: number | null;
}

export type LocationPointValidation =
  | { ok: true; point: LocationPointInput }
  | { ok: false; error: string };

export interface SharedLocation {
  lat: number;
  lng: number;
  accuracyM: number | null;
  recordedAt: string | null;
  /** true = coordonnées volontairement arrondies (§5). */
  coarsened: boolean;
}

export interface MissionTrackingView {
  status: MissionLocationStatus;
  lastAt: string | null;
  secondsSinceLast: number | null;
  /** Position partagée avec l'acheteur / le vendeur (arrondie). */
  shared: SharedLocation | null;
  required: boolean;
  /** Suivi perdu : l'application livreur doit avertir et alerter le support. */
  lost: boolean;
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value);
}

/** Convertit une valeur d'entrée (string JSON, FormData, nombre) en nombre. */
export function toOptionalNumber(value: unknown): number | null {
  if (value === null || value === undefined || value === "") return null;
  const num = typeof value === "number" ? value : Number(value);
  return isFiniteNumber(num) ? num : null;
}

/**
 * Valide un point de position reçu du client. Le serveur ne fait JAMAIS
 * confiance aux bornes : latitude ∈ [-90, 90], longitude ∈ [-180, 180].
 */
export function validateLocationPoint(
  raw: { lat?: unknown; lng?: unknown; accuracy?: unknown; speed?: unknown; heading?: unknown },
  config: LocationConfig = DELIVERY_CONFIG.location,
): LocationPointValidation {
  const lat = toOptionalNumber(raw.lat);
  const lng = toOptionalNumber(raw.lng);

  if (lat === null) return { ok: false, error: "Latitude manquante ou invalide." };
  if (lng === null) return { ok: false, error: "Longitude manquante ou invalide." };
  if (lat < -90 || lat > 90) return { ok: false, error: "Latitude hors bornes (-90 à 90)." };
  if (lng < -180 || lng > 180) return { ok: false, error: "Longitude hors bornes (-180 à 180)." };

  const accuracyM = toOptionalNumber(raw.accuracy);
  if (accuracyM !== null && (accuracyM < 0 || accuracyM > config.maxAccuracyMeters)) {
    return { ok: false, error: "Précision GPS insuffisante pour être enregistrée." };
  }

  const speedMps = toOptionalNumber(raw.speed);
  if (speedMps !== null && (speedMps < 0 || speedMps > config.maxSpeedMps)) {
    return { ok: false, error: "Vitesse incohérente : point refusé." };
  }

  const headingDeg = toOptionalNumber(raw.heading);
  if (headingDeg !== null && (headingDeg < 0 || headingDeg > 360)) {
    return { ok: false, error: "Cap hors bornes (0 à 360)." };
  }

  return { ok: true, point: { lat, lng, accuracyM, speedMps, headingDeg } };
}

/** Nombre de secondes écoulées depuis un horodatage ISO (null si inconnu). */
export function secondsSince(timestamp: string | null | undefined, now: Date): number | null {
  if (!timestamp) return null;
  const parsed = Date.parse(timestamp);
  if (Number.isNaN(parsed)) return null;
  return Math.max(0, Math.round((now.getTime() - parsed) / 1000));
}

/** Une position est fraîche si elle a été reçue récemment. */
export function isLocationFresh(
  lastAt: string | null | undefined,
  now: Date = new Date(),
  stalenessSeconds: number = DELIVERY_CONFIG.location.stalenessSeconds,
): boolean {
  const elapsed = secondsSince(lastAt ?? null, now);
  if (elapsed === null) return false;
  return elapsed <= stalenessSeconds;
}

/**
 * Statut de suivi d'une mission, recalculé côté serveur (jamais fourni par
 * le client). L'indisponibilité déclarée prime sur la fraîcheur.
 */
export function resolveMissionLocationStatus(args: {
  declaredStatus?: MissionLocationStatus | null;
  lastAt: string | null | undefined;
  unavailableAt?: string | null;
  now?: Date;
  stalenessSeconds?: number;
}): MissionLocationStatus {
  const now = args.now ?? new Date();

  if (args.unavailableAt) return MISSION_LOCATION_STATUS.UNAVAILABLE;
  if (args.declaredStatus === MISSION_LOCATION_STATUS.UNAVAILABLE) {
    return MISSION_LOCATION_STATUS.UNAVAILABLE;
  }

  const elapsed = secondsSince(args.lastAt ?? null, now);
  if (elapsed === null) return MISSION_LOCATION_STATUS.UNKNOWN;

  const staleness = args.stalenessSeconds ?? DELIVERY_CONFIG.location.stalenessSeconds;
  return elapsed <= staleness ? MISSION_LOCATION_STATUS.ACTIVE : MISSION_LOCATION_STATUS.STALE;
}

/** Suivi perdu (§16) : aucune position depuis le délai configuré. */
export function isTrackingLost(args: {
  lastAt: string | null | undefined;
  now?: Date;
  unavailableAfterSeconds?: number;
}): boolean {
  const now = args.now ?? new Date();
  const threshold =
    args.unavailableAfterSeconds ?? DELIVERY_CONFIG.location.unavailableAfterSeconds;
  const elapsed = secondsSince(args.lastAt ?? null, now);
  if (elapsed === null) return true;
  return elapsed > threshold;
}

/**
 * Un livreur dont la localisation est indisponible ne peut pas accepter de
 * nouvelle mission (§16). Il est débloqué dès qu'une position est reçue.
 */
export function isDriverLocationBlocked(
  driver: { locationUnavailableAt?: string | null } | null | undefined,
): boolean {
  return Boolean(driver?.locationUnavailableAt);
}

/** Arrondit une coordonnée selon la précision de partage (§5, §34). */
export function coarsenCoordinate(value: number, precisionDegrees: number): number {
  if (!Number.isFinite(value) || precisionDegrees <= 0) return value;
  const rounded = Math.round(value / precisionDegrees) * precisionDegrees;
  // Garde le signe et évite les artefacts binaires (0.30000000000000004).
  return Number(rounded.toFixed(6));
}

/**
 * Position partagée avec l'acheteur / le vendeur : arrondie, sans vitesse ni
 * cap — ces données ne servent pas leur finalité (§34).
 */
export function toSharedLocation(
  point: { lat: number; lng: number; accuracyM?: number | null; recordedAt?: string | null },
  config: LocationConfig = DELIVERY_CONFIG.location,
): SharedLocation {
  return {
    lat: coarsenCoordinate(point.lat, config.sharedPrecisionDegrees),
    lng: coarsenCoordinate(point.lng, config.sharedPrecisionDegrees),
    accuracyM: point.accuracyM ?? null,
    recordedAt: point.recordedAt ?? null,
    coarsened: true,
  };
}

/** Date limite de conservation d'un point (§34) : avant = à purger. */
export function retentionCutoff(
  now: Date = new Date(),
  retentionDays: number = DELIVERY_CONFIG.location.retentionDays,
): Date {
  const days = Math.max(1, Math.trunc(retentionDays));
  return new Date(now.getTime() - days * 24 * 60 * 60 * 1000);
}

export function isPastRetention(
  recordedAt: string | null | undefined,
  now: Date = new Date(),
  retentionDays: number = DELIVERY_CONFIG.location.retentionDays,
): boolean {
  if (!recordedAt) return false;
  const parsed = Date.parse(recordedAt);
  if (Number.isNaN(parsed)) return false;
  return parsed < retentionCutoff(now, retentionDays).getTime();
}

/** Message affiché à l'acheteur / au vendeur (jamais de coordonnées brutes). */
export function describeTracking(view: {
  status: MissionLocationStatus;
  secondsSinceLast: number | null;
}): string {
  switch (view.status) {
    case MISSION_LOCATION_STATUS.ACTIVE: {
      const seconds = view.secondsSinceLast ?? 0;
      if (seconds < 60) return "Position du livreur mise à jour à l'instant.";
      const minutes = Math.round(seconds / 60);
      return `Dernière position du livreur il y a ${minutes} min.`;
    }
    case MISSION_LOCATION_STATUS.STALE:
      return "Position du livreur non actualisée récemment.";
    case MISSION_LOCATION_STATUS.UNAVAILABLE:
      return "Suivi de position momentanément indisponible.";
    default:
      return "Suivi de position non démarré.";
  }
}


