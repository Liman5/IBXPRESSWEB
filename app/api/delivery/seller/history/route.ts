/**
 * IBXpress – Livraison : HISTORIQUE des expéditions du vendeur connecté.
 *
 * GET /api/delivery/seller/history
 *
 * Renvoie les expéditions TERMINÉES (livrées, annulées, retournées, échouées) :
 * elles ne disparaissent plus de l'espace vendeur. `sellerId` vient de la
 * session, jamais de la requête.
 */

import { handleApiError, jsonOk } from "../../../../lib/http";
import { createServiceClient, requireSeller } from "../../../../lib/supabaseServer";
import { listSellerDeliveryHistory } from "../../../../lib/delivery/sellerHistoryService";

export const dynamic = "force-dynamic";

export async function GET(request: Request): Promise<Response> {
  try {
    const { sellerId } = await requireSeller(request);
    const supabase = createServiceClient();

    const history = await listSellerDeliveryHistory(supabase, sellerId);
    return jsonOk({ history });
  } catch (error) {
    return handleApiError(error);
  }
}
