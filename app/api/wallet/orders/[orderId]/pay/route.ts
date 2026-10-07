/**
 * IBXpress – Payer une commande avec le solde du portefeuille.
 *
 * POST /api/wallet/orders/{orderId}/pay
 *   → débite le client, crédite le vendeur EN ATTENTE (débloqué après livraison)
 *     et constate la commission IBXpress.
 *
 * La commande doit appartenir à la personne qui paie, et ne pas être déjà réglée.
 * L'opération est idempotente : rejouer l'appel ne débite jamais deux fois.
 */

import { handleApiError, jsonError, jsonOk } from "../../../../../lib/http";
import { createServiceClient, requireUser } from "../../../../../lib/supabaseServer";
import { payOrderWithWallet } from "../../../../../lib/wallet/orderWalletService";

export const dynamic = "force-dynamic";

interface RouteContext {
  params: Promise<{ orderId: string }>;
}

const UUID_RE =
  /^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$/;

export async function POST(request: Request, context: RouteContext): Promise<Response> {
  try {
    const user = await requireUser(request);
    const { orderId } = await context.params;

    if (!UUID_RE.test(orderId)) return jsonError(400, "Commande invalide.");

    const supabase = createServiceClient();
    const result = await payOrderWithWallet(supabase, { userId: user.id, orderId });

    if (!result.ok) {
      const notOwner = result.errors.some((message) => /appartient/i.test(message));
      return jsonError(notOwner ? 403 : 409, result.errors.join(" "), { errors: result.errors });
    }

    return jsonOk({
      amount: result.amount,
      transactionId: result.transactionId,
      message:
        "Commande réglée avec votre solde. Le vendeur est crédité en attente : "
        + "les fonds lui seront débloqués après confirmation de la livraison.",
    });
  } catch (error) {
    return handleApiError(error);
  }
}
