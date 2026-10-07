/**
 * IBXpress – Livraison : commandes à expédier du vendeur connecté (§6).
 *
 * GET : commandes encore expédiables dont au moins un article appartient au
 *       vendeur, avec l'adresse de livraison de la commande. Le vendeur n'a
 *       ainsi plus à recopier un identifiant de commande ni une adresse — cause
 *       réelle de commandes jamais expédiées, donc invisibles aux livreurs.
 *
 * Le `sellerId` provient de la session : aucun identifiant n'est accepté depuis
 * la requête (§33).
 */

import { handleApiError, jsonOk } from "../../../../lib/http";
import { createServiceClient, requireSeller } from "../../../../lib/supabaseServer";
import { listSellerShippableOrders } from "../../../../lib/delivery/sellerOrderService";

export const dynamic = "force-dynamic";

export async function GET(request: Request): Promise<Response> {
  try {
    const { sellerId } = await requireSeller(request);
    const supabase = createServiceClient();

    const orders = await listSellerShippableOrders(supabase, sellerId);
    return jsonOk({ orders });
  } catch (error) {
    return handleApiError(error);
  }
}
