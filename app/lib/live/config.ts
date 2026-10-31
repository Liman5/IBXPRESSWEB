/**
 * IBXpress – Live shopping : configuration LiveKit.
 *
 * REGLE (§33) : les cles LiveKit sont des SECRETS d'infrastructure.
 *  - `LIVEKIT_API_KEY` / `LIVEKIT_API_SECRET` restent côté serveur, sans
 *    prefixe `NEXT_PUBLIC_` : elles ne peuvent donc jamais se retrouver dans un
 *    bundle envoye au navigateur.
 *  - `LIVEKIT_URL` (wss://...) n'est pas un secret : le serveur la renvoie et le
 *    navigateur s'y connecte avec un jeton signe de courte duree.
 *
 * Sans ces variables, le live est simplement DESACTIVE : l'API repond un
 * message clair en francais au lieu de planter au demarrage.
 */

import { HttpError } from "../http";
import { DEFAULT_MAX_VIDEO_HEIGHT } from "./quality";

export interface LiveKitConfig {
  /** URL de signalisation : wss://xxx.livekit.cloud ou wss://live.mondomaine.com */
  url: string;
  apiKey: string;
  apiSecret: string;
  /** Duree de vie d'un jeton, en secondes (court : le jeton sert a ENTRER). */
  tokenTtlSeconds: number;
  /** Plafond de participants dans la salle (diffuseur compris). */
  maxParticipants: number;
  /**
   * Nombre de spectateurs ANONYMES autorises avant d'exiger une connexion.
   * 0 = aucun seuil (les invites peuvent toujours regarder).
   */
  anonymousViewerLimit: number;
  /**
   * Hauteur vidéo maximale autorisée (360..2160). Défaut 1080 : au-delà, le
   * vendeur doit explicitement l'activer et voit un avertissement data/batterie.
   */
  maxVideoHeight: number;
}

/** Duree de vie par defaut d'un jeton d'acces a un live. */
export const DEFAULT_TOKEN_TTL_SECONDS = 600; // 10 minutes
/** Plafond par defaut : protege le serveur et la facture LiveKit. */
export const DEFAULT_MAX_PARTICIPANTS = 100;
/**
 * Seuil d'invites par defaut : au-dela de 30 spectateurs anonymes connectes,
 * une connexion est exigee. Mettre 0 pour desactiver completement le seuil.
 */
export const DEFAULT_ANONYMOUS_VIEWER_LIMIT = 30;

function readInt(name: string, fallback: number, min: number, max: number): number {
  const raw = Number(process.env[name]);
  if (!Number.isFinite(raw)) return fallback;
  return Math.min(Math.max(Math.trunc(raw), min), max);
}

/** Lit la configuration. `null` si le live n'est pas encore configure. */
export function readLiveKitConfig(): LiveKitConfig | null {
  const url = (process.env.LIVEKIT_URL ?? "").trim();
  const apiKey = (process.env.LIVEKIT_API_KEY ?? "").trim();
  const apiSecret = (process.env.LIVEKIT_API_SECRET ?? "").trim();

  if (!url || !apiKey || !apiSecret) return null;

  return {
    url,
    apiKey,
    apiSecret,
    tokenTtlSeconds: readInt(
      "LIVEKIT_TOKEN_TTL_SECONDS",
      DEFAULT_TOKEN_TTL_SECONDS,
      60,
      6 * 60 * 60,
    ),
    maxParticipants: readInt(
      "LIVEKIT_MAX_PARTICIPANTS",
      DEFAULT_MAX_PARTICIPANTS,
      2,
      5000,
    ),
    anonymousViewerLimit: readInt(
      "LIVE_ANONYMOUS_VIEWER_LIMIT",
      DEFAULT_ANONYMOUS_VIEWER_LIMIT,
      0,
      100000,
    ),
    maxVideoHeight: readInt("LIVE_MAX_VIDEO_HEIGHT", DEFAULT_MAX_VIDEO_HEIGHT, 360, 2160),
  };
}

export function isLiveKitConfigured(): boolean {
  return readLiveKitConfig() !== null;
}

/**
 * Message destine a l'utilisateur (et non a un journal technique).
 * Il indique quoi faire, sans jamais reveler de secret.
 */
export const LIVE_NOT_CONFIGURED_MESSAGE =
  "Le live n'est pas encore activé sur IBXpress (configuration LiveKit manquante). " +
  "Ajoutez LIVEKIT_URL, LIVEKIT_API_KEY et LIVEKIT_API_SECRET dans le fichier .env, puis redémarrez le serveur.";

/* ───────────────────────── Feature flag LIVE_ENABLED ─────────────────────── */

/**
 * Le live est-il ouvert au public ?
 *
 * DESACTIVE PAR DEFAUT : tant que `LIVE_ENABLED` n'est pas explicitement mis a
 * `1`, `true`, `yes` ou `on`, aucun ecran de live n'est expose et les routes
 * repondent 503. C'est la position sure avant la mise en production : une
 * fonctionnalite non validee ne doit jamais etre joignable par hasard.
 */
export function isLiveEnabled(): boolean {
  const raw = (process.env.LIVE_ENABLED ?? "").trim().toLowerCase();
  return raw === "1" || raw === "true" || raw === "yes" || raw === "on";
}

export const LIVE_DISABLED_MESSAGE =
  "Le live IBXpress est actuellement désactivé. Cette fonctionnalité sera ouverte prochainement.";

/**
 * Barriere serveur unique : toutes les operations metier du live l'appellent.
 * Une route ajoutee demain qui oublierait le drapeau ne pourrait donc pas
 * exposer le live par accident, puisque le service refuse de travailler.
 */
export function assertLiveEnabled(): void {
  if (!isLiveEnabled()) {
    throw new HttpError(503, LIVE_DISABLED_MESSAGE, { code: "live_disabled" });
  }
}
