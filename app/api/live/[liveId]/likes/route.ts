/**
 * IBXpress – Live shopping : « J'aime » (compteur en mémoire).
 *
 * GET  /api/live/{liveId}/likes : total courant.
 * POST /api/live/{liveId}/likes : ajoute un « j'aime » (compte OU invité).
 *
 * Aucune donnée personnelle : la clé anti-spam n'est jamais enregistrée en base
 * ni affichée. Le total est diffusé à toute la salle par le canal LiveKit.
 */

import { handleApiError, jsonError, jsonOk, readJsonBody } from "../../../../lib/http";
import { createServiceClient, getRequestUser } from "../../../../lib/supabaseServer";
import { isUuid, isValidGuestId } from "../../../../lib/live/policy";
import { getLikes } from "../../../../lib/live/likes";
import { likeLive } from "../../../../lib/live/service";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

interface RouteContext {
  params: Promise<{ liveId: string }>;
}

export async function GET(_request: Request, context: RouteContext): Promise<Response> {
  try {
    const { liveId } = await context.params;
    if (!isUuid(liveId)) return jsonError(400, "Identifiant de live invalide.");
    return jsonOk({ total: getLikes(liveId) });
  } catch (error) {
    return handleApiError(error);
  }
}

export async function POST(request: Request, context: RouteContext): Promise<Response> {
  try {
    const { liveId } = await context.params;
    if (!isUuid(liveId)) return jsonError(400, "Identifiant de live invalide.");

    const user = await getRequestUser(request);
    const payload = await readJsonBody(request);

    /*
     * CLÉ ANTI-SPAM : le compte si connecté ; sinon l'identifiant d'invité
     * (fourni par son appareil) ; sinon l'adresse IP transmise par le proxy.
     * Elle sert uniquement à limiter la cadence côté serveur.
     */
    const forwarded = request.headers.get("x-forwarded-for") ?? "";
    const ip = forwarded.split(",")[0]?.trim() ?? "";
    const key = user?.id
      ? `user:${user.id}`
      : isValidGuestId(payload.guestId)
        ? `guest:${String(payload.guestId)}`
        : ip
          ? `ip:${ip}`
          : "";

    if (!key) return jsonError(400, "Identifiant de visiteur manquant.");

    const supabase = createServiceClient();
    const result = await likeLive(supabase, { liveId, key });
    return jsonOk(result, 201);
  } catch (error) {
    return handleApiError(error);
  }
}
