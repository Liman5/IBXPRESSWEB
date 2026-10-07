/**
 * IBXpress – Chat marketplace : état de lecture d'une conversation.
 *
 * POST /api/chat/conversations/{id}/read
 *   → marque le fil comme lu POUR L'APPELANT (la colonne dépend de son côté :
 *     `buyer_last_read_at` ou `seller_last_read_at`). Les non lus de l'autre
 *     participant ne sont jamais touchés.
 */

import { handleApiError, jsonOk } from "../../../../../lib/http";
import { createServiceClient, requireUser } from "../../../../../lib/supabaseServer";
import { markConversationRead } from "../../../../../lib/chat/service";

export const dynamic = "force-dynamic";

interface RouteContext {
  params: Promise<{ conversationId: string }>;
}

export async function POST(request: Request, context: RouteContext): Promise<Response> {
  try {
    const user = await requireUser(request);
    const { conversationId } = await context.params;
    const supabase = createServiceClient();

    const result = await markConversationRead(supabase, conversationId, user.id);
    return jsonOk(result);
  } catch (error) {
    return handleApiError(error);
  }
}
