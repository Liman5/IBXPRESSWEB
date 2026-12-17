/**
 * IBXpress – Livraison : suivi de position des livreurs (SERVEUR UNIQUEMENT).
 *
 * §15 : une position n'est enregistrée que pendant une mission ACTIVE du livreur.
 * §16 : sans localisation, le livreur ne peut plus accepter de nouvelle mission
 *       (blocage + incident), et l'administration peut consulter la situation.
 * §34 : conservation limitée, accès restreint, position partagée ARRONDIE.
 *
 * Aucune coordonnée exacte ne sort de ce module en direction de l'acheteur ou
 * du vendeur : seul `includeExact` (administration) les expose.
 */

import { HttpError } from "../http";
import { assertDbOk } from "../supabaseServer";
import { DELIVERY_CONFIG } from "./config";
import {
  MISSION_LOCATION_STATUS,
  describeTracking,
  isMissionLocationStatus,
  isTrackingLost,
  resolveMissionLocationStatus,
  secondsSince,
  toSharedLocation,
  validateLocationPoint,
  type MissionLocationStatus,
  type SharedLocation,
} from "./locationPolicy";
import type { DbRow } from "./mappers";
import type { ServiceClient } from "./missionService";

export interface ExactLocation {
  lat: number;
  lng: number;
  accuracyM: number | null;
  recordedAt: string;
  heading?: number;
}

export interface MissionTrackingResult {
  deliveryId: string;
  status: MissionLocationStatus;
  lastAt: string | null;
  secondsSinceLast: number | null;
  /** §16 : aucune position depuis le délai configuré. */
  lost: boolean;
  required: boolean;
  /** Position partagée (arrondie) — acheteur / vendeur. */
  shared: SharedLocation | null;
  /** Position exacte — UNIQUEMENT pour l'administration (§16). */
  exact: ExactLocation | null;
  label: string;
}

export interface RecordLocationParams {
  missionId: string;
  driverId: string;
  actorId: string | null;
  point: unknown;
}

export interface RecordLocationResult {
  recorded: boolean;
  reason: string | null;
  resumed: boolean;
}

function firstRow(data: unknown): DbRow | null {
  const rows = Array.isArray(data) ? data : data ? [data] : [];
  return (rows[0] as DbRow | undefined) ?? null;
}

function asNullableTimestamp(value: unknown): string | null {
  if (typeof value !== "string" || value.length === 0) return null;
  return value;
}

function asNullableText(value: unknown): string | null {
  if (typeof value !== "string" || value.length === 0) return null;
  return value;
}

/* ───────────────────── Lecture du suivi (§16, §34) ──────────────────────── */

