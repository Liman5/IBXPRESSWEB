/**
 * IBXpress – recommandations de produits (web), calcul LOCAL.
 *
 * Aucun appel réseau, aucune donnée inventée : le classement se fait sur le
 * catalogue réel déjà chargé, à partir de ce que la personne connaît déjà
 * (favoris + produits récemment consultés) :
 *   1. mêmes catégories que ses favoris / consultations,
 *   2. puis les produits les plus vendus,
 *   3. puis les mieux notés.
 * Les produits déjà vus ou déjà en favori sont exclus.
 *
 * Quand l'IA de recommandation sera branchée, seule cette fonction changera :
 * les écrans n'auront pas à bouger.
 */

const MAX_CATEGORY_BOOST = 1000;

/**
 * @param {{products: Array<object>, recentIds?: string[], favoriteIds?: string[], limit?: number}} input
 * @returns {Array<object>} produits recommandés (du plus pertinent au moins pertinent)
 */
export function buildRecommendations({
  products = [],
  recentIds = [],
  favoriteIds = [],
  limit = 8,
} = {}) {
  const known = new Set([...recentIds, ...favoriteIds].map(String));

  const categories = new Set();
  for (const product of products) {
    if (!known.has(String(product?.id))) continue;
    const category = typeof product?.category === "string" ? product.category : "";
    if (category) categories.add(category);
  }

  const score = (product) => {
    const sameCategory = categories.has(product?.category) ? MAX_CATEGORY_BOOST : 0;
    const sold = Number(product?.sold) || 0;
    const rating = Number(product?.rating) || 0;
    const reviews = Number(product?.reviewCount) || 0;
    return sameCategory + sold + rating * 10 + reviews * 0.5;
  };

  return products
    .filter((product) => product && !known.has(String(product.id)))
    .slice()
    .sort((a, b) => score(b) - score(a))
    .slice(0, Math.max(0, limit));
}

export default buildRecommendations;
