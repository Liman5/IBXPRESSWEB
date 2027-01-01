/**
 * IBXpress – IBX AI : MES CONVERSATIONS.
 *
 * GET  /api/ibx-ai/conversations          → liste (les miennes uniquement)
 * POST /api/ibx-ai/conversations          → { title? } crée une conversation
 *
 * Aucun identifiant de compte n'est accepté : il vient de la session.
 */

import { handleApiError, jsonOk, readJsonBody } from "../../../lib/http";
import { loadIbxAiSession } from "../../../lib/ibx-ai/context/session";
import { createConversation, listConversations } from "../../../lib/ibx-ai/conversations";
import { assertIbxAiEnabled } from "../../../lib/ibx-ai/flags";

export const dynamic = "force-dynamic";

export async function GET(request: Request): Promise<Response> {
  try {
    assertIbxAiEnabled();
    const session = await loadIbxAiSession(request);

    const params=new URL(request.url).searchParams;
    const conversations = await listConversations(session.supabase, session.userId, 40,params.get("archive")==="1",Math.max(0,Math.floor(Number(params.get("offset"))||0)),params.get("q")||"");
    return jsonOk({ conversations });
  } catch (error) {
    return handleApiError(error);
  }
}

export async function POST(request: Request): Promise<Response> {
  try {
    assertIbxAiEnabled();
    const session = await loadIbxAiSession(request);

    const body = await readJsonBody(request).catch(() => ({}) as Record<string, unknown>);
    const title = typeof body.title === "string" && body.title.trim()
      ? body.title.trim().slice(0, 120)
      : "Nouvelle conversation";

    const conversation = await createConversation(session.supabase, session.userId, title);
    return jsonOk({ conversation });
  } catch (error) {
    return handleApiError(error);
  }
}
