/**
 * IBXpress – Livraison : rattachement d'un point relais (§32).
 *
 * POST { pointCode } — réservé au vendeur propriétaire et à IBXpress.
 * Le retrait se fera avec le CODE DE LIVRAISON de l'acheteur (§18).
 */

import { handleApiError, jsonError, jsonOk, readJsonBody } from "../../../../../lib/http";
import {
  createServiceClient,
  isAdminUser,
  requireUser,
} from "../../../../../lib/supabaseServer";
import { loadMission, loadSellerIdForUser } from "../../../../../lib/delivery/missionService";
import { assignRelayPoint } from "../../../../../lib/delivery/pickupPointService";

export const dynamic = "force-dynamic";

interface RouteContext {
  params: Promise<{ missionId: string }>;
}

export async function POST(request: Request, context: RouteContext): Promise<Response> {
  try {
    const user = await requireUser(request);
    const { missionId } = await context.params;
    const payload = await readJsonBody(request);

    const supabase = createServiceClient();
    const mission = await loadMission(supabase, missionId);
    if (!mission) return jsonError(404, "Expédition introuvable.");

    const isAdmin = await isAdminUser(request);
    const sellerId = await loadSellerIdForUser(supabase, user.id);

    if (!isAdmin && (!sellerId || mission.sellerId !== sellerId)) {
      return jsonError(403, "Vous n'êtes pas le vendeur de cette expédition.");
    }

    const pointCode =
      typeof payload.pointCode === "string" && payload.pointCode.trim().length > 0
        ? payload.pointCode.trim().toLowerCase()
        : "";

    if (pointCode.length < 3) {
      return jsonError(400, "Précisez le code du point relais.");
    }

    const updated = await assignRelayPoint(supabase, {
      mission,
      pointCode,
      actorId: user.id,
      actorType: isAdmin ? "admin" : "seller",
    });

    return jsonOk({ mission: updated, actedAs: isAdmin ? "admin" : "seller" });
  } catch (error) {
    return handleApiError(error);
  }
}
