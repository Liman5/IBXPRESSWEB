/**
 * IBXpress – Coupons du live : liste du vendeur propriétaire.
 *
 * GET /api/live/{liveId}/coupons/mine : tous les coupons du live + compteurs.
 */

import { handleApiError, jsonError, jsonOk } from "../../../../../lib/http";
import { createServiceClient, requireUser } from "../../../../../lib/supabaseServer";
import { isUuid } from "../../../../../lib/live/policy";
import { listLiveCoupons } from "../../../../../lib/live/coupons";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

interface RouteContext {
  params: Promise<{ liveId: string }>;
}

export async function GET(request: Request, context: RouteContext): Promise<Response> {
  try {
    const { liveId } = await context.params;
    if (!isUuid(liveId)) return jsonError(400, "Identifiant de live invalide.");

    const user = await requireUser(request);
    const supabase = createServiceClient();
    const coupons = await listLiveCoupons(supabase, liveId, user.id);
    return jsonOk({ coupons });
  } catch (error) {
    return handleApiError(error);
  }
}
