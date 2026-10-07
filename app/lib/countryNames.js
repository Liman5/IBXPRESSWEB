/**
 * IBXpress – Noms de pays lisibles.
 *
 * Afficher « Expédié depuis : FR » n'apprend rien à un acheteur : il attend
 * « France ». Ce module convertit un code ISO (2 ou 3 lettres) en nom de pays, en
 * français, sans maintenir une table à la main :
 *   * `Intl.DisplayNames` (natif, disponible dans les navigateurs et dans Node)
 *     fournit la traduction officielle ;
 *   * s'il n'est pas disponible, le code est affiché tel quel — jamais un pays
 *     inventé ;
 *   * une valeur déjà écrite en toutes lettres (« France », « Togo ») est rendue
 *     inchangée : la base contient parfois le nom, parfois le code.
 */

/** Résultats mémorisés : la conversion est appelée à chaque rendu de carte produit. */
const CACHE = new Map();

/** Gabarits `Intl.DisplayNames` par langue (l'objet n'est créé qu'une fois). */
const FORMATTERS = new Map();

/** Un code pays est-il plausible (ISO-2 ou ISO-3) ? */
function looksLikeCode(value) {
  return /^[A-Za-z]{2}$|^[A-Za-z]{3}$/.test(value);
}

export function countryName(code, locale = "fr") {
  const raw = typeof code === "string" ? code.trim() : "";
  if (raw.length === 0) return null;
  // Valeur déjà lisible (« France », « Côte d'Ivoire ») : on ne touche à rien.
  if (!looksLikeCode(raw)) return raw;

  const key = `${locale}:${raw.toUpperCase()}`;
  if (CACHE.has(key)) return CACHE.get(key);

  let label = raw.toUpperCase();

  try {
    if (!FORMATTERS.has(locale)) {
      FORMATTERS.set(locale, new Intl.DisplayNames([locale], { type: "region" }));
    }
    label = FORMATTERS.get(locale).of(raw.toUpperCase()) ?? label;
  } catch {
    // Environnement sans `Intl.DisplayNames` : le code reste affiché.
  }

  CACHE.set(key, label);
  return label;
}
