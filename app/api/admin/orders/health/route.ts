/**
 * IBXpress – Administration : COMMANDES À VÉRIFIER (E8).
 *
 * GET /api/admin/orders/health
 *   → commandes présentant au moins un problème (aucune réception enregistrée,
 *     total incohérent, devis jamais chiffré, expédition manquante ou bloquée,
 *     impayée depuis longtemps) + la possibilité — ou non — de les supprimer.
 *
 * Lecture seule : aucune écriture ici. La suppression a sa propre route
 * (`DELETE /api/admin/orders/{orderId}`), qui re-vérifie tout côté serveur.
 */

import { handleApiError, jsonOk } from "../../../../lib/http";
import { createServiceClient, requireAdmin } from "../../../../lib/supabaseServer";
import { listOrderHealthForAdmin } from "../../../../lib/admin/orderHealthService";

export const dynamic = "force-dynamic";

export async function GET(request: Request): Promise<Response> {
  try {
    await requireAdmin(request);
    const supabase = createServiceClient();
    const result = await listOrderHealthForAdmin(supabase);
    return jsonOk(result);
  } catch (error) {
    return handleApiError(error);
  }
}
