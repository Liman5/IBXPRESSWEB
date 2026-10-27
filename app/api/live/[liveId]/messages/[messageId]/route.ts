/**
 * IBXpress – Live shopping : suppression d'un message (moderation vendeur).
 *
 * DELETE /api/live/{liveId}/messages/{messageId}
 * Suppression DOUCE : le message disparait pour tout le monde, mais reste en
 * base pour l'administration en cas de litige. Seul le vendeur du live agit.
 */

import { handleApiError, jsonError, jsonOk } from "../../../../../lib/http";
import { createServiceClient, requireUser } from "../../../../../lib/supabaseServer";
import { isUuid } from "../../../../../lib/live/policy";
import { deleteLiveMessage } from "../../../../../lib/live/service";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

interface RouteContext {
  params: Promise<{ liveId: string; messageId: string }>;
}

export async function DELETE(request: Request, context: RouteContext): Promise<Response> {
  try {
    const { liveId, messageId } = await context.params;
    if (!isUuid(liveId) || !isUuid(messageId)) {
      return jsonError(400, "Identifiant invalide.");
    }

    const user = await requireUser(request);
    const supabase = createServiceClient();
    const result = await deleteLiveMessage(supabase, {
      liveId,
      messageId,
      userId: user.id,
    });

    return jsonOk(result);
  } catch (error) {
    return handleApiError(error);
  }
}
