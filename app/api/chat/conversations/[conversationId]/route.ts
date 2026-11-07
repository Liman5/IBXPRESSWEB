/**
 * IBXpress – Chat marketplace : détail d'une conversation.
 *
 * GET   /api/chat/conversations/{id}
 *   → informations du panneau latéral (interlocuteur, produit, commande liée) et
 *     côté de l'appelant (`buyer` / `seller`).
 *
 * PATCH /api/chat/conversations/{id}   { archived: boolean }
 *   → archive (ou désarchive) le fil pour l'appelant. L'archivage remplace la
 *     suppression : une conversation de commande reste consultable (P4).
 *
 * Accès : participants uniquement.
 */

import { handleApiError, jsonError, jsonOk, readJsonBody } from "../../../../lib/http";
import { createServiceClient, requireUser } from "../../../../lib/supabaseServer";
import { loadConversationDetail, setConversationArchived } from "../../../../lib/chat/service";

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

export async function PATCH(request: Request, context: RouteContext): Promise<Response> {
  try {
    const user = await requireUser(request);
    const { conversationId } = await context.params;
    const payload = await readJsonBody(request);

    if (typeof payload.archived !== "boolean") {
      return jsonError(400, "Précisez « archived » (true ou false).");
    }

    const supabase = createServiceClient();
    const result = await setConversationArchived(
      supabase,
      conversationId,
      user.id,
      payload.archived,
    );

    return jsonOk(result);
  } catch (error) {
    return handleApiError(error);
  }
}