export async function loadMissionTracking(
  supabase: ServiceClient,
  deliveryId: string,
  options: { includeExact: boolean } = { includeExact: false },
): Promise<MissionTrackingResult> {
  const missionRes = await supabase
    .from("delivery_orders")
    .select("id, driver_id, location_status, location_last_at")
    .eq("id", deliveryId)
    .maybeSingle();

  assertDbOk(missionRes.error, "delivery_orders");
  if (!missionRes.data) throw new HttpError(404, "Livraison introuvable.");

  const row = missionRes.data as DbRow;
  const driverId = row.driver_id ? String(row.driver_id) : null;

  const lastRes =
    options.includeExact && driverId
      ? await supabase
          .from("delivery_locations")
          .select("lat,lng,accuracy_m,recorded_at,heading_deg,speed_mps")
          .eq("delivery_id", deliveryId)
          .eq("driver_id", driverId)
          .order("recorded_at", { ascending: false })
          .limit(1)
      : await supabase.rpc("delivery_last_location", { p_delivery_id: deliveryId });
  assertDbOk(lastRes.error, "delivery_locations");
  const lastRow = firstRow(lastRes.data);

  let driverUnavailableAt: string | null = null;
  if (driverId) {
    const driverRes = await supabase
      .from("delivery_drivers")
      .select("location_unavailable_at")
      .eq("id", driverId)
      .maybeSingle();
    assertDbOk(driverRes.error, "delivery_drivers");
    driverUnavailableAt = asNullableTimestamp((driverRes.data as DbRow | null)?.location_unavailable_at);
  }

  const declaredRaw = row.location_status ? String(row.location_status) : null;
  const lastMissionAt = asNullableTimestamp(row.location_last_at);
  const pointAt = asNullableTimestamp(lastRow?.recorded_at) ?? lastMissionAt;
  const now = new Date();

  const status = resolveMissionLocationStatus({
    declaredStatus: isMissionLocationStatus(declaredRaw) ? declaredRaw : null,
    lastAt: pointAt,
    unavailableAt: driverUnavailableAt,
    now,
  });

  const secondsSinceLast = secondsSince(pointAt, now);

  const lat = lastRow ? Number(lastRow.lat) : NaN;
  const lng = lastRow ? Number(lastRow.lng) : NaN;
  const accuracyM =
    lastRow && lastRow.accuracy_m !== null && lastRow.accuracy_m !== undefined
      ? Number(lastRow.accuracy_m)
      : null;

  const hasPoint = Number.isFinite(lat) && Number.isFinite(lng) && pointAt !== null;

  const shared = hasPoint ? toSharedLocation({ lat, lng, accuracyM, recordedAt: pointAt }) : null;

  const exact: ExactLocation | null =
    options.includeExact && hasPoint && pointAt !== null
      ? {
          lat,
          lng,
          accuracyM,
          recordedAt: pointAt,
          heading:
            secondsSinceLast !== null &&
            secondsSinceLast < 30 &&
            accuracyM !== null &&
            accuracyM <= 100 &&
            Number(lastRow?.speed_mps) >= 1 &&
            lastRow?.heading_deg != null
              ? Number(lastRow.heading_deg)
              : undefined,
        }
      : null;

  return {
    deliveryId,
    status,
    lastAt: pointAt,
    secondsSinceLast,
    lost: isTrackingLost({ lastAt: pointAt, now }),
    required: DELIVERY_CONFIG.location.requiredDuringMission,
    shared,
    exact,
    label: describeTracking({ status, secondsSinceLast }),
  };
}

/* ─────────────────── Enregistrement d'un point (§15) ────────────────────── */

export async function recordDriverLocation(
  supabase: ServiceClient,
  params: RecordLocationParams,
): Promise<RecordLocationResult> {
  const validation = validateLocationPoint((params.point ?? {}) as Record<string, unknown>);
  if (!validation.ok) {
    throw new HttpError(400, validation.error);
  }

  const { point } = validation;

  const { data, error } = await supabase.rpc("delivery_record_location", {
    p_delivery_id: params.missionId,
    p_driver_id: params.driverId,
    p_lat: point.lat,
    p_lng: point.lng,
    p_accuracy: point.accuracyM,
    p_speed: point.speedMps,
    p_heading: point.headingDeg,
    p_min_interval_seconds: DELIVERY_CONFIG.location.minIntervalSeconds,
    p_max_points: DELIVERY_CONFIG.location.maxPointsPerMission,
    p_log_event: false,
    p_actor_id: params.actorId,
  });

  if (error) {
    console.error("[delivery-api] delivery_record_location:", error.message);
    throw new HttpError(500, "La position n'a pas pu être enregistrée.");
  }

  const row = firstRow(data);
  if (!row) throw new HttpError(500, "La position n'a pas pu être enregistrée.");

  if (row.recorded !== true) {
    const reason = asNullableText(row.reason);
    // Ces motifs ne sont pas des erreurs serveur : le client s'y adapte.
    switch (reason) {
      case "mission_not_found":
        throw new HttpError(404, "Livraison introuvable.");
      case "not_your_mission":
        throw new HttpError(403, "Cette mission n'est pas la vôtre.");
      case "mission_not_active":
        throw new HttpError(409, "La mission n'est plus active : aucun suivi n'est enregistré.");
      case "point_limit_reached":
        throw new HttpError(429, "Limite de points de suivi atteinte pour cette mission.");
      default:
        // « throttled » : un point trop récent existe déjà, ce n'est pas une erreur.
        return { recorded: false, reason, resumed: false };
    }
  }

  return { recorded: true, reason: null, resumed: row.resumed === true };
}

