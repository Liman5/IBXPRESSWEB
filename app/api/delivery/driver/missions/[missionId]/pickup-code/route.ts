/**
 * IBXpress – Livraison : saisie du code de collecte par le livreur (§13).
 *
 * POST { code: "123456" }
 *
 * Le code est comparé côté serveur (empreinte HMAC) et consommé dans la même
 * transaction que le changement d'état. Le livreur ne peut saisir le code qu'à
 * partir du moment où il est en route vers le vendeur, et un code erroné est
 * comptabilisé (protection contre les tentatives répétées).
 */

import { handleApiError, jsonError, jsonOk, readJsonBody } from "../../../../../../lib/http";
import { createServiceClient, requireDriver } from "../../../../../../lib/supabaseServer";
import { DELIVERY_CONFIG } from "../../../../../../lib/delivery/config";
import { DELIVERY_STATUS, type DeliveryStatus } from "../../../../../../lib/delivery/constants";
import { listDriverMissions } from "../../../../../../lib/delivery/driverMissionService";
import { issuePickupCode, listProofs, verifyPickupCode } from "../../../../../../lib/delivery/pickupService";
import { loadMission, loadMissionEvents } from "../../../../../../lib/delivery/missionService";
import { materializeNotifications } from "../../../../../../lib/delivery/notificationService";

export const dynamic = "force-dynamic";

interface RouteContext {
  params: Promise<{ missionId: string }>;
}

const PICKUP_ALLOWED_STATUSES: readonly DeliveryStatus[] = [
  DELIVERY_STATUS.DRIVER_ARRIVED_PICKUP,
  DELIVERY_STATUS.PICKUP_VERIFICATION,
];

export async function POST(request: Request, context: RouteContext): Promise<Response> {
  try {
    const { driverId, user } = await requireDriver(request);
    const { missionId } = await context.params;

    const payload = await readJsonBody(request);
    const code = typeof payload.code === "string" ? payload.code.trim() : "";
    const expectedLength = DELIVERY_CONFIG.codes.length;

    if (payload.action !== 'request' && !new RegExp(`^[0-9]{${expectedLength}}$`).test(code)) {
      return jsonError(
        400,
        `Saisissez le code à ${expectedLength} chiffres communiqué par le vendeur.`,
      );
    }

    const supabase = createServiceClient();
    const mission = await loadMission(supabase, missionId);
    if (!mission) return jsonError(404, "Livraison introuvable.");
    if (mission.driverId !== driverId) {
      return jsonError(403, "Cette mission n'est pas la vôtre.");
    }
    if (!PICKUP_ALLOWED_STATUSES.includes(mission.status)) {
      return jsonError(409, "Le code de collecte ne peut pas être saisi à cette étape.", {
        status: mission.status,
      });
    }

    if(payload.action==="request"){
      const expected=payload.expected;
      if(expected!=null && (typeof expected!=="number" || !Number.isInteger(expected) || expected<1 || expected>5)) return jsonError(400,"Version invalide.");
      const status=await issuePickupCode(supabase,mission,driverId,user.id,expected??null);
      return jsonOk({status});
    }

    const updated = await verifyPickupCode(supabase, {
      mission,
      driverId,
      driverUserId: user.id,
      code,
    });

    /*
     * NOTIFICATIONS DE COLLECTE : sans cet appel, le vendeur et le client
     * n'apprenaient jamais que le colis était parti (l'événement
     * `PACKAGE_PICKED_UP` était écrit mais jamais transformé en notification).
     * La matérialisation est idempotente : rejouer ne duplique rien.
     */
    try {
      await materializeNotifications(supabase, { deliveryId: mission.id, dispatch: true });
    } catch (notificationError) {
      console.error(
        "[delivery-api] notifications de collecte :",
        notificationError instanceof Error ? notificationError.message : notificationError,
      );
    }

    const [events, proofs, refreshed] = await Promise.all([
      loadMissionEvents(supabase, updated.id),
      listProofs(supabase, updated.id),
      listDriverMissions(supabase, driverId),
    ]);

    return jsonOk({
      mission: updated,
      events,
      proofs,
      active: refreshed.active,
      available: refreshed.available,
    });
  } catch (error) {
    return handleApiError(error);
  }
}
