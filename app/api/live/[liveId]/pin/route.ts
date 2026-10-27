/**
 * IBXpress – Live shopping : épingler un message (vendeur).
 *
 * POST /api/live/{liveId}/pin { messageId: uuid | null }
 *
 * `null` retire l'épinglage. Un seul message épinglé par live : il s'affiche
 * au-dessus du chat pour tous les spectateurs et part par le canal de données
 * (le chat est éphémère, rien n'est écrit en base).
 */

import { handleApiError, jsonError, jsonOk, readJsonBody } from "../../../../lib/http";
import { createServiceClient, requireUser } from "../../../../lib/supabaseServer";
import { isUuid } from "../../../../lib/live/policy";
import { pinLiveMessage } from "../../../../lib/live/service";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

interface RouteContext {
  params: Promise<{ liveId: string }>;
}

export async function POST(request: Request, context: RouteContext): Promise<Response> {
  try {
    const { liveId } = await context.params;
    if (!isUuid(liveId)) return jsonError(400, "Identifiant de live invalide.");

    const user = await requireUser(request);
    const payload = await readJsonBody(request);

    const raw = payload.messageId;
    const messageId = raw === null || raw === undefined ? null : String(raw);
    if (messageId !== null && !isUuid(messageId)) {
      return jsonError(400, "Identifiant de message invalide.");
    }

    const supabase = createServiceClient();
    const result = await pinLiveMessage(supabase, { liveId, messageId, userId: user.id });

    return jsonOk(result);
  } catch (error) {
    return handleApiError(error);
  }
}
