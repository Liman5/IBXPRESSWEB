/**
 * IBXpress – Live shopping : pont serveur <-> LiveKit.
 *
 * CE MODULE NE TOURNE QUE SUR LE SERVEUR (Route Handlers). Il :
 *  - signe les jetons d'acces (le secret ne quitte jamais ce fichier) ;
 *  - pousse les evenements « produit en vedette » / « chat » aux spectateurs ;
 *  - compte les spectateurs et peut retirer quelqu'un d'une salle.
 *
 * Si LiveKit n'est pas configure, toutes les fonctions se desactivent
 * proprement : le site continue de fonctionner, le live affiche un message
 * clair au lieu d'une erreur technique.
 */

import { AccessToken, DataPacket_Kind, RoomServiceClient } from "livekit-server-sdk";

import { HttpError } from "../http";
import { LIVE_NOT_CONFIGURED_MESSAGE, readLiveKitConfig, type LiveKitConfig } from "./config";
import type { LiveEvent } from "./policy";

/** Sujet des messages de donnees IBXpress (les autres sont ignores). */
export const LIVE_DATA_TOPIC = "ibx-live";

function requireConfig(override?: LiveKitConfig | null): LiveKitConfig {
  const config = override ?? readLiveKitConfig();
  if (!config) throw new HttpError(503, LIVE_NOT_CONFIGURED_MESSAGE);
  return config;
}

/**
 * Le SDK d'administration parle HTTP(S) a l'API LiveKit ; le navigateur parle
 * WebSocket (wss://). Les deux URL designent le MEME serveur : on convertit.
 */
