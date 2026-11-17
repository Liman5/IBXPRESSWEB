/**
 * IBXpress – Annulation d'une commande par le vendeur.
 *
 * POST /api/orders/{orderId}/cancel   { reason?: string }
 *
 * L'identité vient de la session ; l'autorisation (vendeur concerné ou
 * administration), le retour du stock et l'idempotence sont vérifiés dans la
 * fonction SQL `public.cancel_order` (migration 54). Une expédition en cours
 * bloque l'annulation avec un motif lisible.
 *
 * Une trace est ajoutée dans la conversation liée et l'acheteur est prévenu.
 */

import { handleApiError, jsonOk, readJsonBody } from "../../../../lib/http";
import { createServiceClient, requireUser } from "../../../../lib/supabaseServer";
import { cancelOrder } from "../../../../lib/orders/orderCancelService";
import { resolveCancelReason } from "../../../../lib/orders/cancelReasons";

export const dynamic = "force-dynamic";

interface RouteContext {
  params: Promise<{ orderId: string }>;
}

export async function POST(request: Request, context: RouteContext): Promise<Response> {
  try {
    const user = await requireUser(request);
    const { orderId } = await context.params;
    const payload = await readJsonBody(request);
    const supabase = createServiceClient();

    /*
     * MOTIF : le vendeur choisit dans la liste partagée (`reasonCode`) et
     * précise seulement s'il a choisi « Autre » (`reasonDetail`). Le texte
     * enregistré est le libellé LISIBLE, jamais un code technique. L'ancien
     * champ libre `reason` reste accepté (compatibilité).
     */
    const reasonCode = typeof payload.reasonCode === "string" ? payload.reasonCode : null;
    const reasonDetail = typeof payload.reasonDetail === "string" ? payload.reasonDetail : null;
    const reason =
      resolveCancelReason(reasonCode, reasonDetail) ??
      (typeof payload.reason === "string" ? payload.reason : null);

    const result = await cancelOrder(supabase, orderId, user.id, reason);

    return jsonOk(result);
  } catch (error) {
    return handleApiError(error);
  }
}
