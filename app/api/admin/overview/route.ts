/**
 * IBXpress – Administration : KPI RÉELS de la vue d'ensemble.
 *
 * GET /api/admin/overview
 *   → utilisateurs, vendeurs approuvés, candidatures en attente, produits,
 *     commandes, avis et revenu cumulé des commandes non annulées.
 *
 * L'écran affichait auparavant `MOCK_STATS` (« 12 430 utilisateurs ») alors que
 * la base en contient quelques-uns : ces chiffres sont désormais calculés.
 */

import { handleApiError, jsonOk } from "../../../lib/http";
import { createServiceClient, requireAdmin } from "../../../lib/supabaseServer";
import { loadAdminOverview } from "../../../lib/admin/directory";

export const dynamic = "force-dynamic";

export async function GET(request: Request): Promise<Response> {
  try {
    await requireAdmin(request);
    const supabase = createServiceClient();
    const stats = await loadAdminOverview(supabase);
    return jsonOk(stats);
  } catch (error) {
    return handleApiError(error);
  }
}
