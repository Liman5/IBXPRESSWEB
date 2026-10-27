/**
 * IBXpress – Live shopping : terminer un live.
 *
 * POST /api/live/{liveId}/end
 * Le vendeur ne peut terminer QUE son propre live (verifie en base). La salle
 * LiveKit est fermee : tous les spectateurs sont deconnectes proprement.
 */

import { handleApiError, jsonError, jsonOk, readJsonBody } from "../../../../lib/http";
import { createServiceClient, requireUser } from "../../../../lib/supabaseServer";
import { isUuid } from "../../../../lib/live/policy";
import { endLive } from "../../../../lib/live/service";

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

    // Corps optionnel : le motif n'est qu'une information de journal.
    const payload = await readJsonBody(request).catch(
      () => ({}) as Record<string, unknown>,
    );
    const reason = typeof payload.reason === "string" ? payload.reason.slice(0, 200) : undefined;

    const supabase = createServiceClient();
    const live = await endLive(supabase, { liveId, userId: user.id, reason });

    return jsonOk({ live });
  } catch (error) {
    return handleApiError(error);
  }
}
