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

import { after } from "next/server";

import { handleApiError, jsonError, jsonOk, readJsonBody } from "../../../../../lib/http";
import { createServiceClient, requireUser } from "../../../../../lib/supabaseServer";
import { listMessagesPage, sendMessage } from "../../../../../lib/chat/service";
import { validateMessageInput, buildMessagePreview } from "../../../../../lib/chat/validation";
import {
  clampMessageLimit,
  clampWindowDays,
  encodeMessageCursor,
} from "../../../../../lib/chat/pagination";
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
    /* Fenêtre demandée à l'ouverture (défaut 1 jour = dernières 24 h, bornée). */
    const days = clampWindowDays(url.searchParams.get("days"));

    const page = await listMessagesPage(supabase, conversationId, user.id, {
      after,
      before,
      limit,
      days,
    });

    /*
     * Curseur « plus ancien » : uniquement s'il existe réellement de
     * l'historique. Un curseur sans historique ferait afficher un bouton qui ne
     * mène nulle part.
     *
     * Fenêtre VIDE (fil calme depuis plus d'un jour) : le curseur est la borne
     * de la fenêtre (date ISO nue, acceptée par le serveur) — sans lui, la
     * personne resterait devant un fil apparemment vide, sans accès à
     * l'historique.
     */
    const oldest = page.messages[0];
    const nextCursor =
      page.hasOlder && page.oldestAt
        ? oldest
          ? encodeMessageCursor(String(oldest.createdAt), String(oldest.id))
          : page.oldestAt
        : null;

    return jsonOk({
      messages: page.messages,
      nextCursor,
      hasMore: page.hasOlder,
      oldestAt: page.oldestAt,
      windowDays: page.windowDays,
    });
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
    if(validation.value.type==="audio"&&typeof payload.voiceNonce==="string"&&/^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(payload.voiceNonce))Object.assign(validation.value,{voiceNonce:payload.voiceNonce});
    const message = await sendMessage(supabase, conversationId, user.id, validation.value);

    /*
     * Notification du destinataire — FIABLE **et** sans latence pour l'expéditeur.
     *
     * Historique du défaut : `void notifyChatMessage(...)` = promesse flottante,
     * tuée par la fin de la fonction Vercel (le 1ᵉʳ message ne partait pas).
     * `await` corrigeait cela mais ajoutait 2 à 3 s au temps d'envoi du message.
     *
     * `after()` (Next.js) exécute le travail APRÈS l'envoi de la réponse en
     * gardant l'invocation vivante : le message part immédiatement côté client,
     * et l'alerte est terminée de façon garantie.
     */
    if("replayed" in message)return jsonOk({message});
    after(async () => {
      await notifyChatMessage(supabase, {
        conversationId,
        senderId: user.id,
        senderName: null,
        preview: buildMessagePreview(message),
      });
    });

    return jsonOk({ message }, 201);
  } catch (error) {
    return handleApiError(error);
  }
}
