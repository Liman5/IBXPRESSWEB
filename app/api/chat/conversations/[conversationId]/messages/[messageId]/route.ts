/**
 * IBXpress – Chat : modification / suppression d'UN message.
 *
 * PATCH  /api/chat/conversations/{id}/messages/{messageId}   { body }
 *   → réécrit le texte. Réservé à l'AUTEUR, type `text`, message non supprimé.
 *
 * DELETE /api/chat/conversations/{id}/messages/{messageId}
 *   → suppression LOGIQUE (la ligne reste en base, le contenu n'est plus servi).
 *
 * DROITS : un client et un vendeur ont exactement les mêmes droits sur leurs
 * propres messages (voir `app/lib/chat/permissions.ts`, appliqué par le service).
 * Personne ne peut modifier ni supprimer le message d'un autre.
 */

import { handleApiError, jsonError, jsonOk, readJsonBody } from "../../../../../../lib/http";
import { createServiceClient, requireUser } from "../../../../../../lib/supabaseServer";
import { deleteMessage, editMessage } from "../../../../../../lib/chat/service";

export const dynamic = "force-dynamic";

const UUID_RE = /^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$/;

interface RouteContext {
  params: Promise<{ conversationId: string; messageId: string }>;
}

export async function PATCH(request: Request, context: RouteContext): Promise<Response> {
  try {
    const user = await requireUser(request);
    const { conversationId, messageId } = await context.params;

    if (!UUID_RE.test(conversationId) || !UUID_RE.test(messageId)) {
      return jsonError(400, "Identifiant invalide.");
    }

    const payload = await readJsonBody(request);
    const body = typeof payload.body === "string" ? payload.body : "";
    if (body.trim().length === 0) return jsonError(400, "Le message ne peut pas être vide.");

    const supabase = createServiceClient();
    const message = await editMessage(supabase, {
      conversationId,
      messageId,
      userId: user.id,
      body,
    });

    return jsonOk({ message });
  } catch (error) {
    return handleApiError(error);
  }
}

export async function DELETE(request: Request, context: RouteContext): Promise<Response> {
  try {
    const user = await requireUser(request);
    const { conversationId, messageId } = await context.params;

    if (!UUID_RE.test(conversationId) || !UUID_RE.test(messageId)) {
      return jsonError(400, "Identifiant invalide.");
    }

    const supabase = createServiceClient();
    const message = await deleteMessage(supabase, {
      conversationId,
      messageId,
      userId: user.id,
    });

    return jsonOk({ message });
  } catch (error) {
    return handleApiError(error);
  }
}
