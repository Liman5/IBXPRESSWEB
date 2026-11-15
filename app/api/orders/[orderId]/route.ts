/**
 * IBXpress – Commande : détail (§20, §33).
 *
 * Accessible à l'acheteur propriétaire, aux vendeurs ayant des articles dans la
 * commande et à l'administration. Le contrôle est fait à partir de l'identité de
 * l'appelant, jamais d'un paramètre de requête.
 */

import { handleApiError, jsonError, jsonOk } from "../../../lib/http";
import { createServiceClient, isAdminUser, requireUser } from "../../../lib/supabaseServer";
import { loadOrderBundle } from "../../../lib/orders/orderService";
import { loadSellerIdForUser } from "../../../lib/delivery/missionService";

export const dynamic = "force-dynamic";

interface RouteContext {
  params: Promise<{ orderId: string }>;
}

const UUID_RE = /^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$/;

export async function GET(request: Request, context: RouteContext): Promise<Response> {
  try {
    const user = await requireUser(request);
    const { orderId } = await context.params;

    if (!UUID_RE.test(orderId)) {
      return jsonError(400, "Identifiant de commande invalide.");
    }

    const supabase = createServiceClient();
    const bundle = await loadOrderBundle(supabase, orderId);
    if (!bundle) return jsonError(404, "Commande introuvable.");

    const order = bundle.order;

    const isBuyer = order.userId === user.id;
    const isAdmin = await isAdminUser(request);
    const sellerId = await loadSellerIdForUser(supabase, user.id);
    const isSeller = sellerId !== null && order.items.some((item) => item.sellerId === sellerId);

    if (!isBuyer && !isAdmin && !isSeller) {
      return jsonError(403, "Vous n'avez pas accès à cette commande.");
    }

    return jsonOk({
      order,
      /* E7 — récapitulatif commun web/mobile (calculé côté serveur). */
      summary: bundle.summary,
      viewerRole: isAdmin ? "admin" : isBuyer ? "buyer" : "seller",
    });
  } catch (error) {
    return handleApiError(error);
  }
}
