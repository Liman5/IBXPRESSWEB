/**
 * IBXpress – Administration : SUPPRESSION D'UNE COMMANDE INCOMPLÈTE (E8).
 *
 * DELETE /api/admin/orders/{orderId}
 *
 * La suppression est refusée (409) dès qu'une trace d'argent ou de logistique
 * existe : paiement encaissé, frais à encaisser, remboursement, débit du
 * portefeuille, statut avancé, expédition créée. La décision est recalculée
 * ici, jamais reçue du navigateur.
 *
 * Les lignes filles (`order_items`, `order_deliveries`, codes de retrait)
 * partent en cascade ; une mission bloquerait la suppression au niveau de la
 * base (`delivery_orders.order_id` est en `ON DELETE RESTRICT`).
 */

import { handleApiError, jsonError, jsonOk } from "../../../../lib/http";
import { createServiceClient, requireAdmin } from "../../../../lib/supabaseServer";
import { deleteOrderSafely } from "../../../../lib/admin/orderHealthService";

export const dynamic = "force-dynamic";

const UUID_RE = /^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$/;

interface RouteContext {
  params: Promise<{ orderId: string }>;
}

export async function DELETE(request: Request, context: RouteContext): Promise<Response> {
  try {
    await requireAdmin(request);
    const { orderId } = await context.params;
    if (!UUID_RE.test(orderId)) return jsonError(400, "Identifiant de commande invalide.");

    const supabase = createServiceClient();
    const report = await deleteOrderSafely(supabase, orderId);

    return jsonOk({ deleted: true, report });
  } catch (error) {
    return handleApiError(error);
  }
}
