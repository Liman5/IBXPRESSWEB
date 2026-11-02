import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  validateOrderCreateInput,
  validateOrderItemsOnly,
} from "../../app/lib/orders/orderValidation";

const ITEM = { productId: "3f2a1b4c-5d6e-4f70-8a9b-0c1d2e3f4a5b", quantity: 2 };

describe("aperçu d'un code promo : validation des lignes seulement", () => {
  it("accepte un panier valide SANS adresse (c'était le bug)", () => {
    const result = validateOrderItemsOnly([ITEM]);
    assert.equal(result.ok, true);
    assert.deepEqual(result.value, [{ productId: ITEM.productId, quantity: 2 }]);
  });

  it("refuse un panier vide", () => {
    const result = validateOrderItemsOnly([]);
    assert.equal(result.ok, false);
    assert.match(result.errors[0], /panier est vide/i);
  });

  it("refuse un identifiant produit invalide", () => {
    const result = validateOrderItemsOnly([{ productId: "abc", quantity: 1 }]);
    assert.equal(result.ok, false);
  });

  it("refuse une quantité nulle ou décimale", () => {
    assert.equal(validateOrderItemsOnly([{ ...ITEM, quantity: 0 }]).ok, false);
    assert.equal(validateOrderItemsOnly([{ ...ITEM, quantity: 1.5 }]).ok, false);
  });

  it("regroupe les doublons de produit", () => {
    const result = validateOrderItemsOnly([ITEM, { ...ITEM, quantity: 3 }]);
    assert.equal(result.ok, true);
    assert.deepEqual(result.value, [{ productId: ITEM.productId, quantity: 5 }]);
  });

  it("la CRÉATION de commande exige toujours une adresse (non régressé)", () => {
    const result = validateOrderCreateInput({ items: [ITEM] });
    assert.equal(result.ok, false);
    assert.match(result.errors[0], /Adresse de livraison requise/i);
  });
});
