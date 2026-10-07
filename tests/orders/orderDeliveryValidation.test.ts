/**
 * Choix de livraison du client : forme vérifiée, montant jamais accepté.
 *
 * Le client choisit un MODE par vendeur ; le prix est recalculé côté serveur à
 * partir des tarifs du vendeur. Ces tests figent cette frontière.
 */

import test from "node:test";
import assert from "node:assert/strict";

import {
  MAX_DELIVERY_SELECTIONS,
  validateDeliverySelections,
} from "../../app/lib/orders/orderDeliveryValidation";

const SELLER_A = "11111111-1111-4111-8111-111111111111";
const SELLER_B = "22222222-2222-4222-8222-222222222222";
const RATE = "33333333-3333-4333-8333-333333333333";

test("un choix de livraison valide est normalisé", () => {
  const result = validateDeliverySelections([
    { sellerId: SELLER_A, mode: "ibxpress_driver" },
    { sellerId: SELLER_B, mode: "seller_pickup", rateId: RATE },
  ]);

  assert.equal(result.ok, true);
  assert.equal(result.value.length, 2);
  assert.equal(result.value[0].mode, "ibxpress_driver");
  assert.equal(result.value[1].rateId, RATE);
});

test("aucun choix est accepté (la livraison reste au vendeur)", () => {
  assert.equal(validateDeliverySelections(undefined).ok, true);
  assert.equal(validateDeliverySelections(null).value.length, 0);
  assert.equal(validateDeliverySelections([]).value.length, 0);
});

test("un mode inconnu ou un vendeur invalide est refusé", () => {
  assert.equal(validateDeliverySelections([{ sellerId: SELLER_A, mode: "par-drone" }]).ok, false);
  assert.equal(validateDeliverySelections([{ sellerId: "pas-un-uuid", mode: "seller_pickup" }]).ok, false);
  assert.equal(
    validateDeliverySelections([{ sellerId: SELLER_A, mode: "seller_pickup", rateId: "abc" }]).ok,
    false,
  );
  assert.equal(validateDeliverySelections("tout").ok, false);
});

test("un vendeur ne peut avoir qu'un seul mode, et le panier reste borné", () => {
  const twice = validateDeliverySelections([
    { sellerId: SELLER_A, mode: "ibxpress_driver" },
    { sellerId: SELLER_A, mode: "seller_pickup" },
  ]);
  assert.equal(twice.ok, false);

  const tooMany = validateDeliverySelections(
    Array.from({ length: MAX_DELIVERY_SELECTIONS + 1 }, (_unused, index) => ({
      sellerId: `${String(index).padStart(8, "0")}-1111-4111-8111-111111111111`,
      mode: "ibxpress_driver",
    })),
  );
  assert.equal(tooMany.ok, false);
});
