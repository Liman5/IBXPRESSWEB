/**
 * IBXpress – Livraison : estimation de distance d'une expédition (§4, §7).
 *
 * POST : calcule (ou recalcule) distance + durée via le fournisseur
 *        cartographique configuré, ou une estimation géométrique étiquetée.
 *        Réservé au vendeur propriétaire et à IBXpress.
 *
 * Refusé dès que l'expédition est confirmée : un montant déjà payé par
 * l'acheteur ne doit pas changer à cause d'un nouveau calcul (§7).
 */

import { handleApiError, jsonError, jsonOk } from "../../../../../lib/http";
import {
  createServiceClient,
  isAdminUser,
  requireUser,
} from "../../../../../lib/supabaseServer";
import { estimateMissionDistance } from "../../../../../lib/delivery/distanceService";
import { describeMapsStatus } from "../../../../../lib/delivery/maps";
import { loadMission, loadSellerIdForUser } from "../../../../../lib/delivery/missionService";

export const dynamic = "force-dynamic";

interface RouteContext {
  params: Promise<{ missionId: string }>;
}

export async function POST(request: Request, context: RouteContext): Promise<Response> {
  try {
    const user = await requireUser(request);
    const { missionId } = await context.params;

    const supabase = createServiceClient();

    const mission = await loadMission(supabase, missionId);
    if (!mission) return jsonError(404, "Expédition introuvable.");

    const isAdmin = await isAdminUser(request);
    const sellerId = await loadSellerIdForUser(supabase, user.id);

    if (!isAdmin && (!sellerId || mission.sellerId !== sellerId)) {
      return jsonError(403, "Vous n'êtes pas le vendeur de cette expédition.");
    }

    const outcome = await estimateMissionDistance(supabase, {
      mission,
      actorId: user.id,
      actorType: isAdmin ? "admin" : "seller",
    });

    return jsonOk({ distance: outcome, maps: describeMapsStatus() });
  } catch (error) {
    return handleApiError(error);
  }
}
