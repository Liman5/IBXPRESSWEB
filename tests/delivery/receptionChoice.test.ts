import { test } from "node:test";
import assert from "node:assert/strict";

import {
  describeReceptionGap,
  findReceptionChoiceGaps,
} from "../../app/lib/orders/orderDeliveryValidation";

/**
 * E3 — AUCUNE COMMANDE SANS SOLUTION DE RÉCEPTION.
 *
 * Régression figée (B3) : un vendeur hors zone n'avait aucune option ; il était
 * simplement ignoré par l'enregistrement de la livraison et la commande partait
 * sans livraison ni frais. Le serveur refuse désormais AVANT toute écriture.
 */

const SELLER_A = "9ca2fde2-31e8-401f-ab7a-55a4df0d7871";
const SELLER_B = "098a709b-0215-4ef6-bea1-940e858de99e";

test("un vendeur du panier sans choix est signalé", () => {
  const gap = findReceptionChoiceGaps([SELLER_A, SELLER_B], [{ sellerId: SELLER_A }]);
  assert.deepEqual(gap.missingSellerIds, [SELLER_B]);
  assert.deepEqual(gap.unknownSellerIds, []);
});

test("tous les vendeurs couverts : aucun manque", () => {
  const gap = findReceptionChoiceGaps(
    [SELLER_A, SELLER_B],
    [{ sellerId: SELLER_A }, { sellerId: SELLER_B }],
  );
  assert.deepEqual(gap.missingSellerIds, []);
  assert.deepEqual(gap.unknownSellerIds, []);
});

test("un panier sans aucun choix est entièrement signalé", () => {
  const gap = findReceptionChoiceGaps([SELLER_A], []);
  assert.deepEqual(gap.missingSellerIds, [SELLER_A]);
});

test("un choix sans vendeur correspondant est refusé", () => {
  const gap = findReceptionChoiceGaps([SELLER_A], [
    { sellerId: SELLER_A },
    { sellerId: SELLER_B },
  ]);
  assert.deepEqual(gap.unknownSellerIds, [SELLER_B]);
});

test("le message est actionnable : méthode attendue + devis possible", () => {
  const single = describeReceptionGap({ missingSellerIds: [SELLER_A] });
  assert.match(single, /cette commande/);
  assert.match(single, /Livraison/);
  assert.match(single, /Retrait chez le vendeur/);
  assert.match(single, /devis/);

  const several = describeReceptionGap({ missingSellerIds: [SELLER_A, SELLER_B] });
  assert.match(several, /chaque commande/);
});
