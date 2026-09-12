/**
 * IBXpress – Livraison : réponse d'un livreur à une mission (§12, §33).
 *
 * POST { action: "accept" | "decline", reason? }
 *
 * L'acceptation est atomique et revérifiée en base (RPC SQL avec verrou de
 * ligne) : deux livreurs ne peuvent jamais obtenir la même mission, et un
 * livreur suspendu, indisponible ou hors capacité est refusé même s'il a
 * ouvert la mission juste avant.
 */

import { handleApiError, jsonError, jsonOk, readJsonBody } from "../../../../../../lib/http";
import { createServiceClient, requireDriver } from "../../../../../../lib/supabaseServer";
import {
  acceptDriverMission,
  declineDriverMission,
  listDriverMissions,
} from "../../../../../../lib/delivery/driverMissionService";
import { issuePickupCode } from "../../../../../../lib/delivery/pickupService";

export const dynamic = "force-dynamic";

interface RouteContext {
  params: Promise<{ missionId: string }>;
}

const UUID_RE = /^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$/;

export async function POST(request: Request, context: RouteContext): Promise<Response> {
  try {
    const { driverId } = await requireDriver(request);
    const { missionId } = await context.params;

    if (!UUID_RE.test(missionId)) {
      return jsonError(400, "Identifiant de mission invalide.");
    }

    const payload = await readJsonBody(request);
    const action = typeof payload.action === "string" ? payload.action : "";
    const reason =
      typeof payload.reason === "string" && payload.reason.trim().length > 0
        ? payload.reason.trim().slice(0, 500)
        : null;

    if (action !== "accept" && action !== "decline") {
      return jsonError(400, "Action inconnue : utilisez « accept » ou « decline ».");
    }

    const supabase = createServiceClient();

    const mission =
      action === "accept"
        ? await acceptDriverMission(supabase, { missionId, driverId })
        : await declineDriverMission(supabase, { missionId, driverId, reason });

    // §13 : dès qu'un livreur a accepté, le vendeur doit pouvoir dicter le code
    // de collecte. L'échec de génération n'annule pas l'acceptation.
    let codeWarning: string | null = null;
    if (action === "accept") {
      try {
        await issuePickupCode(supabase, { mission, actorId: null, reissue: false });
      } catch (codeError) {
        codeWarning =
          codeError instanceof Error
            ? codeError.message
            : "Le code de collecte n'a pas pu être généré.";
        console.error("[delivery-api] pickup code:", codeWarning);
      }
    }

    // On renvoie la liste à jour : le livreur voit immédiatement l'effet.
    const refreshed = await listDriverMissions(supabase, driverId);

    return jsonOk({
      mission,
      active: refreshed.active,
      available: refreshed.available,
      actedAs: "driver",
      codeWarning,
    });
  } catch (error) {
    return handleApiError(error);
  }
}
