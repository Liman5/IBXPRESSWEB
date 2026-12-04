/**
 * IBXpress – VISIBILITÉ PUBLIQUE d'un produit : RÈGLE UNIQUE (web + mobile).
 *
 * Un produit n'est PUBLIC que si les QUATRE conditions sont réunies :
 *   1. il est actif (`products.is_active`) — filtré à la lecture ;
 *   2. son vendeur est public : `seller_profiles.application_status = 'approved'`
 *      ET `is_banned = false` (ni refusé, ni suspendu, ni banni) ;
 *   3. il possède AU MOINS une image (média R2, colonne historique `images` ou
 *      `image_url`) ;
 *   4. il reste du stock — selon la règle partagée `./stock.js` : stock produit
 *      quand les variantes ne sont pas ventilées, somme des variantes sinon.
 *
 * Ce module est PUR (aucun réseau) et sert :
 *   * au catalogue web (`marketplaceCatalog.js`) — donc à l'accueil, aux
 *     catégories, aux ventes flash, aux produits similaires, à la fiche produit
 *     et aux carrousels ;
 *   * à la recherche (`catalogSearchService.ts`) ;
 *   * à la boutique publique (`/api/shops/{sellerId}`) ;
 *   * à l'espace vendeur, pour expliquer POURQUOI un produit n'est pas public.
 *
 * MIROIR MOBILE : `C:\IBXpressMobile\src\features\catalog\visibility.ts`
 * (mêmes règles, mêmes libellés). Toute évolution doit être faite des deux côtés.
 */

import { totalStockOf } from "./stock";

/** Motifs pour lesquels un produit n'est pas public. */
export const VISIBILITY_BLOCKERS = {
  SELLER: "seller",
  IMAGE: "image",
  STOCK: "stock",
};

/** Libellés lisibles (espace vendeur, page d'un produit non public). */
export const BLOCKER_LABELS = {
  seller: "Vendeur non approuvé",
  image: "Aucune image",
  stock: "Rupture de stock",
};

/**
 * Le vendeur est-il public ?
 * Tolérant : un vendeur NON résolu (vitrine de démonstration) n'est pas masqué ;
 * seuls un statut explicite différent de « approved » ou un bannissement
 * excluent la boutique.
 */
export function sellerIsPublic(seller) {
  if (!seller) return true;
  if (seller.isBanned === true || seller.is_banned === true) return false;
  if (seller.banned === true) return false;

  const status = seller.applicationStatus ?? seller.application_status ?? null;
  if (status === null || status === undefined || status === "") return true;
  return String(status) === "approved";
}

/** Toutes les images exploitables d'un produit (dédoublonnées). */
export function productImageUrls(product) {
  const urls = [];
  if (Array.isArray(product?.images)) {
    for (const url of product.images) {
      if (typeof url === "string" && url.trim().length > 0) urls.push(url);
    }
  }
  if (typeof product?.image === "string" && product.image.trim().length > 0) {
    urls.push(product.image);
  }
  if (typeof product?.imageUrl === "string" && product.imageUrl.trim().length > 0) {
    urls.push(product.imageUrl);
  }
  return [...new Set(urls)];
}

/** Le produit a-t-il au moins une image ? (condition 3) */
export function productHasImage(product) {
  return productImageUrls(product).length > 0;
}

/**
 * Stock public d'un produit (condition 4).
 *
 * ⚠️ `totalStock` n'est qu'un CACHE recalculé après lecture des variantes
 * (il vaut 0 par défaut dans le catalogue mobile). S'en servir en priorité
 * faisait passer tous les produits SANS variante pour des ruptures de stock
 * (`0 ?? stock` ne retombe jamais sur `stock`). La référence est `stock`.
 */
export function productTotalStock(product) {
  if (!product) return 0;
  const variants = Array.isArray(product.variants) ? product.variants : [];
  if (variants.length > 0) return totalStockOf(product.stock, variants);

  const stock = Number(product.stock);
  if (Number.isFinite(stock)) return Math.max(0, Math.trunc(stock));

  const fallback = Number(product.totalStock ?? 0);
  return Number.isFinite(fallback) ? Math.max(0, Math.trunc(fallback)) : 0;
}

/**
 * Motifs pour lesquels un produit n'est pas public (vide = public).
 * @returns {string[]} combinaison de `visibilityBlockers.SELLER|IMAGE|STOCK`
 */
export function publicationBlockers(product, seller) {
  const blockers = [];
  if (!sellerIsPublic(seller)) blockers.push(VISIBILITY_BLOCKERS.SELLER);
  if (!productHasImage(product)) blockers.push(VISIBILITY_BLOCKERS.IMAGE);
  if (productTotalStock(product) <= 0) blockers.push(VISIBILITY_BLOCKERS.STOCK);
  return blockers;
}

/** Le produit peut-il apparaître dans un espace public ? */
export function isPublicProduct(product, seller) {
  return publicationBlockers(product, seller).length === 0;
}

/** Libellés des motifs, dans l'ordre, pour l'affichage vendeur. */
export function blockerLabels(blockers) {
  return (blockers ?? []).map((blocker) => BLOCKER_LABELS[blocker] ?? blocker);
}

/**
 * Filtre une liste de produits avec la résolution du vendeur.
 * @param {Array} products catalogue mappé (avec `sellerId`)
 * @param {(sellerId: string) => object|null} sellerOf résolution du vendeur
 */
export function filterPublicProducts(products, sellerOf) {
  return (products ?? []).filter((product) =>
    isPublicProduct(product, sellerOf ? sellerOf(product.sellerId) : null),
  );
}
