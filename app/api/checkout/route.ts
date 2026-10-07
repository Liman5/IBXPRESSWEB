/**
 * IBXpress – Checkout : paiement global, commandes par vendeur (spec §17, §19).
 *
 * POST /api/checkout
 *   { items, addressId, deliveries: [{ sellerId, mode }], paymentMethod?, note?,
 *     promoCode?, currency? }
 *   → UN groupe de paiement + UNE commande par vendeur, chacune avec sa propre
 *     livraison. Le total global est la somme des commandes (moins la remise du
 *     code promo, répartie au prorata).
 *
 * Le serveur recalcule TOUT : prix des articles (base), frais de livraison
 * (tarifs du vendeur + distance), remise (code validé en base). Aucun montant
 * envoyé par le navigateur n'est repris tel quel.
 */

import { handleApiError, jsonError, jsonOk, readJsonBody } from "../../lib/http";
import { createServiceClient, requireUser } from "../../lib/supabaseServer";
import { createCheckout } from "../../lib/orders/checkoutService";
import { validateDeliverySelections } from "../../lib/orders/orderDeliveryValidation";
import {
  ORDER_PAYMENT_METHODS,
  validateOrderCreateInput,
  type OrderPaymentMethod,
} from "../../lib/orders/orderValidation";

export const dynamic = "force-dynamic";

export async function POST(request: Request): Promise<Response> {
  try {
    const user = await requireUser(request);
    const payload = await readJsonBody(request);

    const validation = validateOrderCreateInput(payload);
    if (!validation.ok || !validation.value) {
      return jsonError(400, "Commande invalide.", validation.errors);
    }

    const selections = validateDeliverySelections(payload.deliveries);
    if (!selections.ok) {
      return jsonError(400, "Choix de livraison invalide.", selections.errors);
    }

    const rawPayment = typeof payload.paymentMethod === "string" ? payload.paymentMethod : "";
    const paymentMethod = (ORDER_PAYMENT_METHODS as readonly string[]).includes(rawPayment)
      ? (rawPayment as OrderPaymentMethod)
      : null;

    const supabase = createServiceClient();

    const result = await createCheckout(supabase, {
      userId: user.id,
      items: validation.value.items,
      addressId: validation.value.addressId,
      selections: selections.value,
      paymentMethod,
      note: validation.value.note,
      promoCode: validation.value.promoCode,
      currency: validation.value.currency,
    });

    return jsonOk(result, 201);
  } catch (error) {
    return handleApiError(error);
  }
}
