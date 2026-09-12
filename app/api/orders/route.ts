/**
 * IBXpress – Commandes : création et suivi (§20, §33).
 *
 * GET  : liste des commandes de l'utilisateur connecté (+ ses lignes).
 * POST : création d'une commande à partir du panier.
 *
 * RÈGLES SERVEUR :
 *  - l'acheteur provient TOUJOURS de la session (aucun `userId` accepté) ;
 *  - aucun prix ni total n'est accepté depuis la requête : `create_order`
 *    relit les prix en base ;
 *  - une adresse fournie doit appartenir à l'acheteur ;
 *  - la création est atomique (commande + lignes + stock) ;
 *  - aucun paiement n'est déclenché : IBXpress n'a pas de prestataire branché.
 */

import { HttpError, handleApiError, jsonError, jsonOk, readJsonBody } from "../../lib/http";
import { createServiceClient, requireUser } from "../../lib/supabaseServer";
import {
  createOrder,
  isAddressOwnedBy,
  listOrdersForUser,
} from "../../lib/orders/orderService";
import { validateOrderCreateInput } from "../../lib/orders/orderValidation";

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

    const supabase = createServiceClient();
    const value = validation.value;

    // L'adresse doit réellement appartenir à l'acheteur (jamais celle d'autrui).
    if (value.addressId) {
      const owned = await isAddressOwnedBy(supabase, value.addressId, user.id);
      if (!owned) {
        throw new HttpError(403, "Cette adresse de livraison ne vous appartient pas.");
      }
    }

    const order = await createOrder(supabase, { userId: user.id, value });

    return jsonOk({ order }, 201);
  } catch (error) {
    return handleApiError(error);
  }
}
