import { test } from "node:test";
import assert from "node:assert/strict";

import {
  QUOTE_ONLY_MODES,
  validateDeliverySelections,
} from "../../app/lib/orders/orderDeliveryValidation";
import { DELIVERY_MODES } from "../../app/lib/delivery/constants";

/**
 * E2 — CHOIX CLIENT SIMPLIFIÉ : « Livraison » ou « Retrait », jamais un devis
 * enregistré comme mode d'expédition.
 *
 * Régression figée (B1) : `contact_seller` était envoyé au checkout et inséré
 * dans `order_deliveries`, dont la contrainte refusait cette valeur — le
 * paiement échouait, et une commande pouvait exister sans livraison définie.
 */

const SELLER = "9ca2fde2-31e8-401f-ab7a-55a4df0d7871";
const ZONE = "9d2aaa37-f7fd-492d-8e3d-a44bee38e8a0";

test("le devis n'est pas un mode d'expédition", () => {
  assert.deepEqual([...QUOTE_ONLY_MODES], [DELIVERY_MODES.CONTACT_SELLER]);
});

test("une demande de devis est refusée au checkout (message explicite)", () => {
  const result = validateDeliverySelections([
    { sellerId: SELLER, mode: DELIVERY_MODES.CONTACT_SELLER, kind: "quote" },
  ]);

  assert.equal(result.ok, false);
  assert.match(result.errors.join(" "), /messagerie/i);
  assert.deepEqual(result.value, []);
});

test("une LIVRAISON par zone reste acceptée", () => {
  const result = validateDeliverySelections([
    { sellerId: SELLER, mode: DELIVERY_MODES.IBXPRESS_DRIVER, zoneId: ZONE, kind: "zone" },
  ]);

  assert.equal(result.ok, true);
  assert.equal(result.value.length, 1);
  assert.equal(result.value[0].zoneId, ZONE);
});

test("le RETRAIT chez le vendeur reste accepté (aucune mission)", () => {
  const result = validateDeliverySelections([
    { sellerId: SELLER, mode: DELIVERY_MODES.SELLER_PICKUP, kind: "pickup" },
  ]);

  assert.equal(result.ok, true);
  assert.equal(result.value[0].mode, DELIVERY_MODES.SELLER_PICKUP);
});

test("un mode inconnu est refusé", () => {
  const result = validateDeliverySelections([{ sellerId: SELLER, mode: "livraison_magique" }]);
  assert.equal(result.ok, false);
});

test("un même vendeur ne peut avoir qu'une seule méthode", () => {
  const result = validateDeliverySelections([
    { sellerId: SELLER, mode: DELIVERY_MODES.IBXPRESS_DRIVER, kind: "delivery" },
    { sellerId: SELLER, mode: DELIVERY_MODES.SELLER_PICKUP, kind: "pickup" },
  ]);

  assert.equal(result.ok, false);
  assert.match(result.errors.join(" "), /qu'un seul mode/i);
});
