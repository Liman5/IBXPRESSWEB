/**
 * IBXpress – Livraison : APERÇU d'une mission non acceptée, côté LIVREUR.
 *
 * POST /api/delivery/driver/missions/{missionId}/preview   { lat?, lng? }
 *
 * Renvoie le trajet et les DISTANCES (livreur → vendeur, livreur → client,
 * vendeur → client) avec des coordonnées ARRONDIES : avant l'acceptation, aucune
 * position exacte ni contact n'est transmis (le détail complet reste servi par
 * `GET /api/delivery/missions/{id}`, réservé au livreur attribué).
 *
 * `driverId` vient de la session : aucun identifiant n'est accepté du client.
 */

import { handleApiError, jsonError, jsonOk, readJsonBody } from "../../../../../../lib/http";
import { createServiceClient, requireDriver } from "../../../../../../lib/supabaseServer";
import { loadDriverMissionPreview } from "../../../../../../lib/delivery/driverMissionService";
import { toOptionalNumber } from "../../../../../../lib/delivery/locationPolicy";

export const dynamic = "force-dynamic";

interface RouteContext {
  params: Promise<{ missionId: string }>;
}

export async function POST(request: Request, context: RouteContext): Promise<Response> {
  try {
    const { driverId } = await requireDriver(request);
    const { missionId } = await context.params;
    const supabase = createServiceClient();

    const payload = await readJsonBody(request);
    const lat = toOptionalNumber(payload.lat);
    const lng = toOptionalNumber(payload.lng);

    if (lat !== null && (lat < -90 || lat > 90)) {
      return jsonError(400, "Latitude hors bornes (-90 à 90).");
    }
    if (lng !== null && (lng < -180 || lng > 180)) {
      return jsonError(400, "Longitude hors bornes (-180 à 180).");
    }

    const preview = await loadDriverMissionPreview(supabase, {
      driverId,
      missionId,
      // Position facultative : sans elle, seules les distances vendeur → client
      // sont connues (aucune distance inventée).
      driverPosition: lat !== null && lng !== null ? { lat, lng } : null,
    });

    return jsonOk({ preview });
  } catch (error) {
    return handleApiError(error);
  }
}
