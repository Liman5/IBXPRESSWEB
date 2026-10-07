/**
 * IBXpress – Chat marketplace : détail d'une conversation.
 *
 * GET /api/chat/conversations/{id}
 *   → informations du panneau latéral (interlocuteur, produit, commande liée) et
 *     côté de l'appelant (`buyer` / `seller`).
 *
 * Accès : participants uniquement.
 */

import { handleApiError, jsonOk } from "../../../../lib/http";
import { createServiceClient, requireUser } from "../../../../lib/supabaseServer";
import { loadConversationDetail } from "../../../../lib/chat/service";

export const dynamic = "force-dynamic";

interface RouteContext {
  params: Promise<{ conversationId: string }>;
}

export async function GET(request: Request, context: RouteContext): Promise<Response> {
  try {
    const user = await requireUser(request);
    const { conversationId } = await context.params;
    const supabase = createServiceClient();

    const conversation = await loadConversationDetail(supabase, conversationId, user.id);
    return jsonOk({ conversation });
  } catch (error) {
    return handleApiError(error);
  }
}
