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
    const { live, product } = await getLiveDetail(supabase, liveId);

    return jsonOk({ live, product });
  } catch (error) {
    return handleApiError(error);
  }
}

export const runtime = "nodejs";
