/**
 * IBXpress – Live shopping : bloquer un spectateur (vendeur).
 *
 * POST /api/live/{liveId}/ban   { userId, reason? }
 * Le blocage concerne CE live : plus de chat, et retrait immediat de la salle
 * LiveKit. Seul le vendeur proprietaire du live peut l'appliquer.
 */

import { handleApiError, jsonError, jsonOk, readJsonBody } from "../../../../lib/http";
import { createServiceClient, requireUser } from "../../../../lib/supabaseServer";
import { isUuid } from "../../../../lib/live/policy";
import { banLiveViewer } from "../../../../lib/live/service";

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

    const targetUserId = typeof payload.userId === "string" ? payload.userId : "";
    if (!isUuid(targetUserId)) {
      return jsonError(400, "Identifiant de spectateur invalide.");
    }

    const supabase = createServiceClient();
    const result = await banLiveViewer(supabase, {
      liveId,
      targetUserId,
      userId: user.id,
      reason: typeof payload.reason === "string" ? payload.reason : undefined,
    });

    return jsonOk(result);
  } catch (error) {
    return handleApiError(error);
  }
}
