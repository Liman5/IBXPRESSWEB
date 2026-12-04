/**
 * Stock produit / variantes : règle UNIQUE partagée par le web et le mobile.
 *
 * Bug d'origine : le web sommait les variantes (`products.stock` ignoré) et
 * annonçait « Out of stock » pour un produit dont les deux couleurs n'avaient pas
 * de stock saisi, alors que le mobile affichait « 30 en stock ».
 *
 * Ces tests verrouillent les trois cas de la règle et empêchent un retour en
 * arrière (une rupture réelle doit rester une rupture).
 */

import test from "node:test";
import assert from "node:assert/strict";

import {
  activeVariants,
  resolveProductStock,
  totalStockOf,
  variantIsAvailable,
  variantStockOf,
  variantsTrackStock,
} from "../../app/lib/products/stock.js";

test("Sans variante : le stock est celui du produit", () => {
  assert.equal(totalStockOf(30, []), 30);
  assert.equal(totalStockOf(30, undefined), 30);
  assert.equal(variantsTrackStock([]), false);
});

test("Variantes sans stock saisi : repli sur le stock du produit (cas Motorola)", () => {
  // Exactement la situation constatée en base : products.stock = 30,
  // variantes « Noir » et « Bleu » à 0.
  const variants = [
    { id: "v1", stock: 0, isActive: true },
    { id: "v2", stock: 0, isActive: true },
  ];

  assert.equal(variantsTrackStock(variants), false);
  assert.equal(totalStockOf(30, variants), 30);
  assert.equal(variantStockOf(variants[0], 30, variants), 30);
  assert.equal(variantStockOf(variants[1], 30, variants), 30);
  assert.equal(variantIsAvailable(variants[0], 30, variants), true);
});

test("Stock ventilé par variante : la somme fait foi et une variante à 0 est en rupture", () => {
  const variants = [
    { id: "v1", stock: 12, isActive: true },
    { id: "v2", stock: 0, isActive: true },
  ];

  assert.equal(variantsTrackStock(variants), true);
  assert.equal(totalStockOf(999, variants), 12);
  assert.equal(variantStockOf(variants[0], 999, variants), 12);
  assert.equal(variantStockOf(variants[1], 999, variants), 0);
  assert.equal(variantIsAvailable(variants[1], 999, variants), false);
});

test("Variantes inactives ignorées dans le total comme dans la disponibilité", () => {
  const variants = [
    { id: "v1", stock: 5, isActive: true },
    { id: "v2", stock: 40, isActive: false },
  ];

  assert.equal(activeVariants(variants).length, 1);
  assert.equal(totalStockOf(0, variants), 5);
  assert.equal(variantIsAvailable(variants[1], 0, variants), false);
});

test("Rupture réelle : produit à 0 sans stock de variante", () => {
  const variants = [
    { id: "v1", stock: 0, isActive: true },
    { id: "v2", stock: 0, isActive: true },
  ];

  assert.equal(totalStockOf(0, variants), 0);
  assert.equal(variantIsAvailable(variants[0], 0, variants), false);
});

test("Valeurs invalides ou négatives : jamais de stock négatif", () => {
  assert.equal(totalStockOf(-5, []), 0);
  assert.equal(totalStockOf("abc", []), 0);
  assert.equal(variantStockOf({ stock: -3 }, 10, []), 10);
  assert.equal(variantStockOf({ stock: "-3" }, 0, []), 0);
});

test("resolveProductStock : forme publiée par l'API (lue par le mobile)", () => {
  const resolved = resolveProductStock(30, [
    { id: "v1", label: "Noir", stock: 0, isActive: true },
    { id: "v2", label: "Bleu", stock: 0, isActive: true },
    { id: "v3", label: "Rouge", stock: 0, isActive: false },
  ]);

  assert.equal(resolved.total, 30);
  assert.equal(resolved.tracksVariantStock, false);
  // Les variantes inactives ne sont pas publiées.
  assert.equal(resolved.variants.length, 2);
  assert.deepEqual(
    resolved.variants.map((variant) => [variant.label, variant.stock, variant.rawStock]),
    [
      ["Noir", 30, 0],
      ["Bleu", 30, 0],
    ],
  );
});
