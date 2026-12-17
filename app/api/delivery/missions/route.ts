/**
 * IBXpress – Livraison : missions / expéditions (§6, §7, §20, §27).
 *
 * GET  : liste des missions accessibles à l'appelant (acheteur ou vendeur,
 *        administration = tout), avec les événements regroupés.
 * POST : création d'une expédition pour UN vendeur d'une commande.
 *
 * Le rôle de l'appelant (acheteur / vendeur / admin) est DÉDUIT du serveur :
 * propriété de la commande pour l'acheteur, propriété des articles pour le
 * vendeur. Le corps de la requête ne peut donc accorder aucun droit.
 */

import { getQueryParam, handleApiError, jsonError, jsonOk, readJsonBody } from "../../../lib/http";
import {
  assertDbOk,
  createServiceClient,
  isAdminUser,
  requireUser,
} from "../../../lib/supabaseServer";
import {
  createMission,
  loadMission,
  loadMissionEvents,
  loadSellerIdForUser,
} from "../../../lib/delivery/missionService";
import { mapDeliveryEventRow, mapDeliveryOrderRow } from "../../../lib/delivery/missionMappers";
import { MISSION_ACTORS, type MissionActor } from "../../../lib/delivery/missionPermissions";
import { validateMissionCreateInput } from "../../../lib/delivery/validation";
import type { DeliveryEvent, DeliveryOrder } from "../../../lib/delivery/types";

export const dynamic = "force-dynamic";

type ServiceClient = ReturnType<typeof createServiceClient>;

/**
 * COMMANDE DÉJÀ PAYÉE = PRIX DE LIVRAISON ACQUIS.
 *
 * Une mission créée AVANT la correction du calcul peut porter
 * `requiresQuote = true` alors que le client a réglé la livraison
 * (`order_deliveries.amount`). L'écran affichait alors « frais à définir dans le
 * chat » et bloquait la confirmation sur une commande DÉJÀ PAYÉE.
 *
 * On aligne donc l'affichage sur l'argent réellement encaissé : le montant payé
 * devient le montant de la mission, et plus aucun devis n'est demandé.
 * Aucune somme n'est déplacée ici : c'est un simple alignement de lecture.
 */
async function alignPaidMissionPricing(
  supabase: ServiceClient,
  missions: DeliveryOrder[],
): Promise<void> {
  const orderIds = [...new Set(missions.map((mission) => mission.orderId).filter(Boolean))];
  if (orderIds.length === 0) return;

  const { data: orderRows, error: ordersError } = await supabase
    .from("orders")
    .select("id, payment_status")
    .in("id", orderIds);
  if (ordersError) return;

  const paidOrderIds = new Set(
    ((orderRows ?? []) as Array<Record<string, unknown>>)
      .filter((row) => String(row.payment_status ?? "") === "paid")
      .map((row) => String(row.id)),
  );
  if (paidOrderIds.size === 0) return;

  const { data: deliveryRows, error: deliveryError } = await supabase
    .from("order_deliveries")
    .select("order_id, amount, currency")
    .in("order_id", [...paidOrderIds]);
  if (deliveryError) return;

  const paidDelivery = new Map<string, { amount: number; currency: string | null }>();
  for (const row of (deliveryRows ?? []) as Array<Record<string, unknown>>) {
    const amount = row.amount === null || row.amount === undefined ? null : Number(row.amount);
    if (amount === null || !Number.isFinite(amount) || amount <= 0) continue;
    paidDelivery.set(String(row.order_id), {
      amount: Math.round(amount * 100) / 100,
      currency: row.currency === null || row.currency === undefined ? null : String(row.currency),
    });
  }

  for (const mission of missions) {
    if (!paidOrderIds.has(mission.orderId)) continue;
    const paid = paidDelivery.get(mission.orderId);
    if (!paid) continue;

    mission.pricing.requiresQuote = false;
    mission.pricing.deliveryFee = paid.amount;
    if (paid.currency) mission.pricing.currency = paid.currency;
  }
}

