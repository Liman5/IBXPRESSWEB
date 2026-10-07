/**
 * Note par produit : la SEULE source réelle est la table `reviews`.
 *
 * `products.rating` (et `seller_profiles.rating`) ne sont alimentés par aucun
 * code de la plateforme : s'y fier affichait « 0.0 » et cinq étoiles vides,
 * même quand des avis existaient. Ces tests verrouillent le calcul (moyenne,
 * nombre d'avis, aucune note inventée).
 */

import test from "node:test";
import assert from "node:assert/strict";

import {
  indexRatingByProduct,
  mapSellerRow,
} from "../../app/lib/products/marketplaceCatalog.js";

test("Note par produit : moyenne et nombre d'avis réels", () => {
  const map = indexRatingByProduct([
    { product_id: "p1", rating: 5 },
    { product_id: "p1", rating: 4 },
    { product_id: "p2", rating: 3 },
  ]);

  assert.equal(map.get("p1")?.count, 2);
  assert.equal(map.get("p1")?.rating, 4.5);
  assert.equal(map.get("p2")?.count, 1);
  assert.equal(map.get("p2")?.rating, 3);
});

test("Note par produit : aucune note inventée sans avis", () => {
  // Une note à 0 (ou absente) n'est pas un avis : le produit reste sans note.
  const map = indexRatingByProduct([
    { product_id: "p3", rating: 0 },
    { product_id: "p4", rating: null },
  ]);

  assert.equal(map.has("p3"), false);
  assert.equal(map.has("p4"), false);
  assert.equal(map.size, 0);
});

test("Note par produit : lignes invalides ignorées et arrondi à 1 décimale", () => {
  const map = indexRatingByProduct([
    { product_id: "p1", rating: 5 },
    { product_id: "p1", rating: 5 },
    { product_id: "p1", rating: 4 },
    { product_id: null, rating: 5 },
    { product_id: "p5", rating: "abc" },
  ]);

  // (5 + 5 + 4) / 3 = 4,666… → 4,7
  assert.equal(map.get("p1")?.rating, 4.7);
  assert.equal(map.get("p1")?.count, 3);
  assert.equal(map.size, 1);
});

test("Note par produit : aucune ligne lue", () => {
  assert.equal(indexRatingByProduct([]).size, 0);
  assert.equal(indexRatingByProduct(undefined).size, 0);
});

test("Vendeur : ventes et note calculées priment sur les colonnes jamais écrites", () => {
  const mapped = mapSellerRow(
    { id: "s1", shop_name: "Boutique IBXpress", total_sales: 0, rating: 0 },
    3,
    { sales: 42, rating: 4.7, reviewCount: 9 },
  );

  assert.equal(mapped.sales, 42);
  assert.equal(mapped.rating, 4.7);
  assert.equal(mapped.reviewCount, 9);
  assert.equal(mapped.productCount, 3);
});

test("Vendeur : sans statistiques calculées, aucune valeur inventée", () => {
  const mapped = mapSellerRow({ id: "s2", total_sales: 0, rating: 0 }, 0);

  assert.equal(mapped.sales, 0);
  assert.equal(mapped.rating, 0);
  assert.equal(mapped.reviewCount, 0);
});
