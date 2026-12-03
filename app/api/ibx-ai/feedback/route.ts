/**
 * IBXpress – IBX AI : RETOUR SUR UNE RÉPONSE.
 *
 * POST /api/ibx-ai/feedback   { messageId, rating: "up" | "down" }
 * GET  /api/ibx-ai/feedback?conversationId=…   → { feedback: { messageId: "up"|"down" } }
 *
 * Identité issue de la session ; message vérifié comme appartenant à la
 * conversation de la personne. Aucun identifiant d'utilisateur accepté du client.
 */

import { HttpError, handleApiError, jsonOk, readJsonBody } from "../../../lib/http";
import { loadIbxAiSession } from "../../../lib/ibx-ai/context/session";
import { listFeedback, saveFeedback, type FeedbackRating } from "../../../lib/ibx-ai/feedback";
import { assertIbxAiEnabled } from "../../../lib/ibx-ai/flags";

export const dynamic = "force-dynamic";

export async function GET(request: Request): Promise<Response> {
  try {
    assertIbxAiEnabled();
    const session = await loadIbxAiSession(request);

    const conversationId = new URL(request.url).searchParams.get("conversationId") ?? "";
    if (!conversationId) throw new HttpError(400, "conversationId manquant.");

    const feedback = await listFeedback(session.supabase, session.userId, conversationId);
    return jsonOk({ feedback });
  } catch (error) {
    return handleApiError(error);
  }
}

export async function POST(request: Request): Promise<Response> {
  try {
    assertIbxAiEnabled();
    const session = await loadIbxAiSession(request);
    const body = await readJsonBody(request);

    const messageId = String(body.messageId ?? "").trim();
    const rating = String(body.rating ?? "").trim();

    if (!messageId) throw new HttpError(400, "messageId manquant.");
    if (rating !== "up" && rating !== "down") {
      throw new HttpError(400, "Valeur de retour invalide (attendu : up ou down).");
    }

    const result = await saveFeedback(
      session.supabase,
      session.userId,
      messageId,
      rating as FeedbackRating,
    );

    return jsonOk(result);
  } catch (error) {
    return handleApiError(error);
  }
}