/** Contexte de l'appelant : qui il est, et de quel côté il agit. */
async function resolveActor(
  supabase: ServiceClient,
  request: Request,
  orderId: string | null,
): Promise<{ userId: string; isAdmin: boolean; actorType: MissionActor }> {
  const user = await requireUser(request);
  const isAdmin = await isAdminUser(request);

  if (isAdmin) return { userId: user.id, isAdmin, actorType: MISSION_ACTORS.ADMIN };

  if (orderId) {
    const { data, error } = await supabase
      .from("orders")
      .select("user_id")
      .eq("id", orderId)
      .maybeSingle();
    assertDbOk(error, "orders");

    if (data && String(data.user_id) === user.id) {
      return { userId: user.id, isAdmin, actorType: MISSION_ACTORS.BUYER };
    }
    // Sinon : la vérification vendeur est faite dans le service (propriété des
    // articles de la commande). Ici on ne fait que désigner le chemin de contrôle.
    return { userId: user.id, isAdmin, actorType: MISSION_ACTORS.SELLER };
  }

  return { userId: user.id, isAdmin, actorType: MISSION_ACTORS.BUYER };
}

export async function GET(request: Request): Promise<Response> {
  try {
    const supabase = createServiceClient();
    const user = await requireUser(request);
    const scope = getQueryParam(request, "scope") ?? "buyer";
    const statusFilter = getQueryParam(request, "status");

    let query = supabase.from("delivery_orders").select("*").limit(100);

    if (scope === "seller") {
      const sellerId = await loadSellerIdForUser(supabase, user.id);
      if (!sellerId) return jsonError(403, "Un compte vendeur est requis pour ce périmètre.");
      query = query.eq("seller_id", sellerId);
    } else if (scope === "all") {
      if (!(await isAdminUser(request))) {
        return jsonError(403, "Périmètre réservé à l'administration IBXpress.");
      }
    } else {
      query = query.eq("buyer_id", user.id);
    }

    if (statusFilter) query = query.eq("status", statusFilter);

    const { data, error } = await query.order("created_at", { ascending: false });
    assertDbOk(error, "delivery_orders");

    const rows = (data ?? []) as Array<Record<string, unknown>>;

    const missions: DeliveryOrder[] = rows.map((row) => mapDeliveryOrderRow(row));
    const ids = missions.map((mission) => mission.id);

    /* Commande déjà payée : le prix de livraison encaissé est la seule vérité. */
    await alignPaidMissionPricing(supabase, missions);

    const eventsByMission = new Map<string, DeliveryEvent[]>();
    if (ids.length > 0) {
      for (const id of ids) {
        eventsByMission.set(id, []);
      }
      let audit = supabase
        .from("delivery_events")
        .select("*")
        .in("delivery_id", ids);
      if(scope==="seller")audit=audit.not("event_type","in","(LOCATION_UPDATED,LOCATION_UNAVAILABLE,LOCATION_REMINDER,LOCATION_PURGED)");
      const eventsRes=await audit.order("created_at",{ascending:true});
      assertDbOk(eventsRes.error, "delivery_events");
      for (const row of (eventsRes.data ?? []) as Array<Record<string, unknown>>) {
        const event = mapDeliveryEventRow(row);
        const list = eventsByMission.get(event.deliveryId);
        if (list) list.push(event);
      }
    }

    return jsonOk({
      missions: missions.map((mission) => ({
        mission,
        events: eventsByMission.get(mission.id) ?? [],
      })),
    });
  } catch (error) {
    return handleApiError(error);
  }
}

export async function POST(request: Request): Promise<Response> {
  try {
    const payload = await readJsonBody(request);
    const validation = validateMissionCreateInput(payload);
    if (!validation.ok || !validation.value) {
      return jsonError(400, "Demande d'expédition invalide.", validation.errors);
    }

    const supabase = createServiceClient();
    const actor = await resolveActor(supabase, request, validation.value.orderId);

    const mission = await createMission(supabase, {
      actorType: actor.actorType,
      actorId: actor.userId,
      isAdmin: actor.isAdmin,
      input: validation.value,
    });

    const events = await loadMissionEvents(supabase, mission.id);
    const reloaded = (await loadMission(supabase, mission.id)) ?? mission;

    return jsonOk({ mission: reloaded, events }, 201);
  } catch (error) {
    return handleApiError(error);
  }
}
