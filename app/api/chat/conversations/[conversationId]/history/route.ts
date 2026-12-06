/**
 * IBXpress – Chat marketplace : HISTORIQUE DE LA RELATION avec l'interlocuteur.
 *
 * GET /api/chat/conversations/{id}/history
 *   → nombre de commandes passées ensemble, montant total dépensé, liste des
 *     produits commandés (date, quantité, variante, image choisie, montant,
 *     statut) et dernière commande.
 *
 * SOURCE UNIQUE : la table des commandes, recalculée à chaque appel — aucun
 * compteur stocké à part ne peut donc diverger. Les commandes annulées ou
 * remboursées sont exclues du montant.
 *
 * L'appartenance au fil est revérifiée : un vendeur ne voit jamais l'historique
 * d'un couple dont il ne fait pas partie.
 */

import { handleApiError, jsonOk } from "../../../../../lib/http";
import { createServiceClient, requireUser } from "../../../../../lib/supabaseServer";
import { loadConversationAccess, loadPairHistory } from "../../../../../lib/chat/service";

export const dynamic = "force-dynamic";

interface RouteContext {
  params: Promise<{ conversationId: string }>;
}

export async function GET(request: Request, context: RouteContext): Promise<Response> {
  try {
    const user = await requireUser(request);
    const { conversationId } = await context.params;
    const supabase = createServiceClient();

    const { conversation } = await loadConversationAccess(supabase, conversationId, user.id);

    const buyerId = typeof conversation.buyer_id === "string" ? conversation.buyer_id : "";
    const sellerId = typeof conversation.seller_id === "string" ? conversation.seller_id : "";

    const history = await loadPairHistory(supabase, buyerId, sellerId);
    return jsonOk({ history });
  } catch (error) {
    return handleApiError(error);
  }
}
