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
      /*
       * DISPONIBILITÉ RÉELLE DU SERVEUR DE DIFFUSION.
       *
       * `configured` dit seulement que les clés existent. Si le cluster LiveKit
       * n'est pas encore raccordé (ou tombe), la scène restait bloquée sur
       * « Connexion à la vidéo… » indéfiniment. On sonde donc l'hôte LiveKit
       * (1,2 s max, résultat gardé 60 s) : l'application sait qu'elle doit
       * afficher les PRÉSENTATIONS PRODUIT au lieu d'un direct impossible.
       */
      livekitReachable: config ? await probeLiveKit(config.url) : false,
    });
  } catch (error) {
    return handleApiError(error);
  }
}

/** Cache court : évite de sonder LiveKit à chaque ouverture de l'application. */
let probeCache: { at: number; reachable: boolean } | null = null;
const PROBE_TTL_MS = 60_000;

/**
 * Le serveur LiveKit répond-il ? On interroge son endpoint HTTP(S) : livekit.cloud
 * répond à la racine. Toute erreur ou tout délai dépassé = non joignable.
 */
async function probeLiveKit(signalingUrl: string): Promise<boolean> {
  if (probeCache && Date.now() - probeCache.at < PROBE_TTL_MS) return probeCache.reachable;

  const httpUrl = String(signalingUrl)
    .replace(/^wss:/i, "https:")
    .replace(/^ws:/i, "http:");

  let reachable = false;
  try {
    const response = await fetch(httpUrl, {
      method: "GET",
      cache: "no-store",
      signal: AbortSignal.timeout(1200),
    });
    reachable = response.status < 500;
  } catch {
    reachable = false;
  }

  probeCache = { at: Date.now(), reachable };
  return reachable;
}
