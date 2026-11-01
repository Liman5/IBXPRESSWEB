/**
 * IBXpress – Live shopping : chat (ÉPHÉMÈRE, non enregistré en base).
 *
 * GET  /api/live/{liveId}/messages?after=<iso> : 50 derniers messages + épinglé.
 * POST /api/live/{liveId}/messages { body, guestId? } : ecrit un message.
 *
 * REGLES (cote serveur, jamais cote navigateur) :
 *   - ECRIRE NE DEMANDE PAS DE COMPTE : un visiteur peut commenter en tant
 *     qu'invité, avec un identifiant local (`guestId`) ;
 *   - les invités sont plus bridés : 1 message / 5 s et 140 caractères, contre
 *     1 / seconde et 300 caractères pour un compte ;
 *   - filtre de mots interdits ;
 *   - un spectateur CONNECTÉ bloque par le vendeur ne peut plus ecrire ;
 *   - le nom affiche vient du profil (ou « Invité 3F2A »), jamais du corps.
 *
 * Les messages vivent en MEMOIRE le temps du live (voir `lib/live/chatStore`) :
 * rien n'est ecrit dans `live_messages`, donc aucune donnee personnelle ne
 * survit a la session.
 */

import { getQueryParam, handleApiError, jsonError, jsonOk, readJsonBody } from "../../../../lib/http";
import { createServiceClient, getRequestUser } from "../../../../lib/supabaseServer";
import { isUuid, isValidGuestId } from "../../../../lib/live/policy";
import { listLiveMessages, postLiveMessage } from "../../../../lib/live/service";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

interface RouteContext {
  params: Promise<{ liveId: string }>;
}

export async function GET(request: Request, context: RouteContext): Promise<Response> {
  try {
    const { liveId } = await context.params;
    if (!isUuid(liveId)) return jsonError(400, "Identifiant de live invalide.");

    // Aucune lecture en base : le chat est temporaire.
    const payload = listLiveMessages({ liveId, after: getQueryParam(request, "after") });

    return jsonOk(payload);
  } catch (error) {
    return handleApiError(error);
  }
}

export async function POST(request: Request, context: RouteContext): Promise<Response> {
  try {
    const { liveId } = await context.params;
    if (!isUuid(liveId)) return jsonError(400, "Identifiant de live invalide.");

    // Connexion NON obligatoire : un visiteur commente en tant qu'invité.
    const user = await getRequestUser(request);
    const payload = await readJsonBody(request);

    const supabase = createServiceClient();
    const message = await postLiveMessage(supabase, {
      liveId,
      userId: user?.id ?? null,
      guestId: user ? null : String(payload.guestId ?? ""),
      body: payload.body,
    });

    return jsonOk({ message }, 201);
  } catch (error) {
    return handleApiError(error);
  }
}
