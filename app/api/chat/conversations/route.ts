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
import { findOrCreateConversation, listConversations, postProductCard } from "../../../lib/chat/service";
import { clampConversationLimit, encodeConversationCursor } from "../../../lib/chat/pagination";

export const dynamic = "force-dynamic";

export async function GET(request: Request): Promise<Response> {
  try {
    const user = await requireUser(request);
    const supabase = createServiceClient();

    const url = new URL(request.url);
    const limitParam = url.searchParams.get("limit");
    const cursor = url.searchParams.get("cursor");
    const includeArchived = url.searchParams.get("archived") === "1";

    const conversations = await listConversations(supabase, user.id, {
      limit: clampConversationLimit(limitParam),
      cursor,
      includeArchived,
    });

    /* Curseur de la page suivante : dernière conversation reçue. */
    const last = conversations[conversations.length - 1];
    const nextCursor =
      conversations.length >= clampConversationLimit(limitParam) && last
        ? encodeConversationCursor(last.lastMessageAt ?? null, last.id)
        : null;

    return jsonOk({ conversations, nextCursor, hasMore: nextCursor !== null });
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
    const productVariantId =
      typeof payload.productVariantId === "string" ? payload.productVariantId.trim() : null;
    const selectedImage =
      typeof payload.selectedImage === "string" ? payload.selectedImage.trim() : null;

    if (!sellerId && !buyerId) {
      return jsonError(400, "Indiquez le vendeur à contacter (ou le client, côté vendeur).");
    }

    const conversation = await findOrCreateConversation(supabase, {
      userId: user.id,
      sellerId,
      productId,
      productVariantId,
      buyerId,
    });

    /*
     * CARTE PRODUIT : le vendeur voit immédiatement de quel produit on parle.
     * Le fil reste UNIQUE par couple — la carte s'ajoute au même chat, elle n'en
     * ouvre pas un nouveau. Idempotent : même produit = aucune carte en double.
     */
    if (productId && conversation && typeof conversation.id === "string") {
      const callerIsBuyer = typeof conversation.buyer_id === "string" && conversation.buyer_id === user.id;
      if (callerIsBuyer) {
        await postProductCard(supabase, {
          conversationId: conversation.id,
          buyerId: user.id,
          productId,
          productVariantId,
          selectedImage,
        }).catch(() => false);
      }
    }

    return jsonOk({ conversation }, 201);
  } catch (error) {
    return handleApiError(error);
  }
}
