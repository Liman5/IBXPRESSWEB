/**
 * IBXpress – Livraison : réponse d'un livreur à une mission (§12, §33).
 *
 * POST { action: "accept" | "decline", reason?, lat?, lng?, accuracy? }
 *
 * LOCALISATION OBLIGATOIRE (décision produit) : accepter une mission exige une
 * position réelle. Le client transmet donc la position obtenue de l'appareil ;
 * sans elle, l'acceptation est REFUSÉE avec un message explicite. C'est ce qui
 * garantit qu'une course ne démarre jamais sans suivi.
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
import { recordDriverLocation } from "../../../../../../lib/delivery/locationService";
import { validateLocationPoint } from "../../../../../../lib/delivery/locationPolicy";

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

    const payload = await readJsonBody(request);
    const action = typeof payload.action === "string" ? payload.action : "";
    const reason =
      typeof payload.reason === "string" && payload.reason.trim().length > 0
        ? payload.reason.trim().slice(0, 500)
        : null;

    if (action !== "accept" && action !== "decline") {
      return jsonError(400, "Action inconnue : utilisez « accept » ou « decline ».");
    }

    /*
     * LOCALISATION OBLIGATOIRE : aucun point valide, aucune acceptation.
     * Le message dit exactement quoi faire, plutôt que d'échouer plus tard.
     */
    let point: unknown = null;
    if (action === "accept") {
      const validation = validateLocationPoint({
        lat: payload.lat,
        lng: payload.lng,
        accuracy: payload.accuracy,
      });

      if (!validation.ok) {
        return jsonError(
          409,
          "Activez votre localisation avant d'accepter la mission : la course ne peut pas être suivie sans position.",
          { reason: "location_required", detail: validation.error },
        );
      }
      point = validation.point;
    }

    const supabase = createServiceClient();

    const mission =
      action === "accept"
        ? await acceptDriverMission(supabase, { missionId, driverId })
        : await declineDriverMission(supabase, { missionId, driverId, reason });

    // Le point de départ est enregistré dès l'acceptation (le suivi existe avant
    // même le premier déplacement). Un échec n'annule pas l'acceptation.
    if (action === "accept" && point !== null) {
      try {
        await recordDriverLocation(supabase, {
          missionId,
          driverId,
          actorId: user.id,
          point,
        });
      } catch (locationError) {
        console.warn(
          "[delivery-api] position d'acceptation non enregistrée :",
          locationError instanceof Error ? locationError.message : locationError,
        );
      }
    }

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
      history: refreshed.history,
      actedAs: "driver",
      codeWarning,
    });
  } catch (error) {
    return handleApiError(error);
  }
}
