/**
 * IBXpress – Livraison : libération d'une mission par le livreur (§6, §20.5).
 *
 * POST { reason? }
 *
 * Le livreur affecté renonce à la collecte (empêchement, indisponibilité…).
 * Le serveur :
 *   * vérifie que la mission lui appartient bien (refus 409 sinon) ;
 *   * refuse après collecte (c'est un retour, pas une réattribution) ;
 *   * conserve l'affectation précédente dans `delivery_offers` ;
 *   * remet la mission à disposition des autres livreurs.
 *
 * Aucun paramètre de confiance : le `driverId` vient de la session, jamais du
 * corps de la requête.
 */

import { handleApiError, jsonError, jsonOk, readJsonBody } from "../../../../../../lib/http";
import { createServiceClient, requireDriver } from "../../../../../../lib/supabaseServer";
import { listDriverMissions, releaseDriverMission } from "../../../../../../lib/delivery/driverMissionService";
import { loadMission } from "../../../../../../lib/delivery/missionService";
import {
  canPerformMissionAction,
  MISSION_ACTIONS,
  MISSION_ACTORS,
} from "../../../../../../lib/delivery/missionPermissions";
import { DELIVERY_STATUS } from "../../../../../../lib/delivery/constants";

export const dynamic = "force-dynamic";

interface RouteContext {
  params: Promise<{ missionId: string }>;
}

const UUID_RE = /^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$/;

export async function POST(request: Request, context: RouteContext): Promise<Response> {
  try {
    const { driverId, user } = await requireDriver(request);
    const { missionId } = await context.params;

    if (!UUID_RE.test(missionId)) {
      return jsonError(400, "Identifiant de mission invalide.");
    }

    const supabase = createServiceClient();

    // Contrôle centralisé (§33) : même barrière que la RPC, exprimée en clair
    // pour l'utilisateur. La RPC reste la garantie de dernier recours.
    const mission = await loadMission(supabase, missionId);
    if (!mission) {
      return jsonError(404, "Mission introuvable.");
    }
    if (mission.driverId !== driverId) {
      return jsonError(403, "Cette mission est affectée à un autre livreur.");
    }

    const decision = canPerformMissionAction(MISSION_ACTORS.DRIVER, MISSION_ACTIONS.RELEASE, {
      status: mission.status,
      requiresQuote: mission.pricing.requiresQuote,
      deliveryFee: mission.pricing.deliveryFee,
      targetStatus: DELIVERY_STATUS.REASSIGNMENT_REQUIRED,
    });
    if (!decision.allowed) {
      return jsonError(409, decision.reason ?? "Libération impossible pour cette mission.");
    }

    let reason: string | null = null;
    try {
      const payload = await readJsonBody(request);
      if (typeof payload.reason === "string" && payload.reason.trim().length > 0) {
        reason = payload.reason.trim().slice(0, 500);
      }
    } catch {
      // Corps facultatif : la libération reste possible sans motif.
      reason = null;
    }

    const result = await releaseDriverMission(supabase, {
      missionId,
      driverId,
      actorId: user.id,
      reason,
    });

    const refreshed = await listDriverMissions(supabase, driverId);

    return jsonOk({
      mission: result.requeued ?? result.released,
      requeued: result.requeued !== null,
      /**
       * Non nul si la mission est restée coincée en `reassignment_required`
       * (hors du pool, donc invisible des livreurs). L'interface doit le dire
       * à l'utilisateur : c'est le seul signe d'une panne de re-diffusion.
       */
      requeueWarning: result.requeueWarning,
      active: refreshed.active,
      available: refreshed.available,
    });
  } catch (error) {
    return handleApiError(error);
  }
}
