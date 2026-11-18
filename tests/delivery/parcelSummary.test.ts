/**
 * Espace livreur – fiche colis : ce qu'il peut savoir, et ce qu'il ne peut pas.
 *
 * Vérifie la seule logique de décision : catégorie générale (jamais le contenu
 * commercial exact), taille, mentions de manipulation, compteurs et valeur.
 */

import test from "node:test";
import assert from "node:assert/strict";

import {
  buildDriverParcelSummary,
  classifyParcelCategory,
  describeParcelSize,
  normalizeParcelText,
} from "../../app/lib/delivery/parcelSummary";

test("catégorie : un téléphone est classé « Électronique »", () => {
  const category = classifyParcelCategory("Téléphone Samsung Galaxy A12");
  assert.equal(category.code, "electronics");
  assert.equal(category.label, "Électronique");
});

test("catégorie : accents et majuscules sont normalisés", () => {
  assert.equal(normalizeParcelText("  CRÈME  de   coco "), "creme de coco");
  assert.equal(classifyParcelCategory("CRÈME de coco").code, "cosmetics");
});

test("catégorie : vêtements reconnus", () => {
  assert.equal(classifyParcelCategory("Robe en pagne + sandales").label, "Vêtements");
});

test("catégorie : sans description, aucun contenu n'est supposé", () => {
  const category = classifyParcelCategory(null);
  assert.equal(category.code, "unspecified");
  assert.equal(category.label, "Colis");
});

test("catégorie : description inconnue → libellé neutre", () => {
  const category = classifyParcelCategory("carton divers scellé");
  assert.equal(category.code, "other");
  assert.equal(category.label, "Colis");
});

test("taille : déduite du poids, jamais inventée", () => {
  assert.equal(describeParcelSize(1.5).code, "small");
  assert.equal(describeParcelSize(5).code, "medium");
  assert.equal(describeParcelSize(25).code, "large");
  assert.equal(describeParcelSize(40).code, "bulky");
  assert.equal(describeParcelSize(null).code, "unknown");
  assert.equal(describeParcelSize(0).label, "Taille non précisée");
});

test("fiche colis : un seul objet lisible, sans le texte du vendeur", () => {
  const summary = buildDriverParcelSummary({
    description: "Téléphone Samsung Galaxy A12 — neuf sous emballage",
    weightKg: 1,
    isFragile: true,
    value: 120000,
    itemCount: 1,
    productCount: 1,
  });

  assert.equal(summary.headline, "Colis électronique — petit — fragile");
  assert.equal(summary.categoryLabel, "Électronique");
  assert.equal(summary.sizeLabel, "Petit");
  assert.deepEqual(summary.handling, ["Fragile", "Manipulation délicate"]);
  assert.equal(summary.itemCount, 1);
  assert.equal(summary.value, 120000);

  // Aucun contenu commercial exact ne sort de ce module.
  const serialized = JSON.stringify(summary);
  assert.equal(serialized.includes("Samsung"), false);
  assert.equal(serialized.includes("emballage"), false);
});

test("fiche colis : mentions de manipulation calculées", () => {
  const heavy = buildDriverParcelSummary({
    description: "matelas",
    weightKg: 25,
    isFragile: false,
    value: 0,
  });
  assert.deepEqual(heavy.handling, ["Lourd"]);

  const bulky = buildDriverParcelSummary({
    description: "frigo",
    weightKg: 45,
    isFragile: false,
    value: 0,
  });
  assert.deepEqual(bulky.handling, ["Lourd", "Volumineux"]);
});

test("fiche colis : compteurs et valeur jamais négatifs", () => {
  const summary = buildDriverParcelSummary({
    description: "riz",
    weightKg: null,
    isFragile: false,
    value: -5,
    itemCount: 0,
    productCount: 0,
  });

  assert.equal(summary.itemCount, null);
  assert.equal(summary.productCount, null);
  assert.equal(summary.value, 0);
  assert.equal(summary.weightKg, null);
  assert.equal(summary.headline, "Colis alimentation");
});
