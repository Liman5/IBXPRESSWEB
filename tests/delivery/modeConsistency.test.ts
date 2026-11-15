import { test } from "node:test";
import assert from "node:assert/strict";

import {
  checkModeConsistency,
  describeMissingModeReason,
  modeLabel,
} from "../../app/lib/delivery/modeConsistency";
import { DELIVERY_MODES, MIN_MODE_OVERRIDE_REASON } from "../../app/lib/delivery/constants";

/**
 * E4 — UNE SEULE VÉRITÉ DU MODE.
 *
 * Régression figée (B2) : le vendeur choisissait librement le mode de la mission,
 * indépendamment du mode payé au panier (`order_deliveries`). Mesuré en base :
 * 10 missions sur 12 sans choix client, et un cas où le client avait payé
 * `seller_driver` alors que la mission exécutée était `ibxpress_driver`.
 */

const REASON = "Aucun livreur IBXpress disponible sur cette zone aujourd'hui.";

test("mode identique au choix du client : rien à signaler", () => {
  const result = checkModeConsistency({
    clientMode: DELIVERY_MODES.SELLER_DRIVER,
    requestedMode: DELIVERY_MODES.SELLER_DRIVER,
    reason: null,
  });

  assert.equal(result.modeChanged, false);
  assert.equal(result.needsReason, false);
  assert.equal(result.message, "");
});

test("commande sans choix client (legacy) : aucune contrainte", () => {
  const result = checkModeConsistency({
    clientMode: null,
    requestedMode: DELIVERY_MODES.IBXPRESS_DRIVER,
    reason: null,
  });

  assert.equal(result.modeChanged, false);
  assert.equal(result.needsReason, false);
});

test("mode différent SANS motif : refusé", () => {
  const result = checkModeConsistency({
    clientMode: DELIVERY_MODES.IBXPRESS_DRIVER,
    requestedMode: DELIVERY_MODES.SELLER_DRIVER,
    reason: null,
  });

  assert.equal(result.modeChanged, true);
  assert.equal(result.needsReason, true);
});

test("motif trop court : refusé", () => {
  const result = checkModeConsistency({
    clientMode: DELIVERY_MODES.IBXPRESS_DRIVER,
    requestedMode: DELIVERY_MODES.SELLER_DRIVER,
    reason: "x".repeat(MIN_MODE_OVERRIDE_REASON - 1),
  });

  assert.equal(result.needsReason, true);
});

test("motif suffisant : accepté et conservé", () => {
  const result = checkModeConsistency({
    clientMode: DELIVERY_MODES.IBXPRESS_DRIVER,
    requestedMode: DELIVERY_MODES.SELLER_DRIVER,
    reason: `   ${REASON}   `,
  });

  assert.equal(result.modeChanged, true);
  assert.equal(result.needsReason, false);
  // Le motif est normalisé (espaces retirés) et repris dans le message client.
  assert.equal(result.reason, REASON);
  assert.match(result.message, /assurée par/);
  assert.match(result.message, new RegExp(REASON.slice(0, 20)));
});

test("le message nomme les deux modes en clair", () => {
  const result = checkModeConsistency({
    clientMode: DELIVERY_MODES.IBXPRESS_DRIVER,
    requestedMode: DELIVERY_MODES.SELLER_DRIVER,
    reason: REASON,
  });

  assert.match(result.message, new RegExp(modeLabel(DELIVERY_MODES.IBXPRESS_DRIVER)));
  assert.match(result.message, new RegExp(modeLabel(DELIVERY_MODES.SELLER_DRIVER)));
});

test("le message d'erreur cite le mode payé et exige un motif", () => {
  const message = describeMissingModeReason(
    DELIVERY_MODES.IBXPRESS_DRIVER,
    DELIVERY_MODES.SELLER_DRIVER,
  );

  assert.match(message, /Le client a choisi/);
  assert.match(message, /motif/);
});
