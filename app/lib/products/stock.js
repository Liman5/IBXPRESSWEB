/**
 * IBXpress – STOCK d'un produit : RÈGLE UNIQUE, partagée par le web ET le mobile.
 *
 * POURQUOI CE MODULE
 * ------------------
 * Le web calculait le stock UNIQUEMENT à partir des variantes
 * (`sum(variantes.stock)`) alors que le mobile affichait `products.stock`. Pour un
 * produit vendu en deux couleurs dont les lignes de variantes n'ont pas de stock
 * saisi (0), le web annonçait « Out of stock » et bloquait l'achat, tandis que le
 * mobile affichait « 30 en stock » et grisait les deux couleurs. Les deux pages
 * se contredisaient sur le MÊME produit.
 *
 * RÈGLE RETENUE (une seule, ci-dessous)
 * -------------------------------------
 *   1. Aucune variante active        → stock du produit (`products.stock`).
 *   2. Variantes actives, dont AU MOINS UNE a un stock > 0
 *                                    → la somme des stocks des variantes actives
 *                                      (le vendeur suit le stock par variante) ;
 *                                      une variante à 0 est alors réellement en
 *                                      rupture.
 *   3. Variantes actives mais TOUTES à 0
 *                                    → le vendeur n'a pas ventilé son stock :
 *                                      on retombe sur `products.stock`, et chaque
 *                                      variante reste disponible dans la limite de
 *                                      ce stock produit.
 *
 * Le cas 3 est celui du produit qui posait problème : `products.stock = 30`,
 * variantes « Noir » et « Bleu » à 0. Le vendeur a saisi son stock au niveau du
 * produit ; la ventilation par couleur n'existe pas encore.
 *
 * Module PUR (aucune dépendance réseau) : utilisé par le catalogue, la fiche
 * produit, l'API publique des variantes (lue par le mobile) et les tests.
 */

/** Stock utilisable d'une valeur quelconque : entier >= 0, jamais négatif. */
function toStock(value) {
  const parsed = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(parsed)) return 0;
  return Math.max(0, Math.trunc(parsed));
}

/** Variantes réellement proposées à l'acheteur (les inactives sont ignorées). */
export function activeVariants(variants) {
  if (!Array.isArray(variants)) return [];
  return variants.filter((variant) => variant && variant.isActive !== false);
}

/**
 * Le vendeur suit-il le stock PAR VARIANTE ?
 * Vrai dès qu'une variante active porte un stock strictement positif.
 */
export function variantsTrackStock(variants) {
  return activeVariants(variants).some((variant) => toStock(variant.stock) > 0);
}

/** Stock total affiché (et vendable) pour un produit. */
export function totalStockOf(productStock, variants) {
  const list = activeVariants(variants);
  if (list.length === 0) return toStock(productStock);
  if (!variantsTrackStock(list)) return toStock(productStock);
  return list.reduce((sum, variant) => sum + toStock(variant.stock), 0);
}

/**
 * Stock disponible d'UNE variante.
 * `productStock` et `variants` sont ceux du produit (la liste complète).
 * Une variante désactivée par le vendeur n'est JAMAIS achetable (stock 0).
 */
export function variantStockOf(variant, productStock, variants) {
  if (!variant || variant.isActive === false) return 0;
  const list = activeVariants(variants);
  if (!variantsTrackStock(list)) return toStock(productStock);
  return toStock(variant.stock);
}

/** Une variante est-elle achetable ? */
export function variantIsAvailable(variant, productStock, variants) {
  return variantStockOf(variant, productStock, variants) > 0;
}

/**
 * Forme prête à publier : chaque variante porte son stock RÉSOLU (`stock`), son
 * stock saisi (`rawStock`) et le total du produit. Utilisée par l'API publique
 * `/api/products/{id}/variants`, donc lue par l'application mobile : les deux
 * plateformes consomment alors exactement le même calcul.
 */
export function resolveProductStock(productStock, variants) {
  const list = activeVariants(variants);
  const tracksVariantStock = variantsTrackStock(list);
  const total = totalStockOf(productStock, list);

  return {
    total,
    tracksVariantStock,
    variants: list.map((variant) => ({
      ...variant,
      rawStock: toStock(variant.stock),
      stock: variantStockOf(variant, productStock, list),
    })),
  };
}
