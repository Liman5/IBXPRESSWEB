import { test } from "node:test";
import assert from "node:assert/strict";

import { isDeliveryCodeAvailableStatus } from "../../app/lib/delivery/deliveryService";

/**
 * E13 — QUAND le code de livraison devient consultable.
 *
 * Ce test fige le contrat serveur que le Mobile reproduit dans
 * `DELIVERY_CODE_STATUSES` (src/api/delivery.ts). Sans lui, une modification
 * côté serveur pourrait laisser le téléphone afficher « code en préparation »
 * pendant toute la livraison.
 */

const ALLOWED = [
  "picked_up",
  "in_transit",
  "driver_arrived_delivery",
  "delivery_verification",
  "delivered",
];

const FORBIDDEN = [
  "created",
  "waiting_for_driver",
  "driver_assigned",
  "driver_accepted",
  "driver_en_route_to_pickup",
  "driver_arrived_pickup",
  "pickup_verification",
  "reassignment_required",
  "cancelled",
  "failed",
  "return_required",
  "returned_to_seller",
  "disputed",
  "incident",
  "suspended",
];

test("le code existe dès la prise en charge du colis", () => {
  for (const status of ALLOWED) {
    assert.equal(isDeliveryCodeAvailableStatus(status), true, `statut ${status}`);
  }
});

test("le code n'existe pas avant la prise en charge", () => {
  for (const status of FORBIDDEN) {
    assert.equal(isDeliveryCodeAvailableStatus(status), false, `statut ${status}`);
  }
});

test("après livraison, le code reste consultable (lecture seule)", () => {
  assert.equal(isDeliveryCodeAvailableStatus("delivered"), true);
});
