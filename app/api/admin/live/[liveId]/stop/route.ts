/**
 * IBXpress – Administration : couper un live immediatement.
 *
 * POST /api/admin/live/{liveId}/stop   { reason? }
 * Le live passe en statut « blocked » (le vendeur ne peut pas le relancer sous
 * le meme identifiant), la salle LiveKit est fermee et les spectateurs sont
 * deconnectes. L'action est journalisee dans `live_sessions.ended_reason`.
 */

import { handleApiError, jsonError, jsonOk, readJsonBody } from "../../../../../lib/http";
import { createServiceClient, requireAdmin } from "../../../../../lib/supabaseServer";
import { isUuid } from "../../../../../lib/live/policy";
import { endLive } from "../../../../../lib/live/service";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

interface RouteContext {
  params: Promise<{ liveId: string }>;
}

export async function POST(request: Request, context: RouteContext): Promise<Response> {
  try {
    const { liveId } = await context.params;
    if (!isUuid(liveId)) return jsonError(400, "Identifiant de live invalide.");

    const user = await requireAdmin(request);
    const payload = await readJsonBody(request).catch(
      () => ({}) as Record<string, unknown>,
    );
    const reason =
      typeof payload.reason === "string" && payload.reason.trim().length > 0
        ? payload.reason.trim().slice(0, 200)
        : "Live interrompu par l'administration IBXpress.";

    const supabase = createServiceClient();
    const live = await endLive(supabase, {
      liveId,
      userId: user.id,
      isAdmin: true,
      reason,
    });

    return jsonOk({ live });
  } catch (error) {
    return handleApiError(error);
  }
}
