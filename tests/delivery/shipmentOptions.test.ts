import { test } from "node:test";
import assert from "node:assert/strict";

import {
  SHIPMENT_EXECUTIONS,
  SHIPMENT_EXECUTION_OPTIONS,
  executionFromMission,
  executionOption,
  executionToMode,
  isExecutionAvailable,
} from "../../app/lib/delivery/shipmentOptions";
import { DELIVERY_MODES } from "../../app/lib/delivery/constants";

/**
 * E5 — QUATRE FAÇONS D'EXÉCUTER UNE LIVRAISON.
 *
 * Règles figées :
 *   * réseau IBXpress    → `ibxpress_driver`
 *   * mon équipe         → `seller_driver` (membre assigné ensuite)
 *   * je livre moi-même  → `seller_driver` + marqueur self (AUCUN faux membre)
 *   * transporteur externe → INDISPONIBLE (aucune expédition possible)
 */

test("les quatre options existent, dans un ordre lisible", () => {
  assert.deepEqual(
    SHIPMENT_EXECUTION_OPTIONS.map((option) => option.value),
    ["network", "team", "self", "external"],
  );
});

test("le réseau IBXpress utilise le mode existant (éligibilité inchangée)", () => {
  const mapped = executionToMode(SHIPMENT_EXECUTIONS.NETWORK);
  assert.deepEqual(mapped, { mode: DELIVERY_MODES.IBXPRESS_DRIVER, selfDelivery: false });
});

test("« mon équipe » reste une livraison vendeur sans marqueur self", () => {
  const mapped = executionToMode(SHIPMENT_EXECUTIONS.TEAM);
  assert.deepEqual(mapped, { mode: DELIVERY_MODES.SELLER_DRIVER, selfDelivery: false });
});

test("« je livre moi-même » = mode vendeur + marqueur, jamais un faux membre", () => {
  const mapped = executionToMode(SHIPMENT_EXECUTIONS.SELF);
  assert.deepEqual(mapped, { mode: DELIVERY_MODES.SELLER_DRIVER, selfDelivery: true });
  // Aucune option ne référence un identifiant de livreur d'équipe :
  const option = executionOption(SHIPMENT_EXECUTIONS.SELF);
  assert.ok(option);
  assert.equal("sellerDriverId" in option, false);
});

test("le transporteur externe est INDISPONIBLE et ne produit aucun mode", () => {
  const option = executionOption(SHIPMENT_EXECUTIONS.EXTERNAL);
  assert.ok(option);
  assert.equal(option.available, false);
  assert.equal(option.mode, null);
  assert.match(option.unavailableReason ?? "", /Indisponible/);
  assert.equal(executionToMode(SHIPMENT_EXECUTIONS.EXTERNAL), null);
  assert.equal(isExecutionAvailable(SHIPMENT_EXECUTIONS.EXTERNAL), false);
});

test("aucune option disponible ne pointe vers le transporteur externe", () => {
  const available = SHIPMENT_EXECUTION_OPTIONS.filter((option) => option.available);
  assert.ok(available.length >= 3);
  for (const option of available) {
    assert.notEqual(option.mode, DELIVERY_MODES.EXTERNAL_CARRIER, option.label);
  }
});

test("l'option enregistrée est retrouvée à l'identique (aller-retour)", () => {
  for (const execution of [
    SHIPMENT_EXECUTIONS.NETWORK,
    SHIPMENT_EXECUTIONS.TEAM,
    SHIPMENT_EXECUTIONS.SELF,
  ]) {
    const mapped = executionToMode(execution);
    assert.ok(mapped);
    assert.equal(executionFromMission(mapped.mode, mapped.selfDelivery), execution);
  }
});

test("une valeur inconnue ne casse rien et ne sélectionne rien", () => {
  assert.equal(executionOption("livrer_par_drone"), null);
  assert.equal(executionToMode("livrer_par_drone"), null);
  assert.equal(isExecutionAvailable("livrer_par_drone"), false);
});
