/**
 * IBXpress – IBX AI : ACTIONS ET APPROBATIONS.
 *
 * GET  /api/ibx-ai/actions?conversationId=  → actions préparées de l'utilisateur
 * POST /api/ibx-ai/actions
 *   { action: "approve", actionId, hash }   → approuve PUIS exécute
 *   { action: "reject",  actionId, reason } → refuse définitivement
 *
 * L'exécution revalide les droits avec la session courante et vérifie
 * l'empreinte du contenu : une approbation ne vaut que pour ce qui a été affiché.
 */

import { HttpError, handleApiError, jsonOk, readJsonBody } from "../../../lib/http";
import {
  approveAndExecute,
  listActions,
  rejectAction,
} from "../../../lib/ibx-ai/actions/actionsService";
import { loadIbxAiSession } from "../../../lib/ibx-ai/context/session";
import { assertIbxAiEnabled } from "../../../lib/ibx-ai/flags";
import { assertIbxAiOperational } from "../../../lib/ibx-ai/settings";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

export async function GET(request: Request): Promise<Response> {
  try {
    assertIbxAiEnabled();
    const session = await loadIbxAiSession(request);

    const url = new URL(request.url);
    const conversationId = url.searchParams.get("conversationId");

    const actions = await listActions(session, conversationId);
    return jsonOk({ actions });
  } catch (error) {
    return handleApiError(error);
  }
}

export async function POST(request: Request): Promise<Response> {
  try {
    assertIbxAiEnabled();

    const session = await loadIbxAiSession(request);
    const body = await readJsonBody(request);

    const kind = String(body.action ?? "").trim();
    const actionId = String(body.actionId ?? "").trim();
    if (!actionId) throw new HttpError(400, "Identifiant d'action manquant.");

    if (kind === "reject") {
      await rejectAction(session, actionId, typeof body.reason === "string" ? body.reason : null);
      return jsonOk({ message: "Action refusée." });
    }

    if (kind !== "approve") {
      throw new HttpError(400, "Action inconnue (attendu : approve ou reject).");
    }

    /* Coupure d'urgence des écritures (en base, sans redéploiement). */
    await assertIbxAiOperational(session.supabase, "write");

    /*
     * IMAGES : le client a envoyé ses photos LOCALES au stockage IBXpress (R2)
     * juste avant cet appel et transmet ici leurs URLs définitives. Aucune
     * image n'est stockée en base : uniquement des références URL.
     */
    const images = Array.isArray(body.images)
      ? (body.images as unknown[])
          .filter((entry): entry is string => typeof entry === "string")
          .map((entry) => entry.trim())
          .filter((entry) => /^https?:\/\//i.test(entry))
          .slice(0, 8)
      : [];

    const outcome = await approveAndExecute(
      session,
      actionId,
      typeof body.hash === "string" && body.hash ? body.hash : null,
      images,
      body.edit,
    );

    return jsonOk({
      message: outcome.message,
      result: outcome.result,
      action: outcome.action,
    });
  } catch (error) {
    return handleApiError(error);
  }
}
