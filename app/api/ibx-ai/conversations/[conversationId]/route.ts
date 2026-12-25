/**
 * IBXpress – IBX AI : UNE CONVERSATION (la mienne uniquement).
 *
 * GET    /api/ibx-ai/conversations/{id}   → messages + actions en attente
 * PATCH  /api/ibx-ai/conversations/{id}   → { title } renommer
 * DELETE /api/ibx-ai/conversations/{id}   → supprimer (cascade sur les messages)
 */

import { handleApiError, jsonOk, readJsonBody } from "../../../../lib/http";
import { listActions } from "../../../../lib/ibx-ai/actions/actionsService";
import { loadIbxAiSession } from "../../../../lib/ibx-ai/context/session";
import {
  deleteConversation,
  getOwnedConversation,
  listMessages,
  renameConversation,
} from "../../../../lib/ibx-ai/conversations";
import { assertIbxAiEnabled } from "../../../../lib/ibx-ai/flags";

export const dynamic = "force-dynamic";

interface RouteParams {
  params: Promise<{ conversationId: string }>;
}

export async function GET(request: Request, context: RouteParams): Promise<Response> {
  try {
    assertIbxAiEnabled();
    const session = await loadIbxAiSession(request);
    const { conversationId } = await context.params;

    const conversation = await getOwnedConversation(session.supabase, session.userId, conversationId);
    const [messages, actions] = await Promise.all([
      listMessages(session.supabase, conversationId, 60, !!session.canManageCampaigns),
      listActions(session, conversationId),
    ]);

    return jsonOk({
      conversation: {
        id: String(conversation.id),
        title: String(conversation.title ?? "Conversation"),
        summary: (conversation.summary as string | null) ?? null,
        lastMessageAt: (conversation.last_message_at as string | null) ?? null,
        messageCount: Number(conversation.message_count ?? 0),
      },
      messages,
      actions: actions.filter((action) => action.status === "prepared"),
    });
  } catch (error) {
    return handleApiError(error);
  }
}

export async function PATCH(request: Request, context: RouteParams): Promise<Response> {
  try {
    assertIbxAiEnabled();
    const session = await loadIbxAiSession(request);
    const { conversationId } = await context.params;

    const body = await readJsonBody(request);
    await renameConversation(session.supabase, session.userId, conversationId, String(body.title ?? ""));

    return jsonOk({ message: "Conversation renommée." });
  } catch (error) {
    return handleApiError(error);
  }
}

export async function DELETE(request: Request, context: RouteParams): Promise<Response> {
  try {
    assertIbxAiEnabled();
    const session = await loadIbxAiSession(request);
    const { conversationId } = await context.params;

    await deleteConversation(session.supabase, session.userId, conversationId);
    return jsonOk({ message: "Conversation supprimée." });
  } catch (error) {
    return handleApiError(error);
  }
}