/* ─────────────── Déclaration de localisation indisponible (§16) ─────────── */

export interface LocationUnavailableResult {
  incidentId: string | null;
  blocked: boolean;
}

export async function declareLocationUnavailable(
  supabase: ServiceClient,
  params: { missionId: string; driverId: string; reason: string | null; actorId: string | null },
): Promise<LocationUnavailableResult> {
  const { data, error } = await supabase.rpc("delivery_declare_location_unavailable", {
    p_delivery_id: params.missionId,
    p_driver_id: params.driverId,
    p_reason: params.reason,
    p_actor_id: params.actorId,
  });

  if (error) {
    console.error("[delivery-api] delivery_declare_location_unavailable:", error.message);
    throw new HttpError(500, "La déclaration n'a pas pu être enregistrée.");
  }

  const row = firstRow(data);
  if (!row) throw new HttpError(500, "La déclaration n'a pas abouti.");

  if (row.recorded !== true) {
    const reason = asNullableText(row.reason);
    if (reason === "mission_not_found") throw new HttpError(404, "Livraison introuvable.");
    if (reason === "not_your_mission") throw new HttpError(403, "Cette mission n'est pas la vôtre.");
    throw new HttpError(409, "La mission n'est plus active : la déclaration est sans objet.");
  }

  return {
    incidentId: row.incident_id ? String(row.incident_id) : null,
    blocked: row.blocked === true,
  };
}

/* ────────────── Blocage / déblocage du livreur (§16, §33) ──────────────── */

/**
 * Un livreur dont la localisation est indisponible ne peut pas accepter de
 * nouvelle mission. Contrôle effectué côté serveur, à partir de la base.
 */
export async function assertDriverLocationAvailable(
  supabase: ServiceClient,
  driverId: string,
): Promise<void> {
  const state = await loadDriverLocationState(supabase, driverId);
  if (!state.blocked) return;

  throw new HttpError(
    409,
    "La localisation est requise pour cette mission. Rétablissez la localisation de votre " +
      "appareil, puis réessayez." +
      (state.reason ? ` (motif enregistré : ${state.reason})` : ""),
  );
}

export interface DriverLocationState {
  blocked: boolean;
  since: string | null;
  reason: string | null;
}

export async function loadDriverLocationState(
  supabase: ServiceClient,
  driverId: string,
): Promise<DriverLocationState> {
  const { data, error } = await supabase
    .from("delivery_drivers")
    .select("location_unavailable_at, location_block_reason")
    .eq("id", driverId)
    .maybeSingle();

  assertDbOk(error, "delivery_drivers");
  const row = (data ?? null) as DbRow | null;

  return {
    blocked: Boolean(row && asNullableTimestamp(row.location_unavailable_at)),
    since: asNullableTimestamp(row?.location_unavailable_at),
    reason: asNullableText(row?.location_block_reason),
  };
}

/**
 * Rétablissement du suivi déclaré par l'application livreur.
 *
 * Le point fourni sert UNIQUEMENT à prouver que l'appareil obtient de nouveau
 * une position : il n'est PAS stocké (§15 : aucune position hors mission). Le
 * blocage est levé et la coordonnée est immédiatement oubliée.
 */
export async function clearDriverLocationBlock(
  supabase: ServiceClient,
  params: { driverId: string; point: unknown },
): Promise<DriverLocationState> {
  const validation = validateLocationPoint((params.point ?? {}) as Record<string, unknown>);
  if (!validation.ok) {
    throw new HttpError(400, validation.error);
  }

  const { error } = await supabase
    .from("delivery_drivers")
    .update({ location_unavailable_at: null, location_block_reason: null })
    .eq("id", params.driverId);

  assertDbOk(error, "delivery_drivers");
  return { blocked: false, since: null, reason: null };
}

/** Statut par défaut d'une mission sans aucun point de suivi. */
export const UNKNOWN_LOCATION_STATUS: MissionLocationStatus = MISSION_LOCATION_STATUS.UNKNOWN;
