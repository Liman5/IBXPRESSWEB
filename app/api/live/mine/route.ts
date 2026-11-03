/**
 * IBXpress – Live shopping : mes performances (vendeur connecté).
 *
 * GET /api/live/mine
 * Renvoie la liste des directs du vendeur avec, pour chacun, le pic de
 * spectateurs et les commandes réellement rattachées (aucun chiffre inventé).
 */

import { handleApiError, jsonError, jsonOk } from "../../../lib/http";
import { createServiceClient, getRequestUser } from "../../../lib/supabaseServer";
import { listSellerPerformances } from "../../../lib/live/performances";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function GET(request: Request): Promise<Response> {
  try {
    const user = await getRequestUser(request);
    if (!user) return jsonError(401, "Connectez-vous pour voir vos performances.");

    const supabase = createServiceClient();
    const performances = await listSellerPerformances(supabase, user.id, 20);

    return jsonOk({ performances });
  } catch (error) {
    return handleApiError(error);
  }
}
