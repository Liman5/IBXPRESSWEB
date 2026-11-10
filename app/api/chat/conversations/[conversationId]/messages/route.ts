/**
 * IBXpress – Chat marketplace : messages d'une conversation.
 *
 * GET  /api/chat/conversations/{id}/messages?after=<iso>&limit=<n>
 *   → messages du fil. `after` sert au rafraîchissement incrémental (le client
 *     ne redemande que ce qui est nouveau, sans recharger la page).
 *
 * POST /api/chat/conversations/{id}/messages
 *   { type: "text"|"image"|"invoice", body?, attachments?, invoice? }
 *   → enregistre un message au nom de l'utilisateur connecté.
 *
 * Accès : participants uniquement (l'appartenance est revérifiée côté serveur à
 * chaque appel — voir `loadConversationAccess`).
 */

import { handleApiError, jsonError, jsonOk, readJsonBody } from "../../../../../lib/http";
import { createServiceClient, requireUser } from "../../../../../lib/supabaseServer";
import { listMessages, sendMessage } from "../../../../../lib/chat/service";
import { validateMessageInput, buildMessagePreview } from "../../../../../lib/chat/validation";
import { clampMessageLimit, encodeMessageCursor } from "../../../../../lib/chat/pagination";
import { notifyChatMessage } from "../../../../../lib/notifications/integrations";

export const dynamic = "force-dynamic";

interface RouteContext {
  params: Promise<{ conversationId: string }>;
}

export async function GET(request: Request, context: RouteContext): Promise<Response> {
  try {
    const user = await requireUser(request);
    const { conversationId } = await context.params;
    const supabase = createServiceClient();

    const url = new URL(request.url);
    const after = url.searchParams.get("after");
    const before = url.searchParams.get("before");
    const limit = clampMessageLimit(url.searchParams.get("limit"));

    const messages = await listMessages(supabase, conversationId, user.id, {
      after,
      before,
      limit,
    });

    /* Curseur pour « charger plus ancien » : le message le plus ancien reçu. */
    const oldest = messages[0];
    const nextCursor =
      messages.length >= limit && oldest
        ? encodeMessageCursor(String(oldest.createdAt), String(oldest.id))
        : null;

    return jsonOk({ messages, nextCursor, hasMore: nextCursor !== null });
  } catch (error) {
    return handleApiError(error);
  }
}

export async function POST(request: Request, context: RouteContext): Promise<Response> {
  try {
    const user = await requireUser(request);
    const { conversationId } = await context.params;
    const payload = await readJsonBody(request);

    const validation = validateMessageInput(payload);
    if (!validation.ok) {
      return jsonError(400, "Message refusé.", validation.errors);
    }

    const supabase = createServiceClient();
    const message = await sendMessage(supabase, conversationId, user.id, validation.value);

    /*
     * Notification du destinataire : jamais bloquante pour l'envoi du message.
     * AWAIT OBLIGATOIRE : sur Vercel, une promesse laissée « flottante » est
     * tuée avec la fonction dès la réponse HTTP envoyée — la première push
     * d'un fil partait alors une fois sur deux. Le rendu de l'aperçu reste
     * borné (`safePreview`) : jamais le message entier.
     */
    await notifyChatMessage(supabase, {
      conversationId,
      senderId: user.id,
      senderName: null,
      preview: buildMessagePreview(message),
    });

    return jsonOk({ message }, 201);
  } catch (error) {
    return handleApiError(error);
  }
}
