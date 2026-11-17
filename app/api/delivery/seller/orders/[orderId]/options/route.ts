/**
 * IBXpress – Livraison : prix de chaque mode pour UNE commande du vendeur.
 *
 * GET /api/delivery/seller/orders/{orderId}/options
 *   → { orderId, currency, productAmount, clientMode, paid, prices[], locked }
 *
 * Le vendeur ne saisit plus aucun prix : le serveur calcule, pour CHAQUE mode,
 * le tarif de SA grille (`delivery_rates`), avec le même service que le panier
 * (`listDeliveryOptions`). `priceKind: "quote"` = aucun tarif applicable :
 * « frais de livraison à définir dans le chat ».
 *
 * Autorisation par objet : la commande doit contenir au moins un article du
 * vendeur connecté. Aucun identifiant de vendeur n'est accepté depuis la requête.
 */

import { handleApiError, jsonError, jsonOk } from "../../../../../../lib/http";
import { createServiceClient, requireSeller } from "../../../../../../lib/supabaseServer";
import { getSellerOrderPricing } from "../../../../../../lib/delivery/sellerOrderPricingService";

export const dynamic = "force-dynamic";

const UUID_RE =
  /^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$/;

interface RouteContext {
  params: Promise<{ orderId: string }>;
}

export async function GET(request: Request, context: RouteContext): Promise<Response> {
  try {
    const { sellerId } = await requireSeller(request);
    const { orderId } = await context.params;

    if (!UUID_RE.test(orderId)) return jsonError(400, "Commande invalide.");

    const supabase = createServiceClient();
    const pricing = await getSellerOrderPricing(supabase, sellerId, orderId);
    return jsonOk(pricing);
  } catch (error) {
    return handleApiError(error);
  }
}
