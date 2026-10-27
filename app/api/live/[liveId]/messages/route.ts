/**
 * IBXpress – Live shopping : chat (ÉPHÉMÈRE, non enregistré en base).
 *
 * GET  /api/live/{liveId}/messages?after=<iso> : 50 derniers messages + épinglé.
 * POST /api/live/{liveId}/messages { body }     : ecrit un message.
 *
 * REGLES (cote serveur, jamais cote navigateur) :
 *   - il faut etre connecte pour ecrire (un invite peut seulement regarder) ;
 *   - un message par seconde, 300 caracteres maximum ;
 *   - filtre de mots interdits ;
 *   - un spectateur bloque par le vendeur ne peut plus ecrire ;
 *   - le nom affiche vient du profil, jamais du corps de la requete.
 *
 * Les messages vivent en MEMOIRE le temps du live (voir `lib/live/chatStore`) :
 * rien n'est ecrit dans `live_messages`, donc aucune donnee personnelle ne
 * survit a la session.
 */

import { getQueryParam, handleApiError, jsonError, jsonOk, readJsonBody } from "../../../../lib/http";
import { createServiceClient, requireUser } from "../../../../lib/supabaseServer";
import { isUuid } from "../../../../lib/live/policy";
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

    // Connexion OBLIGATOIRE : aucun message anonyme.
    const user = await requireUser(request);
    const payload = await readJsonBody(request);

    const supabase = createServiceClient();
    const message = await postLiveMessage(supabase, {
      liveId,
      userId: user.id,
      body: payload.body,
    });

    return jsonOk({ message }, 201);
  } catch (error) {
    return handleApiError(error);
  }
}
