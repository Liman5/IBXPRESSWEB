/**
 * IBXpress – Live shopping : jeton d'acces LiveKit.
 *
 * POST /api/live/{liveId}/token
 *   - vendeur proprietaire ET verifie  -> jeton DIFFUSEUR (camera + micro) ;
 *   - tout le reste (connecte ou non)   -> jeton SPECTATEUR (lecture seule).
 *
 * Le role n'est jamais lu dans le corps de la requete : il est calcule en base.
 * Aucune cle API n'est renvoyee au navigateur, seulement un jeton signe de
 * courte duree et l'URL de signalisation.
 */

import { handleApiError, jsonError, jsonOk, readJsonBody } from "../../../../lib/http";
import { createServiceClient } from "../../../../lib/supabaseServer";
import { issueLiveToken } from "../../../../lib/live/access";
import { isUuid } from "../../../../lib/live/policy";
import { clientIpFromRequest, consumeRateLimit, rateLimitKey } from "../../../../lib/live/rateLimit";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

interface RouteContext {
  params: Promise<{ liveId: string }>;
}

export async function POST(request: Request, context: RouteContext): Promise<Response> {
  try {
    const { liveId } = await context.params;
    if (!isUuid(liveId)) return jsonError(400, "Identifiant de live invalide.");

    // Délivrer un jeton est une opération de signature : on freine les rafales
    // d'un même client. Compteur PARTAGÉ en base (fonctionne sur Vercel).
    const allowed = await consumeRateLimit(
      createServiceClient(),
      rateLimitKey("live-token", clientIpFromRequest(request)),
      40,
      5 * 60 * 1000,
    );
    if (!allowed) {
      return jsonError(429, "Trop de tentatives de connexion. Patientez quelques minutes.");
    }

    // Corps optionnel : `{ as: "viewer" }` demande un jeton SPECTATEUR, meme
    // pour le vendeur proprietaire (reduction de droits uniquement).
    const payload = await readJsonBody(request).catch(
      () => ({}) as Record<string, unknown>,
    );

    const issued = await issueLiveToken(request, liveId, {
      preferViewer: payload.as === "viewer",
    });

    return jsonOk({
      token: issued.token,
      // URL publique de signalisation (wss://...), indispensable au navigateur.
      url: issued.url,
      role: issued.role,
      identity: issued.identity,
      displayName: issued.displayName,
      expiresIn: issued.expiresIn,
      isOwner: issued.isOwner,
      live: issued.live,
    });
  } catch (error) {
    return handleApiError(error);
  }
}
