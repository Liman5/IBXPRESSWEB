/**
 * IBXpress – Livraison : confier une expédition à son équipe (§22).
 *
 * POST { intent: "assign", sellerDriverId }  → assigne (ou réassigne) un livreur
 * POST { intent: "operate", action }         → le vendeur exécute une étape
 *      action ∈ accept | en_route | arrived_pickup | in_transit | arrived_delivery
 *
 * Le vendeur ne peut agir ni sur les codes (le client et le vendeur les
 * détiennent), ni à la place d'un livreur IBXpress : ces routes ne concernent
 * que le mode `seller_driver` de SES expéditions. Le serveur revérifie le
 * propriétaire, le mode, le statut et l'appartenance du livreur.
 */

import { handleApiError, jsonError, jsonOk, readJsonBody } from "../../../../../lib/http";
import { createServiceClient, requireSeller } from "../../../../../lib/supabaseServer";
import { loadMission } from "../../../../../lib/delivery/missionService";
import {
  assignMissionToSellerDriver,
  runSellerOperatorAction,
} from "../../../../../lib/delivery/sellerDriverService";
import { describeOperatorAction } from "../../../../../lib/delivery/sellerDriverPolicy";

export const dynamic = "force-dynamic";

interface RouteContext {
  params: Promise<{ missionId: string }>;
}

const UUID_RE = /^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$/;

export async function POST(request: Request, context: RouteContext): Promise<Response> {
  try {
    const { user, sellerId } = await requireSeller(request);
    const { missionId } = await context.params;

    if (!UUID_RE.test(missionId)) {
      return jsonError(400, "Identifiant de mission invalide.");
    }

    const payload = await readJsonBody(request);
    const intent = typeof payload.intent === "string" ? payload.intent : "";

    const supabase = createServiceClient();
    const mission = await loadMission(supabase, missionId);
    if (!mission) return jsonError(404, "Expédition introuvable.");
    if (mission.sellerId !== sellerId) {
      return jsonError(403, "Cette expédition n'est pas la vôtre.");
    }

    if (intent === "assign") {
      const sellerDriverId = typeof payload.sellerDriverId === "string" ? payload.sellerDriverId : "";
      if (!UUID_RE.test(sellerDriverId)) {
        return jsonError(400, "Identifiant de livreur invalide.");
      }

      const updated = await assignMissionToSellerDriver(supabase, {
        mission,
        sellerId,
        sellerDriverId,
        actorId: user.id,
      });

      return jsonOk({ mission: updated, actedAs: "seller" });
    }

    if (intent === "operate") {
      const action = typeof payload.action === "string" ? payload.action : "";

      const updated = await runSellerOperatorAction(supabase, {
        mission,
        sellerId,
        action,
        actorId: user.id,
      });

      return jsonOk({
        mission: updated,
        actedAs: "seller",
        step: describeOperatorAction(action),
      });
    }

    return jsonError(400, "Précisez « intent » : « assign » ou « operate ».");
  } catch (error) {
    return handleApiError(error);
  }
}
