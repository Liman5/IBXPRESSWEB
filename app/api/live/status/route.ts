/**
 * IBXpress – État PUBLIC de la fonctionnalité live.
 *
 * GET /api/live/status
 *   → { enabled, configured, maxParticipants, anonymousViewerLimit }
 *
 * Utilité : le site web reçoit le drapeau par le layout serveur ; l'application
 * mobile, elle, doit pouvoir savoir AU DÉMARRAGE si le live est ouvert. Cet
 * endpoint ne révèle AUCUN secret (ni clé, ni URL LiveKit) : seulement des
 * booléens et deux plafonds.
 *
 * Il reste accessible même quand le live est désactivé — c'est justement ce qui
 * permet au mobile de masquer l'entrée « Lives » au lieu d'afficher une erreur.
 */

import { handleApiError, jsonOk } from "../../../lib/http";
import { isLiveEnabled, isLiveKitConfigured, readLiveKitConfig } from "../../../lib/live/config";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function GET(): Promise<Response> {
  try {
    const config = readLiveKitConfig();

    return jsonOk({
      enabled: isLiveEnabled(),
      configured: isLiveKitConfigured(),
      maxParticipants: config?.maxParticipants ?? null,
      anonymousViewerLimit: config?.anonymousViewerLimit ?? null,
    });
  } catch (error) {
    return handleApiError(error);
  }
}
