/**
 * IBXpress – Livraison : points relais (SERVEUR, §32).
 *
 * Le retrait d'un colis en point relais utilise le CODE DE LIVRAISON de
 * l'acheteur (§18) : aucun second système de code n'est introduit.
 */

import { HttpError } from "../http";
import { assertDbOk } from "../supabaseServer";
import { DELIVERY_EVENT_TYPES } from "./constants";
import { mapDeliveryOrderRow } from "./missionMappers";
import {
  PICKUP_POINT_STATUS,
  canAssignRelayPoint,
  isPickupPointStatus,
  validatePickupPointInput,
  type PickupPointStatus,
} from "./pickupPointPolicy";
import type { ServiceClient } from "./missionService";
import type { DbRow } from "./mappers";
import type { DeliveryOrder } from "./types";

export interface PickupPointRecord {
  code: string;
  name: string;
  address: string;
  city: string | null;
  countryCode: string;
  lat: number | null;
  lng: number | null;
  phone: string | null;
  openingHours: Record<string, unknown>;
  capacity: number | null;
  status: PickupPointStatus;
  notes: string | null;
  createdAt: string;
  updatedAt: string;
}

function asText(value: unknown): string | null {
  return typeof value === "string" && value.length > 0 ? value : null;
}

function asNumber(value: unknown): number | null {
  if (value === null || value === undefined || value === "") return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

export function mapPickupPointRow(row: DbRow): PickupPointRecord {
  return {
    code: String(row.code),
    name: String(row.name ?? ""),
    address: String(row.address ?? ""),
    city: asText(row.city),
    countryCode: asText(row.country_code) ?? "TG",
    lat: asNumber(row.lat),
    lng: asNumber(row.lng),
    phone: asText(row.phone),
    openingHours:
      row.opening_hours && typeof row.opening_hours === "object"
        ? (row.opening_hours as Record<string, unknown>)
        : {},
    capacity: asNumber(row.capacity),
    status: isPickupPointStatus(row.status) ? row.status : PICKUP_POINT_STATUS.ACTIVE,
    notes: asText(row.notes),
    createdAt: asText(row.created_at) ?? "",
    updatedAt: asText(row.updated_at) ?? "",
  };
}

export async function listPickupPoints(
  supabase: ServiceClient,
  options: { activeOnly?: boolean } = {},
): Promise<PickupPointRecord[]> {
  let query = supabase.from("pickup_points").select("*").order("name", { ascending: true });
  if (options.activeOnly) query = query.eq("status", PICKUP_POINT_STATUS.ACTIVE);

  const { data, error } = await query;
  assertDbOk(error, "pickup_points");
  return ((data ?? []) as DbRow[]).map(mapPickupPointRow);
}

export async function upsertPickupPoint(
  supabase: ServiceClient,
  raw: Record<string, unknown>,
): Promise<PickupPointRecord> {
  const validation = validatePickupPointInput(raw);
  if (!validation.ok || !validation.value) {
    throw new HttpError(400, validation.errors[0] ?? "Point relais invalide.", {
      errors: validation.errors,
    });
  }

  const status = isPickupPointStatus(raw.status) ? raw.status : PICKUP_POINT_STATUS.ACTIVE;
  const value = validation.value;

  const { data, error } = await supabase
    .from("pickup_points")
    .upsert(
      {
        code: value.code,
        name: value.name,
        address: value.address,
        city: value.city,
        country_code: value.countryCode,
        lat: value.lat,
        lng: value.lng,
        phone: value.phone,
        capacity: value.capacity,
        notes: value.notes,
        status,
        opening_hours:
          raw.openingHours && typeof raw.openingHours === "object" ? raw.openingHours : {},
      },
      { onConflict: "code" },
    )
    .select("*")
    .maybeSingle();

  assertDbOk(error, "pickup_points");
  if (!data) throw new HttpError(500, "Le point relais n'a pas pu être enregistré.");
  return mapPickupPointRow(data as DbRow);
}

/** Rattache un point relais à une expédition (vendeur ou IBXpress, §32). */
export async function assignRelayPoint(
  supabase: ServiceClient,
  params: { mission: DeliveryOrder; pointCode: string; actorId: string; actorType: string },
): Promise<DeliveryOrder> {
  const { data: pointRow, error: pointError } = await supabase
    .from("pickup_points")
    .select("*")
    .eq("code", params.pointCode)
    .maybeSingle();

  assertDbOk(pointError, "pickup_points");
  if (!pointRow) throw new HttpError(404, "Point relais introuvable.");

  const point = mapPickupPointRow(pointRow as DbRow);

  const decision = canAssignRelayPoint({
    missionMode: params.mission.mode,
    missionStatus: params.mission.status,
    pointStatus: point.status,
    alreadyDelivered: params.mission.status === "delivered",
  });

  if (!decision.allowed) {
    throw new HttpError(409, decision.reason ?? "Rattachement impossible.");
  }

  const { data, error } = await supabase
    .from("delivery_orders")
    .update({ relay_point_id: point.code })
    .eq("id", params.mission.id)
    .select("*")
    .maybeSingle();

  assertDbOk(error, "delivery_orders");
  if (!data) throw new HttpError(500, "Le rattachement n'a pas abouti.");

  const { error: eventError } = await supabase.from("delivery_events").insert({
    delivery_id: params.mission.id,
    order_id: params.mission.orderId,
    event_type: DELIVERY_EVENT_TYPES.STATUS_CHANGED,
    actor_type: params.actorType,
    actor_id: params.actorId,
    status_from: params.mission.status,
    status_to: params.mission.status,
    source: "api",
    metadata: { kind: "relay_point", pointCode: point.code, pointName: point.name },
  });

  if (eventError) {
    console.error("[delivery-api] relay event:", eventError.message);
  }

  return mapDeliveryOrderRow(data as DbRow);
}
