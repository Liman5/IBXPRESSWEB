/**
 * IBXpress – Livraison d'une commande : devis et acceptation.
 *
 * POST /api/orders/{orderId}/delivery
 *   { action: "propose", sellerId, amount }  → le VENDEUR propose un prix
 *   { action: "accept",  sellerId }          → le CLIENT accepte ce prix
 *   { action: "decline", sellerId, reason? } → le CLIENT refuse (le vendeur
 *                                              peut proposer un autre montant)
 *   { action: "change_mode", sellerId, mode, reason? } → le VENDEUR change de
 *     méthode (ex. aucun livreur disponible) : prix recalculé, trace et
 *     notification au client (spec §22)
 *
 * Tant que le client n'a pas accepté, le montant n'entre PAS dans le total :
 * aucun prix incertain n'est facturé (spec §7). L'identité vient de la session ;
 * chaque partie ne peut faire que ce qui la concerne.
 */

import { handleApiError, jsonError, jsonOk, readJsonBody } from "../../../../lib/http";
import { createServiceClient, requireUser } from "../../../../lib/supabaseServer";
import {
  acceptDeliveryQuote,
  declineDeliveryQuote,
  proposeDeliveryQuote,
} from "../../../../lib/orders/orderDeliveryQuoteService";
import { changeDeliveryMethod } from "../../../../lib/orders/deliveryMethodChange";

export const dynamic = "force-dynamic";

const UUID_RE = /^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$/;

interface RouteContext {
  params: Promise<{ orderId: string }>;
}

export async function POST(request: Request, context: RouteContext): Promise<Response> {
  try {
    const user = await requireUser(request);
    const { orderId } = await context.params;
    const payload = await readJsonBody(request);

    if (!UUID_RE.test(orderId)) {
      return jsonError(400, "Identifiant de commande invalide.");
    }

    const sellerId = typeof payload.sellerId === "string" ? payload.sellerId.trim() : "";
    if (!UUID_RE.test(sellerId)) {
      return jsonError(400, "Vendeur manquant pour cette livraison.");
    }

    const supabase = createServiceClient();
    const action = typeof payload.action === "string" ? payload.action : "";

    if (action === "propose") {
      const amount = Number(payload.amount);
      const result = await proposeDeliveryQuote(supabase, {
        orderId,
        sellerId,
        userId: user.id,
        amount,
      });
      return jsonOk(result);
    }

    if (action === "accept") {
      const result = await acceptDeliveryQuote(supabase, { orderId, sellerId, userId: user.id });
      return jsonOk(result);
    }

    if (action === "change_mode") {
      const mode = typeof payload.mode === "string" ? payload.mode.trim() : "";
      if (mode.length === 0) {
        return jsonError(400, "Indiquez la nouvelle méthode de livraison.");
      }

      const result = await changeDeliveryMethod(supabase, {
        orderId,
        sellerId,
        userId: user.id,
        mode,
        reason: typeof payload.reason === "string" ? payload.reason : null,
      });
      return jsonOk(result);
    }

    if (action === "decline") {
      const result = await declineDeliveryQuote(supabase, {
        orderId,
        sellerId,
        userId: user.id,
        reason: typeof payload.reason === "string" ? payload.reason : null,
      });
      return jsonOk(result);
    }

    return jsonError(400, "Action inconnue sur la livraison.");
  } catch (error) {
    return handleApiError(error);
  }
}
