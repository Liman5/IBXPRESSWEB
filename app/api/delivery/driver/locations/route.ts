import { notifyEvent } from "../../../../lib/notifications/service";
/**
 * IBXpress – Livraison : enregistrement d'une position de livreur (§15, §33).
 *
 * POST { missionId, lat, lng, accuracy?, speed?, heading? }
 *
 * RÈGLES SERVEUR :
 *  - l'identité du livreur provient de la session (jamais du corps) ;
 *  - la position n'est enregistrée QUE si la mission est active et lui appartient ;
 *  - un intervalle minimal et un plafond de points par mission limitent la collecte ;
 *  - aucune position n'est enregistrée hors mission (§15, §34).
 */

import { handleApiError, jsonError, jsonOk, readJsonBody } from "../../../../lib/http";
import { createServiceClient, requireDriver } from "../../../../lib/supabaseServer";
import {
  loadMissionTracking,
  recordDriverLocation,
} from "../../../../lib/delivery/locationService";

export const dynamic = "force-dynamic";

const UUID_RE = /^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$/;

export async function POST(request: Request): Promise<Response> {
  try {
    const { user, driverId, status } = await requireDriver(request);

    if (status !== "approved") {
      return jsonError(
        403,
        "Votre compte livreur doit être approuvé pour transmettre une position.",
      );
    }

    const payload = await readJsonBody(request);
    const missionId = typeof payload.missionId === "string" ? payload.missionId : "";

    if (!UUID_RE.test(missionId)) {
      return jsonError(400, "Identifiant de mission invalide.");
    }

    const supabase = createServiceClient();

    const result = await recordDriverLocation(supabase, {
      missionId,
      driverId,
      actorId: user.id,
      point: {
        lat: payload.lat,
        lng: payload.lng,
        accuracy: payload.accuracy,
        speed: payload.speed,
        heading: payload.heading,
      },
    });

    if (result.recorded) {
      try {
        const { data } = await supabase.rpc("delivery_approach", {
          p_id: missionId,
          p_driver: driverId,
        });
        if (data?.recipient) {
          const pickup = data.leg === "pickup";
          await notifyEvent(supabase, {
            eventKey: pickup ? "delivery.pickup_approach" : "delivery.driver_nearby",
            recipients: [{ userId: data.recipient, audience: pickup ? "seller" : "buyer" }],
            params: {
              missionId,
              deepLink: (pickup ? "/seller-dashboard" : "/deliveries") + "?missionId=" + missionId,
            },
          });
          if (pickup)
            await notifyEvent(supabase, {
              eventKey: "delivery.pickup_ready",
              recipients: [{ userId: user.id, audience: "driver" }],
              params: { missionId, deepLink: "/driver-dashboard?missionId=" + missionId },
            });
        }
      } catch {
        console.warn("[delivery] Alerte de proximité indisponible");
      }
    }
    // On renvoie le suivi à jour (position ARRONDIE) : le livreur voit
    // exactement ce que l'acheteur verra.
    const tracking = await loadMissionTracking(supabase, missionId, { includeExact: false });

    return jsonOk({
      recorded: result.recorded,
      reason: result.reason,
      resumed: result.resumed,
      tracking: {
        deliveryId: tracking.deliveryId,
        status: tracking.status,
        lastAt: tracking.lastAt,
        secondsSinceLast: tracking.secondsSinceLast,
        lost: tracking.lost,
        required: tracking.required,
        shared: tracking.shared,
        label: tracking.label,
      },
    });
  } catch (error) {
    return handleApiError(error);
  }
}
