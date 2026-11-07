/**
 * IBXpress – Commandes : création et suivi (§20, §33).
 *
 * GET  : liste des commandes de l'utilisateur connecté (+ ses lignes).
 * POST : création d'une commande à partir du panier.
 *
 * ⚠️ La création passe désormais par le MÊME service que `/api/checkout`
 * (`createCheckout`) : un panier multi-vendeurs donne TOUJOURS une commande par
 * vendeur, reliées par un groupe de paiement. Cette route reste le point d'entrée
 * « une commande » (mobile, clients existants) et renvoie en plus le groupe et la
 * liste complète, sans rien changer pour les appelants qui lisent `order`.
 *
 * RÈGLES SERVEUR :
 *  - l'acheteur provient TOUJOURS de la session (aucun `userId` accepté) ;
 *  - aucun prix ni total n'est accepté depuis la requête : `create_order`
 *    relit les prix en base ;
 *  - une adresse fournie doit appartenir à l'acheteur ET être complète ;
 *  - aucun paiement n'est déclenché : IBXpress n'a pas de prestataire branché.
 */

import { handleApiError, jsonError, jsonOk, readJsonBody } from "../../lib/http";
import { notifyUser } from "../../lib/notifications/service";
import { createServiceClient, requireUser } from "../../lib/supabaseServer";
import { createCheckout } from "../../lib/orders/checkoutService";
import { validateDeliverySelections } from "../../lib/orders/orderDeliveryValidation";
import { listOrdersForUser } from "../../lib/orders/orderService";
import {
  ORDER_PAYMENT_METHODS,
  validateOrderCreateInput,
  type OrderPaymentMethod,
} from "../../lib/orders/orderValidation";

export const dynamic = "force-dynamic";

export async function GET(request: Request): Promise<Response> {
  try {
    const user = await requireUser(request);
    const supabase = createServiceClient();
    const orders = await listOrdersForUser(supabase, user.id);
    return jsonOk({ orders });
  } catch (error) {
    return handleApiError(error);
  }
}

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

    /**
     * Réponse compatible avec les appelants existants (`order`) ET complète
     * (`orders`, `group`) : le mobile qui n'affiche qu'une commande continue de
     * fonctionner, et le panier multi-vendeurs reçoit tout.
     */
    const first = result.orders[0] ?? null;

    /**
     * Accusé de commande à l'ACHETEUR (P2). `void` = jamais bloquant :
     * un échec de notification ne doit pas faire échouer un paiement enregistré.
     * (Le vendeur est notifié par `notifyOrderCreated` quand son identifiant
     *  utilisateur est disponible.)
     */
    if (first) {
      void notifyUser(supabase, {
        eventKey: "order.created",
        userId: user.id,
        audience: "buyer",
        params: { orderShort: String(first.id).slice(0, 8), deepLink: "/orders" },
      });
    }

    return jsonOk(
      {
        order: first,
        orders: result.orders,
        group: result.group,
        deliveries: first?.delivery ? [first.delivery] : [],
        deliveryQuotePending: result.deliveryQuotePending,
        paymentStatus: result.paymentStatus,
      },
      201,
    );
  } catch (error) {
    return handleApiError(error);
  }
}
