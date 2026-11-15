/**
 * IBXpress – Livraison : équipe de livraison du vendeur (SERVEUR, §22).
 *
 * Le vendeur gère ses propres livreurs et leur confie ses expéditions.
 * IBXpress n'intervient ni dans leur rémunération ni dans leur recrutement :
 * il conserve le suivi, les codes, les preuves et le journal.
 *
 * Aucun de ces livreurs n'obtient de compte : les étapes sont exécutées par le
 * VENDEUR pour le compte de son équipe, chaque action étant journalisée avec
 * l'identité du livreur concerné (§27).
 */

import { HttpError } from "../http";
import { assertDbOk } from "../supabaseServer";
import { DELIVERY_EVENT_TYPES, DELIVERY_STATUS } from "./constants";
import { applyMissionTransition } from "./missionService";
import { mapDeliveryOrderRow } from "./missionMappers";
import type { ServiceClient } from "./missionService";
import type { DbRow } from "./mappers";
import {
  SELLER_DRIVER_STATUS,
  SELLER_OPERATOR_ACTIONS,
  canAssignSellerDriver,
  isSellerDriverStatus,
  validateSellerDriverInput,
  type SellerDriverStatus,
} from "./sellerDriverPolicy";
import { canTransition } from "./stateMachine";
import type { DeliveryOrder } from "./types";

export interface SellerDriverRecord {
  id: string;
  sellerId: string;
  fullName: string;
  phone: string;
  internalRef: string | null;
  status: SellerDriverStatus;
  notes: string | null;
  createdAt: string;
  updatedAt: string;
}

function asText(value: unknown): string | null {
  return typeof value === "string" && value.length > 0 ? value : null;
}

export function mapSellerDriverRow(row: DbRow): SellerDriverRecord {
  return {
    id: String(row.id),
    sellerId: String(row.seller_id),
    fullName: String(row.full_name ?? ""),
    phone: String(row.phone ?? ""),
    internalRef: asText(row.internal_ref),
    status: isSellerDriverStatus(row.status) ? row.status : SELLER_DRIVER_STATUS.ACTIVE,
    notes: asText(row.notes),
    createdAt: asText(row.created_at) ?? "",
    updatedAt: asText(row.updated_at) ?? "",
  };
}

export async function listSellerDrivers(
  supabase: ServiceClient,
  sellerId: string,
): Promise<SellerDriverRecord[]> {
  const { data, error } = await supabase
    .from("seller_delivery_drivers")
    .select("*")
    .eq("seller_id", sellerId)
    .order("created_at", { ascending: false });

  assertDbOk(error, "seller_delivery_drivers");
  return ((data ?? []) as DbRow[]).map(mapSellerDriverRow);
}

export async function createSellerDriver(
  supabase: ServiceClient,
  params: { sellerId: string; actorId: string; input: Record<string, unknown> },
): Promise<SellerDriverRecord> {
  const validation = validateSellerDriverInput(params.input);
  if (!validation.ok || !validation.value) {
    throw new HttpError(400, validation.errors[0] ?? "Informations du livreur invalides.", {
      errors: validation.errors,
    });
  }

  const { data, error } = await supabase
    .from("seller_delivery_drivers")
    .insert({
      seller_id: params.sellerId,
      full_name: validation.value.fullName,
      phone: validation.value.phone,
      internal_ref: validation.value.internalRef,
      notes: validation.value.notes,
      status: SELLER_DRIVER_STATUS.ACTIVE,
      created_by: params.actorId,
    })
    .select("*")
    .maybeSingle();

  if (error) {
    if (/uq_seller_driver_ref|duplicate/i.test(error.message)) {
      throw new HttpError(409, "Cet identifiant interne est déjà utilisé dans votre équipe.");
    }
    console.error("[delivery-api] seller driver:", error.message);
    throw new HttpError(500, "Le livreur n'a pas pu être ajouté.");
  }
  if (!data) throw new HttpError(500, "Le livreur n'a pas pu être ajouté.");

  return mapSellerDriverRow(data as DbRow);
}

