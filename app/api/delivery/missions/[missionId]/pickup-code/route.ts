/**
 * IBXpress – Livraison : code de collecte côté vendeur (§13).
 *
 * GET  : affiche le code (généré à la demande si nécessaire) — réservé au
 *        vendeur propriétaire de la mission et à IBXpress.
 * POST : régénère un code (expiré, verrouillé ou perdu) — même autorisation.
 *
 * Le code n'est JAMAIS renvoyé au livreur ni à l'acheteur : c'est le vendeur
 * qui le communique de vive voix (§13).
 */

import { handleApiError, jsonError, jsonOk } from "../../../../../lib/http";
import {
  createServiceClient,
  isAdminUser,
  requireUser,
} from "../../../../../lib/supabaseServer";
import { loadMission, loadSellerIdForUser } from "../../../../../lib/delivery/missionService";
import { issuePickupCode, loadPickupCode } from "../../../../../lib/delivery/pickupService";

export const dynamic = "force-dynamic";

interface RouteContext {
  params: Promise<{ missionId: string }>;
}

async function assertSellerOrAdmin(
  request: Request,
  missionId: string,
): Promise<{
  supabase: ReturnType<typeof createServiceClient>;
  mission: Awaited<ReturnType<typeof loadMission>>;
  userId: string;
}> {
  const user = await requireUser(request);
  const supabase = createServiceClient();

  const mission = await loadMission(supabase, missionId);
  if (!mission) throw new Error("MISSION_NOT_FOUND");

  const isAdmin = await isAdminUser(request);
  const sellerId = await loadSellerIdForUser(supabase, user.id);

  if (!isAdmin && (!sellerId || mission.sellerId !== sellerId)) {
    throw new Error("NOT_ALLOWED");
  }

  return { supabase, mission, userId: user.id };
}

export async function GET(request: Request, context: RouteContext): Promise<Response> {
  try {
    const { missionId } = await context.params;

    let contextData;
    try {
      contextData = await assertSellerOrAdmin(request, missionId);
    } catch (error) {
      if (error instanceof Error && error.message === "MISSION_NOT_FOUND") {
        return jsonError(404, "Expédition introuvable.");
      }
      if (error instanceof Error && error.message === "NOT_ALLOWED") {
        return jsonError(403, "Vous n'êtes pas le vendeur de cette expédition.");
      }
      throw error;
    }

    const { supabase, mission, userId } = contextData;
    if (!mission) return jsonError(404, "Expédition introuvable.");

    const existing = await loadPickupCode(supabase, mission.id, true);
    if (existing) return jsonOk({ code: existing });

    // §13 : le code est généré dès que la mission est en cours de collecte.
    const created = await issuePickupCode(supabase, {
      mission,
      actorId: userId,
      reissue: false,
    });

    return jsonOk({ code: created });
  } catch (error) {
    return handleApiError(error);
  }
}

export async function POST(request: Request, context: RouteContext): Promise<Response> {
  try {
    const { missionId } = await context.params;

    let contextData;
    try {
      contextData = await assertSellerOrAdmin(request, missionId);
    } catch (error) {
      if (error instanceof Error && error.message === "MISSION_NOT_FOUND") {
        return jsonError(404, "Expédition introuvable.");
      }
      if (error instanceof Error && error.message === "NOT_ALLOWED") {
        return jsonError(403, "Vous n'êtes pas le vendeur de cette expédition.");
      }
      throw error;
    }

    const { supabase, mission } = contextData;
    if (!mission) return jsonError(404, "Expédition introuvable.");

    const user = await requireUser(request);
    const code = await issuePickupCode(supabase, {
      mission,
      actorId: user.id,
      reissue: true,
    });

    return jsonOk({ code });
  } catch (error) {
    return handleApiError(error);
  }
}