export function adminApiUrl(liveKitUrl: string): string {
  return liveKitUrl.replace(/^ws(s?):\/\//i, "http$1://").replace(/\/+$/, "");
}

function roomClient(config: LiveKitConfig): RoomServiceClient {
  return new RoomServiceClient(adminApiUrl(config.url), config.apiKey, config.apiSecret);
}

export interface LiveTokenInput {
  identity: string;
  displayName: string;
  roomName: string;
  /** true = diffuseur (camera + micro), false = spectateur (lecture seule). */
  canPublish: boolean;
  /** Metadonnees jointes au participant (role, liveId). Jamais de secret. */
  metadata?: Record<string, unknown>;
}

export interface LiveTokenResult {
  token: string;
  url: string;
  expiresIn: number;
}

/**
 * Signe un jeton de courte duree.
 * Un spectateur ne peut NI publier de piste, NI envoyer de message de donnees :
 * il ne peut donc jamais diffuser, meme en modifiant le JavaScript du site.
 *
 * `configOverride` (migration 98) permet de signer avec les cles du CLUSTER
 * attribué au live. Sans lui, la configuration d'environnement est utilisée :
 * c'est le comportement historique, inchangé.
 */
export async function createLiveToken(
  input: LiveTokenInput,
  configOverride?: LiveKitConfig | null,
): Promise<LiveTokenResult> {
  const config = requireConfig(configOverride);

  const at = new AccessToken(config.apiKey, config.apiSecret, {
    identity: input.identity,
    name: input.displayName,
    ttl: config.tokenTtlSeconds,
    metadata: JSON.stringify(input.metadata ?? {}),
  });

  at.addGrant({
    roomJoin: true,
    room: input.roomName,
    canSubscribe: true,
    canPublish: input.canPublish,
    canPublishData: false, // les donnees viennent du serveur uniquement
    canPublishSources: input.canPublish ? undefined : [],
    hidden: false,
  });

  return {
    token: await at.toJwt(),
    url: config.url,
    expiresIn: config.tokenTtlSeconds,
  };
}

/**
 * Envoie un evenement aux personnes presentes dans la salle.
 * N'ECHOUE JAMAIS l'action metier : si la poussee temps reel echoue, la base
 * fait foi et l'interface se resynchronise par sondage.
 */
export async function broadcastLiveEvent(
  roomName: string,
  event: LiveEvent,
  configOverride?: LiveKitConfig | null,
): Promise<boolean> {
  const config = configOverride ?? readLiveKitConfig();
  if (!config) return false;

  try {
    const client = roomClient(config);
    await client.sendData(
      roomName,
      new TextEncoder().encode(JSON.stringify(event)),
      DataPacket_Kind.RELIABLE,
      { topic: LIVE_DATA_TOPIC },
    );
    return true;
  } catch (error) {
    console.warn("[live] diffusion temps réel impossible :", error instanceof Error ? error.message : error);
    return false;
  }
}

/**
 * Nombre de SPECTATEURS connectes (les diffuseurs ne sont pas comptes).
 * Retourne `null` si LiveKit n'est pas joignable : l'appelant affiche alors sa
 * propre estimation plutot qu'un faux « 0 ».
 */
export async function countLiveViewers(
  roomName: string,
  configOverride?: LiveKitConfig | null,
): Promise<number | null> {
  const config = configOverride ?? readLiveKitConfig();
  if (!config) return null;

  try {
    const participants = await roomClient(config).listParticipants(roomName);
    return participants.filter((participant) => participant.permission?.canPublish !== true).length;
  } catch {
    return null;
  }
}

/** Tous les participants (diffuseur compris). `null` si LiveKit est injoignable. */
export async function countLiveParticipants(
  roomName: string,
  configOverride?: LiveKitConfig | null,
): Promise<number | null> {
  const config = configOverride ?? readLiveKitConfig();
  if (!config) return null;

  try {
    const participants = await roomClient(config).listParticipants(roomName);
    return participants.length;
  } catch (error) {
    // Salle pas encore creee : elle est vide, ce n'est pas une panne.
    const message = error instanceof Error ? error.message : "";
    if (/not found|does not exist|404/i.test(message)) return 0;
    return null;
  }
}

/** Spectateurs anonymes connectes (identite `guest:...`). */
export async function countLiveAnonymousViewers(
  roomName: string,
  configOverride?: LiveKitConfig | null,
): Promise<number | null> {
  const config = configOverride ?? readLiveKitConfig();
  if (!config) return null;

  try {
    const participants = await roomClient(config).listParticipants(roomName);
    return participants.filter((participant) => participant.identity.startsWith("guest:")).length;
  } catch {
    return null;
  }
}

/**
 * Cree la salle AVANT le premier participant, avec un plafond de participants.
 *
 * Sans cette etape, LiveKit cree la salle a la volee SANS limite : un lien
 * partage pouvait faire entrer des milliers de personnes. Le plafond est donc
 * pose par le serveur, et la salle est recreee a l'identique si elle a ete
 * fermee entre deux lives.
 */
export async function ensureLiveRoom(
  roomName: string,
  maxParticipants: number,
  configOverride?: LiveKitConfig | null,
): Promise<void> {
  const config = configOverride ?? readLiveKitConfig();
  if (!config) return;

  try {
    await roomClient(config).createRoom({
      name: roomName,
      maxParticipants,
      emptyTimeout: 600,
      departureTimeout: 60,
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    // Cas normal des le 2e participant : la salle existe deja.
    if (/already exists|already_exists|room_exists/i.test(message)) return;
    console.warn("[live] création de salle impossible :", message);
  }
}

/** Retire un participant (spectateur bloqué par le vendeur). */
export async function removeLiveParticipant(
  roomName: string,
  identity: string,
  configOverride?: LiveKitConfig | null,
): Promise<boolean> {
  const config = configOverride ?? readLiveKitConfig();
  if (!config) return false;

  try {
    await roomClient(config).removeParticipant(roomName, identity);
    return true;
  } catch {
    return false;
  }
}

/** Ferme la salle : tous les participants sont deconnectes. */
export async function closeLiveRoom(
  roomName: string,
  configOverride?: LiveKitConfig | null,
): Promise<boolean> {
  const config = configOverride ?? readLiveKitConfig();
  if (!config) return false;

  try {
    await roomClient(config).deleteRoom(roomName);
    return true;
  } catch {
    return false;
  }
}
