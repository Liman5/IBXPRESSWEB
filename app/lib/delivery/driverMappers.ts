/**
 * IBXpress – Livraison : conversion base ⇄ domaine pour les livreurs (§8 à §10).
 *
 * Le `storage_path` des documents n'est JAMAIS renvoyé au client : la
 * consultation passe par une URL signée temporaire générée côté serveur (§33).
 */

import { DRIVER_STATUS, type DriverStatus } from "./constants";
import { isDriverDocumentType } from "./driverDocuments";
import { isDriverStatus } from "./driverWorkflow";
import { asBool, asInt, asNullableString, asNumber, asString, type DbRow } from "./mappers";
import type { DriverDocument, DriverProfile, DriverScoreSummary, DriverVehicle } from "./types";

function asDriverStatus(value: unknown): DriverStatus {
  return isDriverStatus(value) ? value : DRIVER_STATUS.PENDING;
}

function asTimestamp(value: unknown): string | null {
  if (typeof value !== "string" || value.length === 0) return null;
  return value;
}

/* ─────────────────────────────── Profil ────────────────────────────────── */

export function mapDriverRow(row: DbRow): DriverProfile {
  return {
    id: asString(row.id),
    userId: asString(row.user_id),
    status: asDriverStatus(row.status),
    level: asInt(row.level, 1),
    fullName: asString(row.full_name),
    phone: asString(row.phone),
    countryCode: asString(row.country_code, "TG"),
    city: asNullableString(row.city),
    verificationLevel: asInt(row.verification_level, 0),
    isAvailable: asBool(row.is_available, false),
    /**
     * Note moyenne reçue des acheteurs (migration 110). `null` tant qu'aucune
     * note n'existe : on n'affiche jamais « 0/5 » à un nouveau livreur.
     */
    ratingAvg: row.rating_avg === null || row.rating_avg === undefined ? null : Number(row.rating_avg),
    ratingCount: asInt(row.rating_count, 0),
    activeDeliveries: asInt(row.active_deliveries, 0),
    termsAcceptedAt: asTimestamp(row.terms_accepted_at),
    approvedAt: asTimestamp(row.approved_at),
    suspendedAt: asTimestamp(row.suspended_at),
    locationUnavailableAt: asTimestamp(row.location_unavailable_at),
    locationBlockReason: asNullableString(row.location_block_reason),
    reviewNote: asNullableString(row.review_note),
    createdAt: asString(row.created_at),
    updatedAt: asString(row.updated_at),
  };
}

/* ────────────────────────────── Véhicules ──────────────────────────────── */

export function mapDriverVehicleRow(row: DbRow): DriverVehicle {
  return {
    id: asString(row.id),
    driverId: asString(row.driver_id),
    vehicleType: asString(row.vehicle_type),
    brand: asNullableString(row.brand),
    model: asNullableString(row.model),
    plateNumber: asNullableString(row.plate_number),
    capacityWeightKg: asNumber(row.capacity_weight_kg),
    capacityVolumeM3: asNumber(row.capacity_volume_m3),
    isActive: asBool(row.is_active, true),
  };
}

export function toVehicleRow(vehicle: DriverVehicle, driverId: string): DbRow {
  return {
    driver_id: driverId,
    vehicle_type: vehicle.vehicleType,
    brand: vehicle.brand ?? null,
    model: vehicle.model ?? null,
    plate_number: vehicle.plateNumber ?? null,
    capacity_weight_kg: vehicle.capacityWeightKg ?? null,
    capacity_volume_m3: vehicle.capacityVolumeM3 ?? null,
    is_active: vehicle.isActive,
  };
}

/* ────────────────────────────── Documents ──────────────────────────────── */

/** `includeStoragePath` réservé à l'usage serveur (jamais d'exposition client). */
export function mapDriverDocumentRow(row: DbRow, includeStoragePath = false): DriverDocument {
  const docType = asString(row.doc_type);
  return {
    id: asString(row.id),
    driverId: asString(row.driver_id),
    docType: isDriverDocumentType(docType) ? docType : docType,
    status: asString(row.status, "pending"),
    expiresAt: asTimestamp(row.expires_at),
    reviewNote: asNullableString(row.review_note),
    reviewedAt: asTimestamp(row.reviewed_at),
    createdAt: asString(row.created_at),
    ...(includeStoragePath ? { storagePath: asString(row.storage_path) } : {}),
  };
}

export function toDriverDocumentRow(input: {
  driverId: string;
  docType: string;
  storagePath: string;
  bucket: string;
  expiresAt: string | null;
}): DbRow {
  return {
    driver_id: input.driverId,
    doc_type: input.docType,
    storage_path: input.storagePath,
    storage_bucket: input.bucket,
    expires_at: input.expiresAt,
    status: "pending",
    reviewed_by: null,
    reviewed_at: null,
    review_note: null,
  };
}

/* ─────────────────────────────── Score ─────────────────────────────────── */

export function mapDriverScoreRow(
  row: DbRow | null,
  memberSinceFallback: string,
): DriverScoreSummary {
  const source = row ?? {};
  return {
    deliveriesCompleted: asInt(source.deliveries_completed, 0),
    deliveriesCancelled: asInt(source.deliveries_cancelled, 0),
    deliveriesFailed: asInt(source.deliveries_failed, 0),
    deliveriesDelayed: asInt(source.deliveries_delayed, 0),
    incidentsCount: asInt(source.incidents_count, 0),
    suspensionsCount: asInt(source.suspensions_count, 0),
    rating: asNumber(source.rating) ?? 0,
    acceptanceRate: asNumber(source.acceptance_rate) ?? 0,
    successRate: asNumber(source.success_rate) ?? 0,
    score: asNumber(source.score) ?? 0,
    memberSince: asTimestamp(source.member_since) ?? memberSinceFallback,
  };
}
