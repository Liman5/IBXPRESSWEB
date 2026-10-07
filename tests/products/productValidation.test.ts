/**
 * §5, §6, §7 – Validation serveur du produit vendeur : champs, attributs,
 * variantes (aucune catégorie codée en dur).
 */

import test from "node:test";
import assert from "node:assert/strict";

import {
  sanitizeAttributes,
  sanitizeVariants,
  validateProductInput,
} from "../../app/lib/products/productValidation";
import { indexVariantsByProduct, variantLabel } from "../../app/lib/products/variantIndex";

const BASE = {
  name: "T-shirt coton bio",
  category: "Fashion",
  price: 8500,
};

test("un produit minimal valide est accepté avec des valeurs sûres", () => {
  const result = validateProductInput(BASE);

  assert.equal(result.ok, true);
  assert.equal(result.value?.name, "T-shirt coton bio");
  assert.equal(result.value?.price, 8500);
  assert.equal(result.value?.stock, 0);
  assert.equal(result.value?.is_active, true);
  assert.equal(result.value?.free_shipping, false);
  assert.equal(result.value?.carousel_autoplay, true);
  assert.deepEqual(result.value?.attributes, {});
  assert.deepEqual(result.variants, []);
});

test("les champs obligatoires et les bornes sont contrôlés", () => {
  assert.equal(validateProductInput({ ...BASE, name: "a" }).ok, false);
  assert.equal(validateProductInput({ ...BASE, category: "CategorieInventee" }).ok, false);
  assert.equal(validateProductInput({ ...BASE, price: 0 }).ok, false);
  assert.equal(validateProductInput({ ...BASE, stock: -5 }).ok, false);
  assert.equal(validateProductInput({ ...BASE, deliveryDays: 400 }).ok, false);
  assert.equal(validateProductInput({ ...BASE, shippingCost: -1 }).ok, false);

  // Prix barré incohérent : refusé (il doit être supérieur au prix de vente).
  assert.equal(validateProductInput({ ...BASE, oldPrice: 5000 }).ok, false);
  assert.equal(validateProductInput({ ...BASE, oldPrice: 12000 }).ok, true);
});

test("§6 – les attributs sont libres, normalisés et bornés", () => {
  const attributes = sanitizeAttributes({
    "Matière": "coton bio",
    "Capacité": "128 Go",
    "clé invalide!": "ignorée",
    vide: "   ",
  });

  assert.equal(attributes.matiere, "coton bio");
  assert.equal(attributes.capacite, "128 Go");
  assert.equal(attributes["clé_invalide!"], undefined);
  assert.equal(attributes.vide, undefined);
});

test("§6 – les variantes couvrent toutes les catégories (aucune en dur)", () => {
  // Les variantes sont normalisées en colonnes de base (snake_case) par le serveur.
  const variants = sanitizeVariants([
    // Vêtement : couleur + taille
    { option1Name: "Couleur", option1Value: "Noir", option2Name: "Taille", option2Value: "M", stock: 10 },
    // Chaussure : pointure seule
    { option1Name: "Pointure", option1Value: "42", stock: 4 },
    // Électronique : capacité
    { option1Name: "Capacité", option1Value: "128 Go", price: 250000, sku: "PHONE-128" },
    // Ligne vide : ignorée
    { option1Value: "  ", stock: 3 },
  ]);

  assert.equal(variants.length, 3);

  assert.equal(variants[0].option1_value, "Noir");
  assert.equal(variants[0].option2_value, "M");
  assert.equal(variants[0].stock, 10);
  assert.equal(variants[0].position, 0);

  assert.equal(variants[1].option1_name, "Pointure");
  assert.equal(variants[1].option1_value, "42");

  assert.equal(variants[2].price, 250000);
  assert.equal(variants[2].sku, "PHONE-128");
  assert.equal(variants[2].stock, 0);

  // Les positions restent ordonnées pour l'affichage.
  assert.deepEqual(
    variants.map((variant) => variant.position),
    [0, 1, 2],
  );
});

test("les variantes sont refusées si elles n'ont aucune valeur", () => {
  assert.deepEqual(sanitizeVariants([{ option1Name: "Taille", option2Name: "Couleur" }]), []);
  assert.deepEqual(sanitizeVariants("pas un tableau"), []);
  assert.deepEqual(sanitizeVariants(null), []);
});

/* ───────────── §11 – Indexation des variantes pour le catalogue ───────────── */

test("les variantes sont regroupées par produit, dans l'ordre d'affichage", () => {
  const map = indexVariantsByProduct([
    { id: "v2", product_id: "p1", option1_value: "M", position: 1, stock: 5 },
    { id: "v1", product_id: "p1", option1_value: "S", position: 0, stock: 3 },
    { id: "v3", product_id: "p2", option1_value: "42", position: 0, stock: 7 },
    // Variante désactivée : exclue du catalogue.
    { id: "v4", product_id: "p1", option1_value: "XL", position: 2, stock: 1, is_active: false },
  ]);

  assert.equal(map.get("p1").length, 2);
  assert.deepEqual(
    (map.get("p1") ?? []).map((variant: { option1Value: string | null }) => variant.option1Value),
    ["S", "M"],
  );
  assert.equal(map.get("p2")?.[0].option1Value, "42");
  assert.equal(map.get("p1")?.[0].stock, 3);
});

test("le libellé d'une variante combine ses options", () => {
  assert.equal(variantLabel({ option1Value: "Noir", option2Value: "M" }), "Noir · M");
  assert.equal(variantLabel({ option1Value: "128 Go" }), "128 Go");
  assert.equal(variantLabel({}), "");
  assert.equal(variantLabel(null), "");
});

test("le poids du produit est facultatif mais contrôlé", () => {
  const base = { name: "iPhone 12", category: "Electronics", price: 5000 };

  // Facultatif : sans poids, la fiche reste valide (le poids sera null).
  const withoutWeight = validateProductInput(base);
  assert.equal(withoutWeight.ok, true);
  assert.equal(withoutWeight.value?.weight_kg, null);

  // Fourni : il est conservé tel quel, arrondi au gramme.
  const withWeight = validateProductInput({ ...base, weightKg: 1.5 });
  assert.equal(withWeight.value?.weight_kg, 1.5);

  // Un poids nul ou négatif n'a pas de sens, et un poids démesuré est refusé.
  assert.equal(validateProductInput({ ...base, weightKg: 0 }).ok, false);
  assert.equal(validateProductInput({ ...base, weightKg: -2 }).ok, false);
  assert.equal(validateProductInput({ ...base, weightKg: 5000 }).ok, false);
});
