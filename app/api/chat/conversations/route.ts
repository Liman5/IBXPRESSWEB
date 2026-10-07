/**
 * IBXpress – Chat marketplace : conversations de l'utilisateur connecté.
 *
 * GET  /api/chat/conversations
 *   → mes fils (côté acheteur ET côté vendeur), aperçu du dernier message et
 *     compteur de non lus. Web et mobile consomment la même réponse.
 *
 * POST /api/chat/conversations
 *   { sellerId?, productId?, buyerId? }
 *   → retrouve la conversation ouverte (acheteur, vendeur, produit) ou la crée.
 *     Aucun doublon : « Contacter le vendeur » recliqué rouvre le MÊME fil.
 *
 * L'identité vient de la session — `buyer_id` / `seller_id` du corps de requête
 * ne sont jamais utilisés tels quels.
 */

import { handleApiError, jsonError, jsonOk, readJsonBody } from "../../../lib/http";
import { createServiceClient, requireUser } from "../../../lib/supabaseServer";
import { findOrCreateConversation, listConversations } from "../../../lib/chat/service";

export const dynamic = "force-dynamic";

export async function GET(request: Request): Promise<Response> {
  try {
    const user = await requireUser(request);
    const supabase = createServiceClient();

    const conversations = await listConversations(supabase, user.id);
    return jsonOk({ conversations });
  } catch (error) {
    return handleApiError(error);
  }
}

export async function POST(request: Request): Promise<Response> {
  try {
    const user = await requireUser(request);
    const payload = await readJsonBody(request);
    const supabase = createServiceClient();

    const sellerId = typeof payload.sellerId === "string" ? payload.sellerId.trim() : null;
    const productId = typeof payload.productId === "string" ? payload.productId.trim() : null;
    const buyerId = typeof payload.buyerId === "string" ? payload.buyerId.trim() : null;

    if (!sellerId && !buyerId) {
      return jsonError(400, "Indiquez le vendeur à contacter (ou le client, côté vendeur).");
    }

    const conversation = await findOrCreateConversation(supabase, {
      userId: user.id,
      sellerId,
      productId,
      buyerId,
    });

    return jsonOk({ conversation }, 201);
  } catch (error) {
    return handleApiError(error);
  }
}
