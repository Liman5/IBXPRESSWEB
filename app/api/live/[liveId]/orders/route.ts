/**
 * IBXpress – Commandes passées pendant un live (Phase 5).
 *
 * GET /api/live/{liveId}/orders : commandes rattachées au live + récapitulatif.
 * Réservé au vendeur propriétaire (vérifié côté serveur).
 */

import { handleApiError, jsonError, jsonOk } from "../../../../lib/http";
import { createServiceClient, requireUser } from "../../../../lib/supabaseServer";
import { isUuid } from "../../../../lib/live/policy";
import { listLiveOrders } from "../../../../lib/live/orders";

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
    const result = await listLiveOrders(supabase, { liveId, userId: user.id });
    return jsonOk(result);
  } catch (error) {
    return handleApiError(error);
  }
}
