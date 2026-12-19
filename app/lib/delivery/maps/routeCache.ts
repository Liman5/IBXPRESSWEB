/**
 * IBXpress – Livraison : cache court des itinéraires (§4, §13).
 *
 * SERVEUR UNIQUEMENT.
 *
 * Le Web et le mobile rafraîchissent les positions toutes les 30 à 60 secondes.
 * Sans cache, chaque rafraîchissement déclencherait un appel facturé à Routes
 * API, alors que le livreur n'a bougé que de quelques mètres : le tracé est donc
 * mémorisé quelques dizaines de secondes, clé = points arrondis (~110 m).
 *
 * Les échecs sont mémorisés eux aussi (durée plus courte) : quand Google répond
 * `quota` ou tombe, on ne martèle pas l'API à chaque requête utilisateur (§14).
 *
 * Ce cache est un simple `Map` en mémoire de l'instance serveur : aucune donnée
 * n'est persistée et rien ne dépend de lui (le repli géométrique reste possible).
 */

import type { GeoPoint, MapsProvider, RoutePath } from "./types";

/** Durée de conservation d'un itinéraire réussi. */
export const ROUTE_CACHE_TTL_MS = 45_000;
/** Durée de conservation d'un échec (quota, clé, réseau). */
export const ROUTE_CACHE_FAILURE_TTL_MS = 20_000;
/** Nombre maximal d'entrées mémorisées (protection mémoire). */
export const ROUTE_CACHE_MAX_ENTRIES = 200;

interface CacheEntry {
  at: number;
  ttl: number;
  value: RoutePath | null;
}

const store = new Map<string, CacheEntry>();

/** Arrondi ~110 m : deux points plus proches partagent le même itinéraire. */
function q(value: number): number {
  return Math.round(value * 1000) / 1000;
}

export function routeCacheKey(from: GeoPoint, to: GeoPoint): string {
  return `${q(from.lat)},${q(from.lng)}>${q(to.lat)},${q(to.lng)}`;
}

/** Vide le cache (tests et réinitialisation explicite). */
export function resetRouteCache(): void {
  store.clear();
}

/**
 * Itinéraire routier avec tracé, servi depuis le cache quand c'est possible.
 *
 * Le fournisseur n'est interrogé que si l'entrée est absente ou périmée.
 * `null` est une réponse légitime (aucun fournisseur configuré, échec) : les
 * appelants doivent gérer l'absence de tracé, jamais supposer sa présence.
 */
export async function cachedRoutePath(
  provider: MapsProvider,
  from: GeoPoint,
  to: GeoPoint,
  scope = "default",
): Promise<RoutePath | null> {
  if (!provider.routePath) return null;

  const key = `${provider.name}|${scope}|${routeCacheKey(from, to)}`;
  const now = Date.now();
  const hit = store.get(key);

  if (hit && now - hit.at < hit.ttl) return hit.value;

  const value = await provider.routePath(from, to);

  // Purge paresseuse : le cache ne doit jamais grossir sans limite.
  if (store.size >= ROUTE_CACHE_MAX_ENTRIES) {
    const oldest = store.keys().next();
    if (!oldest.done) store.delete(oldest.value);
  }

  store.set(key, {
    at: now,
    ttl: value ? ROUTE_CACHE_TTL_MS : ROUTE_CACHE_FAILURE_TTL_MS,
    value,
  });

  return value;
}
