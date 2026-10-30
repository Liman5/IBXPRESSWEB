/**
 * IBXpress – Live shopping : annonce mobile du vendeur.
 *
 * POST /api/live/{liveId}/overlay
 *   { text, x, y, visible }   → publie / déplace l'annonce
 *   { overlay: null }         → retire l'annonce
 *
 * Réservé au VENDEUR PROPRIÉTAIRE du live. La position est RELATIVE (0..1), le
 * serveur la borne, puis diffuse l'annonce à toute la salle.
 */

import { handleApiError, jsonError, jsonOk, readJsonBody } from "../../../../lib/http";
import { createServiceClient, requireUser } from "../../../../lib/supabaseServer";
import { isUuid } from "../../../../lib/live/policy";
import { setLiveOverlay } from "../../../../lib/live/service";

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

    // `{ overlay: null }` retire l'annonce ; `{ overlay: {...} }` la publie ;
    // sinon on accepte directement `{ text, x, y, visible }`.
    const overlay =
      payload.overlay === null ? null : payload.overlay !== undefined ? payload.overlay : payload;

    const supabase = createServiceClient();
    const saved = await setLiveOverlay(supabase, { liveId, userId: user.id, overlay });

    return jsonOk({ overlay: saved });
  } catch (error) {
    return handleApiError(error);
  }
}
