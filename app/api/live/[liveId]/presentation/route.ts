/**
 * IBXpress – Live shopping : fiche produit du live (tailles + étiquettes).
 *
 * POST /api/live/{liveId}/presentation
 *   { sizeGuide: string, labels: string[] }
 *
 * Réservé au vendeur propriétaire. Le serveur borne le texte et refuse toute
 * étiquette hors de la liste fermée, puis diffuse le résultat à toute la salle.
 */

import { handleApiError, jsonError, jsonOk, readJsonBody } from "../../../../lib/http";
import { createServiceClient, requireUser } from "../../../../lib/supabaseServer";
import { isUuid } from "../../../../lib/live/policy";
import { setLivePresentation } from "../../../../lib/live/service";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

interface RouteContext {
  params: Promise<{ liveId: string }>;
}

export async function POST(request: Request, context: RouteContext): Promise<Response> {
  try {
    const { liveId } = await context.params;
    if (!isUuid(liveId)) return jsonError(400, "Identifiant de live invalide.");

    const user = await requireUser(request);
    const payload = await readJsonBody(request);

    const supabase = createServiceClient();
    const presentation = await setLivePresentation(supabase, {
      liveId,
      userId: user.id,
      sizeGuide: payload.sizeGuide,
      labels: payload.labels,
      productImageUrl: payload.productImageUrl,
      clipUrl: payload.clipUrl,
    });

    return jsonOk(presentation);
  } catch (error) {
    return handleApiError(error);
  }
}