export async function updateSellerDriver(
  supabase: ServiceClient,
  params: {
    sellerId: string;
    driverId: string;
    patch: { fullName?: unknown; phone?: unknown; internalRef?: unknown; notes?: unknown; status?: unknown };
  },
): Promise<SellerDriverRecord> {
  const { data: existing, error: readError } = await supabase
    .from("seller_delivery_drivers")
    .select("*")
    .eq("id", params.driverId)
    .eq("seller_id", params.sellerId)
    .maybeSingle();

  assertDbOk(readError, "seller_delivery_drivers");
  if (!existing) throw new HttpError(404, "Ce livreur n'appartient pas à votre équipe.");

  const current = mapSellerDriverRow(existing as DbRow);

  const merged = {
    fullName: params.patch.fullName ?? current.fullName,
    phone: params.patch.phone ?? current.phone,
    internalRef: params.patch.internalRef ?? current.internalRef,
    notes: params.patch.notes ?? current.notes,
  };

  const validation = validateSellerDriverInput(merged);
  if (!validation.ok || !validation.value) {
    throw new HttpError(400, validation.errors[0] ?? "Informations du livreur invalides.", {
      errors: validation.errors,
    });
  }

  const status =
    params.patch.status === undefined
      ? current.status
      : isSellerDriverStatus(params.patch.status)
        ? params.patch.status
        : null;

  if (status === null) {
    throw new HttpError(400, "Statut de livreur inconnu (active, suspended ou removed).");
  }

  const { data, error } = await supabase
    .from("seller_delivery_drivers")
    .update({
      full_name: validation.value.fullName,
      phone: validation.value.phone,
      internal_ref: validation.value.internalRef,
      notes: validation.value.notes,
      status,
    })
    .eq("id", params.driverId)
    .eq("seller_id", params.sellerId)
    .select("*")
    .maybeSingle();

  assertDbOk(error, "seller_delivery_drivers");
  if (!data) throw new HttpError(500, "La mise à jour du livreur n'a pas abouti.");

  return mapSellerDriverRow(data as DbRow);
}


/* ──────────── Assignation et étapes opérées par le vendeur (§22) ─────────── */

export async function assignMissionToSellerDriver(
  supabase: ServiceClient,
  params: { mission: DeliveryOrder; sellerId: string; sellerDriverId: string; actorId: string },
): Promise<DeliveryOrder> {
  const { data: driverRow, error: driverError } = await supabase
    .from("seller_delivery_drivers")
    .select("id, seller_id, status, full_name")
    .eq("id", params.sellerDriverId)
    .eq("seller_id", params.sellerId)
    .maybeSingle();

  assertDbOk(driverError, "seller_delivery_drivers");
  if (!driverRow) {
    throw new HttpError(404, "Ce livreur n'appartient pas à votre équipe.");
  }

  /*
   * E5 — une expédition « je livre moi-même » ne peut pas recevoir de membre
   * d'équipe : deux exécutants rendraient le suivi et l'audit ambigus.
   */
  if (params.mission.sellerSelfDelivery) {
    throw new HttpError(
      409,
      "Cette expédition est assurée par vous-même. Créez-en une nouvelle pour la confier à votre équipe.",
    );
  }

  const decision = canAssignSellerDriver({
    missionMode: params.mission.mode,
    missionStatus: params.mission.status,
    missionSellerId: params.mission.sellerId,
    sellerId: params.sellerId,
    driverStatus: isSellerDriverStatus(driverRow.status)
      ? driverRow.status
      : SELLER_DRIVER_STATUS.SUSPENDED,
    alreadyDelivered: params.mission.status === DELIVERY_STATUS.DELIVERED,
  });

  if (!decision.allowed) {
    throw new HttpError(409, decision.reason ?? "Assignation impossible.");
  }

  const alreadyAssigned = params.mission.sellerDriverId !== null;
  const target = alreadyAssigned ? params.mission.status : DELIVERY_STATUS.DRIVER_ASSIGNED;

  if (!alreadyAssigned && !canTransition(params.mission.status, target)) {
    throw new HttpError(409, "Cette expédition ne peut pas être confiée maintenant.", {
      status: params.mission.status,
    });
  }

  // Le livreur de vendeur n'utilise jamais la colonne `driver_id` (réseau
  // IBXpress) : les deux réseaux restent strictement séparés.
  const { error: updateError } = await supabase
    .from("delivery_orders")
    .update({
      seller_driver_id: params.sellerDriverId,
      driver_id: null,
      assigned_at: params.mission.assignedAt ?? new Date().toISOString(),
    })
    .eq("id", params.mission.id)
    .eq("seller_id", params.sellerId);
  assertDbOk(updateError, "delivery_orders");

  const nextStatus = alreadyAssigned ? params.mission.status : target;

  const { error: eventError } = await supabase.from("delivery_events").insert({
    delivery_id: params.mission.id,
    order_id: params.mission.orderId,
    event_type: DELIVERY_EVENT_TYPES.DRIVER_ASSIGNED,
    actor_type: "seller",
    actor_id: params.actorId,
    status_from: params.mission.status,
    status_to: nextStatus,
    source: "api",
    metadata: {
      kind: "seller_team",
      sellerDriverId: params.sellerDriverId,
      sellerDriverName: String(driverRow.full_name ?? ""),
      reassigned: alreadyAssigned,
    },
  });
  assertDbErr(eventError);

  const { data: refreshed, error: readError } = await supabase
    .from("delivery_orders")
    .select("*")
    .eq("id", params.mission.id)
    .maybeSingle();
  assertDbOk(readError, "delivery_orders");
  if (!refreshed) throw new HttpError(500, "L'assignation n'a pas abouti.");

  return mapDeliveryOrderRow(refreshed as DbRow);
}

