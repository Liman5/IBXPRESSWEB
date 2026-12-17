import { notifyEvent } from "../../../../../../lib/notifications/service";
import {loadMissionTracking} from "../../../../../../lib/delivery/locationService";
/**
 * IBXpress – Livraison : progression du livreur (§13, §17, §18).
 *
 * POST { action: ... }
 *  − "en_route"        : accepté → en route vers le vendeur
 *  − "arrived_pickup"  : en route → arrivé chez le vendeur
 *  − "in_transit"      : colis récupéré → en transit
 *  − "arrived_delivery": en transit → arrivé chez le client
 *
 * Aucune de ces étapes ne remplace un code : la collecte exige le code du
 * vendeur (§13) et la remise du colis exige le code du client (§18). Toute
 * transition non prévue ici est refusée par la machine d'état.
 */

import { handleApiError, jsonError, jsonOk, readJsonBody } from "../../../../../../lib/http";
import { createServiceClient, requireDriver } from "../../../../../../lib/supabaseServer";
import { DELIVERY_EVENT_TYPES, DELIVERY_STATUS, type DeliveryStatus } from "../../../../../../lib/delivery/constants";
import { applyMissionTransition, loadMission } from "../../../../../../lib/delivery/missionService";
import { canTransition } from "../../../../../../lib/delivery/stateMachine";

export const dynamic = "force-dynamic";

interface RouteContext {
  params: Promise<{ missionId: string }>;
}

const PROGRESS_ACTIONS: Record<string, { to: DeliveryStatus; event: string; from: DeliveryStatus[] }> = {
  en_route: {
    to: DELIVERY_STATUS.DRIVER_EN_ROUTE_TO_PICKUP,
    event: DELIVERY_EVENT_TYPES.DRIVER_EN_ROUTE,
    from: [DELIVERY_STATUS.DRIVER_ACCEPTED],
  },
  arrived_pickup: {
    to: DELIVERY_STATUS.DRIVER_ARRIVED_PICKUP,
    event: DELIVERY_EVENT_TYPES.DRIVER_ARRIVED_PICKUP,
    from: [DELIVERY_STATUS.DRIVER_EN_ROUTE_TO_PICKUP, DELIVERY_STATUS.DRIVER_ACCEPTED],
  },
  in_transit: {
    to: DELIVERY_STATUS.IN_TRANSIT,
    event: DELIVERY_EVENT_TYPES.DRIVER_EN_ROUTE,
    from: [DELIVERY_STATUS.PICKED_UP],
  },
  arrived_delivery: {
    to: DELIVERY_STATUS.DRIVER_ARRIVED_DELIVERY,
    event: DELIVERY_EVENT_TYPES.DRIVER_ARRIVED_DELIVERY,
    from: [DELIVERY_STATUS.IN_TRANSIT, DELIVERY_STATUS.PICKED_UP],
  },
};

export async function POST(request: Request, context: RouteContext): Promise<Response> {
  try {
    const { driverId, user } = await requireDriver(request);
    const { missionId } = await context.params;

    const payload = await readJsonBody(request);
    const action = typeof payload.action === "string" ? payload.action : "";
    const definition = PROGRESS_ACTIONS[action];

    if (!definition) {
      return jsonError(
        400,
        "Action inconnue : utilisez « en_route », « arrived_pickup », « in_transit » ou « arrived_delivery ».",
      );
    }

    const supabase = createServiceClient();
    const mission = await loadMission(supabase, missionId);
    if (!mission) return jsonError(404, "Livraison introuvable.");
    if (mission.driverId !== driverId) {
      return jsonError(403, "Cette mission n'est pas la vôtre.");
    }

    if (mission.status === definition.to) return jsonOk({ mission, actedAs: "driver" });
    if (!definition.from.includes(mission.status) || !canTransition(mission.status, definition.to)) {
      return jsonError(
        409,
        `Cette étape n'est pas possible depuis le statut actuel (${mission.status}).`,
        { status: mission.status, attempted: action },
      );
    }

    if(action==="en_route"||action==="in_transit"||mission.status==="driver_accepted"){
      const live=await loadMissionTracking(supabase,missionId,{includeExact:true});
      if(live.status!=="active"||live.secondsSinceLast==null||live.secondsSinceLast>30||live.exact?.accuracyM==null||live.exact.accuracyM>100)
        return jsonError(409,"Position récente et précise requise. Activez le GPS puis réessayez. En cas de panne, signalez un incident.");
    }
    const updated = await applyMissionTransition(supabase, {
      missionId: mission.id,
      expectedStatus: mission.status,
      newStatus: definition.to,
      eventType: definition.event,
      actorType: "driver",
      actorId: user.id,
      metadata: { driverId, action },
    });

    if(action==="arrived_pickup"||action==="arrived_delivery"){
 const pickup=action==="arrived_pickup";
 const recipient=pickup?(await supabase.from("seller_profiles").select("user_id").eq("id",mission.sellerId).maybeSingle()).data?.user_id:mission.buyerId;
 if(recipient)await notifyEvent(supabase,{
 eventKey:pickup?"delivery.seller_handoff":"delivery.buyer_handoff",
 recipients:[{userId:recipient,audience:pickup?"seller":"buyer"}],
 params:{missionId,deepLink:(pickup?"/seller-dashboard":"/deliveries")+"?missionId="+missionId},
 }).catch(()=>console.warn("[delivery] Notification d’arrivée indisponible."));
 }
    return jsonOk({ mission: updated, actedAs: "driver" });
  } catch (error) {
    return handleApiError(error);
  }
}
