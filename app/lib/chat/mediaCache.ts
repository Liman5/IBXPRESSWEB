import { fetchAttachmentUrl } from "./client";

/**
 * IBXpress – Chat : cache des URL signées des médias (web).
 *
 * POURQUOI : chaque média du fil vit dans le bucket PRIVÉ. Son URL est signée et
 * n'est valable que 5 minutes ; sans cache, chaque rendu (défilement, retour
 * dans le fil, ouverture d'une image) redemandait une signature au serveur, puis
 * le téléphone/navigateur re-téléchargeait le fichier — des requêtes inutiles
 * pour des vidéos et des vocaux déjà vus.
 *
 * CE QUI EST MIS EN CACHE : l'URL signée, par `objectKey`, pendant 4 minutes
 * (marge de 60 s sous la validité de la signature). Comme l'URL reste la même,
 * le cache HTTP du navigateur réutilise aussi les octets de l'image.
 *
 * CE QUI N'EST PAS FAIT : télécharger les octets en JavaScript. Le bucket privé
 * n'accorde pas forcément de CORS au navigateur : un `fetch()` y échouerait et
 * rendrait l'image invisible. On reste donc sur une balise `<img>`/`<audio>`,
 * qui n'est pas soumise au CORS.
 */

/** Durée de réutilisation : la signature vit 5 min, on garde 4 min. */
export const ATTACHMENT_URL_TTL_MS = 4 * 60 * 1000;

/** Plafond d'entrées : un fil de 50 messages reste largement couvert. */
export const ATTACHMENT_CACHE_MAX = 80;

interface CacheEntry {
  url: string;
  at: number;
}

const cache = new Map<string, CacheEntry>();
/** Requêtes en cours : deux bulles identiques ne demandent qu'une signature. */
const inFlight = new Map<string, Promise<string | null>>();

/** URL encore valable pour cette clé, sinon `null`. */
export function peekAttachmentUrl(objectKey: string, now: number = Date.now()): string | null {
  if (!objectKey) return null;
  const entry = cache.get(objectKey);
  if (!entry) return null;
  if (now - entry.at > ATTACHMENT_URL_TTL_MS) {
    cache.delete(objectKey);
    return null;
  }
  return entry.url;
}

/** Mémorise une URL signée (et évince l'entrée la plus ancienne au-delà du plafond). */
export function cacheAttachmentUrl(
  objectKey: string,
  url: string,
  now: number = Date.now(),
): void {
  if (!objectKey || !url) return;
  cache.delete(objectKey);
  cache.set(objectKey, { url, at: now });

  while (cache.size > ATTACHMENT_CACHE_MAX) {
    const oldest = cache.keys().next().value;
    if (oldest === undefined) break;
    cache.delete(oldest);
  }
}

/** Vide le cache (déconnexion, changement de compte). */
export function clearAttachmentUrlCache(): void {
  cache.clear();
  inFlight.clear();
}

/**
 * URL d'une pièce jointe : cache d'abord, serveur seulement si nécessaire.
 * `loader` est injectable pour les tests (aucun appel réseau).
 */
export async function resolveAttachmentUrl(
  objectKey: string,
  loader: (key: string) => Promise<string | null> = fetchAttachmentUrl,
): Promise<string | null> {
  const cached = peekAttachmentUrl(objectKey);
  if (cached) return cached;

  const pending = inFlight.get(objectKey);
  if (pending) return pending;

  const request = (async () => {
    try {
      const signed = await loader(objectKey);
      if (signed) cacheAttachmentUrl(objectKey, signed);
      return signed;
    } catch {
      return null;
    } finally {
      inFlight.delete(objectKey);
    }
  })();

  inFlight.set(objectKey, request);
  return request;
}
