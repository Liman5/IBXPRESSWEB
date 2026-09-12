/**
 * IBXpress – Livraison : actions sur une mission (§3, §17, §33).
 *
 * POST { action: "confirm" | "cancel" | "validate_quote", quoteAmount?, reason? }
 *
 * Le rôle de l'appelant est DÉDUIT de la mission (acheteur propriétaire,
 * vendeur propriétaire, administration). La décision finale est prise par la
 * matrice d'autorisations (missionPermissions) puis vérifiée par la machine
 * d'état ; la transition est appliquée de façon atomique avec son événement.
 */

import { handleApiError, jsonError, jsonOk, readJsonBody } from "../../../../../lib/http";
import {
  createServiceClient,
  isAdminUser,
  requireUser,
} from "../../../../../lib/supabaseServer";
import {
  cancelMission,
  confirmMission,
  loadMissionBundle,
  loadMissionEvents,
  loadSellerIdForUser,
  validateMissionQuote,
} from "../../../../../lib/delivery/missionService";
import {
  MISSION_ACTIONS,
  MISSION_ACTORS,
  type MissionActor,
} from "../../../../../lib/delivery/missionPermissions";
import { validateMissionActionInput } from "../../../../../lib/delivery/validation";

export const dynamic = "force-dynamic";

interface RouteContext {
  params: Promise<{ missionId: string }>;
}

export async function POST(request: Request, context: RouteContext): Promise<Response> {
  try {
    const user = await requireUser(request);
    const { missionId } = await context.params;

    const payload = await readJsonBody(request);
    const validation = validateMissionActionInput(payload);
    if (!validation.ok || !validation.value) {
      return jsonError(400, "Action invalide.", validation.errors);
    }
    const { action, quoteAmount, reason } = validation.value;

    const supabase = createServiceClient();
    const bundle = await loadMissionBundle(supabase, missionId);
    if (!bundle) return jsonError(404, "Expédition introuvable.");

    const isAdmin = await isAdminUser(request);
    const sellerId = await loadSellerIdForUser(supabase, user.id);

    let actorType: MissionActor | null = null;
    if (isAdmin) actorType = MISSION_ACTORS.ADMIN;
    else if (bundle.mission.buyerId === user.id) actorType = MISSION_ACTORS.BUYER;
    else if (sellerId && bundle.mission.sellerId === sellerId) actorType = MISSION_ACTORS.SELLER;

    if (!actorType) {
      return jsonError(403, "Vous ne pouvez pas agir sur cette expédition.");
    }

    let mission;
    if (action === MISSION_ACTIONS.CONFIRM) {
      mission = await confirmMission(supabase, {
        mission: bundle.mission,
        actorType,
        actorId: user.id,
      });
    } else if (action === MISSION_ACTIONS.CANCEL) {
      mission = await cancelMission(supabase, {
        mission: bundle.mission,
        actorType,
        actorId: user.id,
        reason,
      });
    } else if (action === MISSION_ACTIONS.VALIDATE_QUOTE) {
      if (quoteAmount === null) {
        return jsonError(400, "Montant du devis requis pour valider un tarif de livraison.");
      }
      mission = await validateMissionQuote(supabase, {
        mission: bundle.mission,
        actorType,
        actorId: user.id,
        amount: quoteAmount,
      });
    } else {
      return jsonError(400, "Action inconnue.");
    }

    const events = await loadMissionEvents(supabase, mission.id);
    return jsonOk({ mission, events, actedAs: actorType });
  } catch (error) {
    return handleApiError(error);
  }
}
