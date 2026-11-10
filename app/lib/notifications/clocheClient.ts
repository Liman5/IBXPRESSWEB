/**
 * IBXpress – Cloche : lecture paginée + cache local (Phase 4).
 *
 * OBJECTIF DE PERFORMANCE — la cloche doit s'ouvrir INSTANTANÉMENT :
 *   1. on affiche tout de suite la dernière page connue (cache local) ;
 *   2. on interroge ensuite le serveur en silence (une seule page de 20) ;
 *   3. on ne re-rend que si quelque chose a réellement changé.
 *
 * GARDE-FOUS :
 *   - Supabase reste la SEULE source de vérité : le cache est un affichage
 *     provisoire, jamais une décision (aucune action n'est faite hors ligne) ;
 *   - le cache est lié à l'utilisateur (`ibx_cloche_v1_<userId>`) : deux comptes
 *     sur le même navigateur ne se mélangent jamais ;
 *   - il expire (60 s) et il est effacé à la déconnexion ;
 *   - les fonctions pures (fraîcheur, fusion, comparaison) sont testées hors
 *     navigateur : `tests/notifications/clocheCache.test.ts`.
 */

export interface ClocheItemView {
  id: string;
  eventKey: string;
  category: string | null;
  title: string;
  body: string;
  imageUrl: string | null;
  deepLink: string | null;
  isRead: boolean;
  priority: string | null;
  createdAt: string;
  expireAt: string | null;
  /** true = notification de félicitations (confettis à l'affichage). */
  celebrate?: boolean;
}

export interface ClochePageView {
  items: ClocheItemView[];
  nextCursor: string | null;
  unread: number;
}

/** Durée pendant laquelle le cache est considéré comme « frais ». */
export const CLOCHE_CACHE_TTL_MS = 60_000;

const CACHE_PREFIX = "ibx_cloche_v1";

/** Clé de stockage propre à l'utilisateur (jamais partagée entre comptes). */
export function clocheCacheKey(userId: string | null | undefined): string {
  const id = typeof userId === "string" ? userId.trim() : "";
  return id.length > 0 ? `${CACHE_PREFIX}_${id}` : `${CACHE_PREFIX}_anonyme`;
}

/** Convertit une date (nombre, ISO ou « null ») en horodatage sûr. */
function toTimestamp(value: number | string | null | undefined): number | null {
  if (value === null || value === undefined || value === "") return null;
  const parsed = typeof value === "string" ? Date.parse(value) : Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

/** Le cache est-il encore utilisable ? (date invalide ⇒ non) */
export function isClocheCacheFresh(
  savedAt: number | string | null | undefined,
  now: number = Date.now(),
  ttlMs: number = CLOCHE_CACHE_TTL_MS,
): boolean {
  const saved = toTimestamp(savedAt);
  if (saved === null) return false;
  const age = now - saved;
  return age >= 0 && age <= ttlMs;
}

/** Fusionne deux pages sans doublon, en conservant l'ordre d'arrivée. */
export function mergeClocheItems(
  current: readonly ClocheItemView[],
  incoming: readonly ClocheItemView[],
): ClocheItemView[] {
  const seen = new Set<string>();
  const merged: ClocheItemView[] = [];

  for (const item of [...current, ...incoming]) {
    if (!item || typeof item.id !== "string" || item.id.length === 0) continue;
    if (seen.has(item.id)) continue;
    seen.add(item.id);
    merged.push(item);
  }
  return merged;
}

/**
 * La nouvelle page apporte-t-elle un changement visible ?
 * Évite un rendu inutile (et donc un scintillement) à chaque ouverture.
 */
export function clocheChanged(current: ClochePageView | null, next: ClochePageView): boolean {
  if (!current) return true;
  if (current.unread !== next.unread) return true;
  if (current.items.length !== next.items.length) return true;

  const currentIds = current.items.map((item) => item.id).join("|");
  const nextIds = next.items.map((item) => item.id).join("|");
  if (currentIds !== nextIds) return true;

  /* Même liste : seul un changement d'état « lu / non lu » justifie un rendu. */
  return current.items.some((item, index) => item.isRead !== next.items[index]?.isRead);
}

/** Âge lisible du cache (« à l'instant », « il y a 3 min »). */
export function describeClocheCacheAge(
  savedAt: number | string | null | undefined,
  now: number = Date.now(),
): string {
  const saved = toTimestamp(savedAt);
  if (saved === null) return "";
  const minutes = Math.floor(Math.max(0, now - saved) / 60_000);
  if (minutes < 1) return "à l'instant";
  if (minutes === 1) return "il y a 1 min";
  return `il y a ${minutes} min`;
}

interface StoredCloche {
  page: ClochePageView;
  savedAt: number;
}

/** Lit le cache (navigateur uniquement). Toute erreur ⇒ null. */
export function readClocheCache(userId: string | null | undefined): StoredCloche | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.localStorage.getItem(clocheCacheKey(userId));
    if (!raw) return null;
    const parsed = JSON.parse(raw) as StoredCloche;
    if (!parsed || !Array.isArray(parsed.page?.items)) return null;
    return { page: { ...parsed.page, items: parsed.page.items }, savedAt: Number(parsed.savedAt) };
  } catch {
    return null;
  }
}

/** Écrit le cache (navigateur uniquement). Silencieux en cas d'échec. */
export function writeClocheCache(userId: string | null | undefined, page: ClochePageView): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(
      clocheCacheKey(userId),
      JSON.stringify({ page, savedAt: Date.now() } satisfies StoredCloche),
    );
  } catch {
    /* quota plein ou navigation privée : la cloche fonctionne sans cache */
  }
}

/** Efface le cache (déconnexion, changement de compte). */
export function clearClocheCache(userId: string | null | undefined): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.removeItem(clocheCacheKey(userId));
  } catch {
    /* sans conséquence */
  }
}
