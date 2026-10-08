/**
 * IBXpress – Régie publicitaire : ROTATION des bannières (fonction pure).
 *
 * Un emplacement peut porter plusieurs campagnes actives (jusqu'à sa capacité).
 * C'est ici que l'on décide LAQUELLE montrer :
 *   * `round_robin` : chacune son tour — l'ordre change à chaque affichage, donc
 *     sur une journée chaque campagne obtient la même visibilité ;
 *   * `weighted`    : les campagnes de priorité plus élevée sortent plus souvent ;
 *   * `random`      : tirage aléatoire.
 *
 * La même graine (`seed`) produit toujours le même résultat : les tests sont donc
 * reproductibles, et le rendu serveur ne « clignote » pas entre deux requêtes.
 */

export interface RotatableBanner {
  id?: string;
  imageUrl?: string | null;
  priority?: number | string | null;
}

export interface RotationOptions {
  mode?: string;
  seed?: number;
}

/**
 * Générateur pseudo-aléatoire déterministe (petit LCG, suffisant et portable).
 * Les premiers tirages sont ÉCARTÉS : ils sont fortement corrélés à la graine et
 * biaiseraient la rotation (toujours la même campagne servie).
 */
function makeRandom(seed: number): () => number {
  let state = Math.abs(Math.trunc(Number(seed) || 0)) % 2147483647;
  if (state <= 0) state += 2147483646;

  const next = () => {
    state = (state * 16807) % 2147483647;
    return (state - 1) / 2147483646;
  };

  for (let i = 0; i < 8; i += 1) next();

  return next;
}

/** Mélange déterministe (Fisher-Yates) : aucune mutation de la liste d'entrée. */
export function seededShuffle<T>(list: readonly T[], seed: number): T[] {
  const items = Array.isArray(list) ? [...list] : [];
  const random = makeRandom(seed);

  for (let i = items.length - 1; i > 0; i -= 1) {
    const j = Math.floor(random() * (i + 1));
    [items[i], items[j]] = [items[j], items[i]];
  }
  return items;
}

/** Tirage pondéré : la priorité (1..10) sert de poids. */
function weightedPick<T extends RotatableBanner>(list: readonly T[], random: () => number): T {
  const weights = list.map((item) => Math.max(1, Number(item.priority) || 1));
  const total = weights.reduce((sum, value) => sum + value, 0);

  let threshold = random() * total;
  for (let i = 0; i < list.length; i += 1) {
    threshold -= weights[i];
    if (threshold <= 0) return list[i];
  }
  return list[list.length - 1];
}

function usable<T extends RotatableBanner>(banners: readonly T[] | null | undefined): T[] {
  return (Array.isArray(banners) ? banners : []).filter((banner) => banner && banner.imageUrl);
}

/**
 * Sélectionne la bannière à afficher pour un emplacement.
 * Retourne `null` quand il n'y a rien à montrer — jamais un objet vide.
 */
export function pickBannerForRotation<T extends RotatableBanner>(
  banners: readonly T[] | null | undefined,
  { mode = "round_robin", seed = 1 }: RotationOptions = {},
): T | null {
  const list = usable(banners);
  if (list.length === 0) return null;
  if (list.length === 1) return list[0];

  const random = makeRandom(seed);

  if (mode === "weighted") return weightedPick(list, random);
  if (mode === "random") return list[Math.floor(random() * list.length)];

  // round_robin : mélange déterministe puis on prend la première. Comme la graine
  // change à chaque affichage (position dans le temps), chacune passe en tête.
  return seededShuffle(list, seed)[0];
}

/**
 * Ordre d'affichage complet d'un emplacement (utile pour un carrousel) : toutes
 * les campagnes actives, dans l'ordre de rotation.
 */
export function rotationOrder<T extends RotatableBanner>(
  banners: readonly T[] | null | undefined,
  { mode = "round_robin", seed = 1 }: RotationOptions = {},
): T[] {
  const list = usable(banners);
  if (list.length <= 1) return list;

  if (mode === "weighted") {
    // En mode pondéré, l'ordre complet suit la priorité décroissante : le poids
    // agit sur la fréquence de passage en tête, pas sur l'ordre fin.
    return [...list].sort((a, b) => (Number(b.priority) || 1) - (Number(a.priority) || 1));
  }

  return seededShuffle(list, seed);
}
