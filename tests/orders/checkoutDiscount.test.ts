/**
 * Checkout multi-vendeurs : répartition de la remise (spec §19).
 *
 * Un code promo s'applique au panier ENTIER, mais chaque vendeur reçoit sa
 * propre commande. La remise est donc répartie au prorata — et la somme des
 * parts doit être EXACTEMENT la remise : pas un centime perdu ni inventé.
 */

import test from "node:test";
import assert from "node:assert/strict";

import { distributeDiscount } from "../../app/lib/orders/checkoutService";

function sum(values: number[]): number {
  return Math.round(values.reduce((total, value) => total + value, 0) * 100) / 100;
}

test("la remise est répartie au prorata des commandes", () => {
  const shares = distributeDiscount([20_000, 30_000, 13_000], 6_300);

  assert.equal(sum(shares), 6_300);
  // La plus grosse commande supporte la plus grosse part.
  assert.ok(shares[1] > shares[0]);
  assert.ok(shares[0] > shares[2]);
});

test("aucun centime n'est perdu, même avec des montants indivisibles", () => {
  const shares = distributeDiscount([10, 10, 10], 10);
  assert.equal(sum(shares), 10);

  const thirds = distributeDiscount([1, 1, 1], 1);
  assert.equal(sum(thirds), 1);

  const awkward = distributeDiscount([3_333, 3_333, 3_334], 999.99);
  assert.equal(sum(awkward), 999.99);
});

test("sans remise ou sans commande, rien n'est distribué", () => {
  assert.deepEqual(distributeDiscount([100, 200], 0), [0, 0]);
  assert.deepEqual(distributeDiscount([], 500), []);
  assert.deepEqual(distributeDiscount([0, 0], 500), [0, 0]);
});

test("une remise ne dépasse jamais le total des commandes", () => {
  const shares = distributeDiscount([100, 100], 500);
  assert.equal(sum(shares), 200);
});