/** Le vendeur exécute une étape pour le compte de son équipe (§22). */
export async function runSellerOperatorAction(
  supabase: ServiceClient,
  params: { mission: DeliveryOrder; sellerId: string; action: string; actorId: string },
): Promise<DeliveryOrder> {
  const definition = SELLER_OPERATOR_ACTIONS[params.action];
  if (!definition) {
    throw new HttpError(400, "Action inconnue pour votre équipe de livraison.");
  }

  if (params.mission.sellerId !== params.sellerId) {
    throw new HttpError(403, "Cette expédition n'est pas la vôtre.");
  }
  if (params.mission.mode !== "seller_driver") {
    throw new HttpError(409, "Cette expédition n'est pas confiée à votre équipe.");
  }

  /*
   * E5 — deux exécutants possibles pour un mode `seller_driver` :
   *   * un MEMBRE D'ÉQUIPE assigné (comportement historique) ;
   *   * le VENDEUR LUI-MÊME (`sellerSelfDelivery`), sans aucun faux membre.
   * Toute autre combinaison est refusée : c'est la garantie qu'on sait toujours
   * qui a conduit le colis.
   */
  const selfDelivery = params.mission.sellerSelfDelivery === true;
  if (!params.mission.sellerDriverId && !selfDelivery) {
    throw new HttpError(
      409,
      "Aucun livreur de votre équipe n'est assigné à cette expédition. Choisissez un membre, ou indiquez que vous livrez vous-même.",
    );
  }
  if (params.mission.sellerDriverId && selfDelivery) {
    throw new HttpError(409, "Cette expédition a déjà un exécutant : un seul est autorisé.");
  }

  if (!definition.from.includes(params.mission.status)) {
    throw new HttpError(
      409,
      `Cette étape n'est pas possible depuis le statut actuel (${params.mission.status}).`,
      { status: params.mission.status, attempted: params.action },
    );
  }
  if (!canTransition(params.mission.status, definition.to as never)) {
    throw new HttpError(409, "Transition refusée par la machine d'état.");
  }

  return applyMissionTransition(supabase, {
    missionId: params.mission.id,
    expectedStatus: params.mission.status,
    newStatus: definition.to as never,
    eventType: DELIVERY_EVENT_TYPES.STATUS_CHANGED,
    actorType: "seller",
    actorId: params.actorId,
    metadata: {
      kind: selfDelivery ? "seller_self" : "seller_team",
      sellerDriverId: params.mission.sellerDriverId,
      operatorAction: params.action,
      operatedBy: selfDelivery ? "seller_self" : "seller",
    },
  });
}

function assertDbErr(error: { message: string } | null): void {
  if (error) {
    console.error("[delivery-api] seller driver event:", error.message);
    throw new HttpError(500, "L'opération n'a pas pu être journalisée.");
  }
}
