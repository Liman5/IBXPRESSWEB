/**
 * IBXpress – Live shopping : detail public d'un live.
 *
 * GET /api/live/{liveId}
 * Le PRIX et le STOCK du produit en vedette sont relus en base a chaque appel :
 * une promotion ou une rupture de stock s'affiche donc immediatement, sans
 * jamais faire confiance a une valeur mise en cache dans le navigateur.
 */

import { handleApiError, jsonError, jsonOk } from "../../../lib/http";
import { createServiceClient } from "../../../lib/supabaseServer";
import { isUuid } from "../../../lib/live/policy";
import { getLiveDetail } from "../../../lib/live/service";

export const dynamic = "force-dynamic";

interface RouteContext {
  params: Promise<{ liveId: string }>;
}

export async function GET(_request: Request, context: RouteContext): Promise<Response> {
  try {
    const { liveId } = await context.params;
    if (!isUuid(liveId)) return jsonError(400, "Identifiant de live invalide.");

    const supabase = createServiceClient();
    /*
     * IMPORTANT : on renvoie le détail COMPLET (`live`, `product`, `media`).
     * Une version précédente ne renvoyait que `{ live, product }`, ce qui
     * supprimait `media` (photos + clip) : la galerie n'avait qu'une image et le
     * vendeur lisait « aucune vidéo sur ce produit » alors que la vidéo existait
     * en base. On ne déstructure donc plus le résultat.
     */
    return jsonOk(await getLiveDetail(supabase, liveId));
  } catch (error) {
    return handleApiError(error);
  }
}

export const runtime = "nodejs";
