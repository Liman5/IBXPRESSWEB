/**
 * §38 – Machine d'état : aucune transition non autorisée n'est acceptée.
 */

import test from "node:test";
import assert from "node:assert/strict";

import { DELIVERY_STATUS } from "../../app/lib/delivery/constants";
import {
  DELIVERY_TRANSITIONS,
  DeliveryTransitionError,
  assertTransition,
  canTransition,
  isDeliveryStatus,
  isTerminalStatus,
  nextStatuses,
  transitionRequiresVerification,
} from "../../app/lib/delivery/stateMachine";

test("les transitions du cycle nominal sont autorisées", () => {
  assert.equal(canTransition(DELIVERY_STATUS.CREATED, DELIVERY_STATUS.WAITING_FOR_DRIVER), true);
  assert.equal(
    canTransition(DELIVERY_STATUS.WAITING_FOR_DRIVER, DELIVERY_STATUS.DRIVER_ASSIGNED),
    true,
  );
  assert.equal(
    canTransition(DELIVERY_STATUS.DRIVER_ASSIGNED, DELIVERY_STATUS.DRIVER_ACCEPTED),
    true,
  );
  assert.equal(
    canTransition(DELIVERY_STATUS.PICKUP_VERIFICATION, DELIVERY_STATUS.PICKED_UP),
    true,
  );
  assert.equal(
    canTransition(DELIVERY_STATUS.DELIVERY_VERIFICATION, DELIVERY_STATUS.DELIVERED),
    true,
  );
});

test("un changement de statut non autorisé est rejeté", () => {
  // Créée -> Livré : impossible de sauter tout le cycle.
  assert.equal(canTransition(DELIVERY_STATUS.CREATED, DELIVERY_STATUS.DELIVERED), false);
  // En attente de livreur -> En transit : impossible sans acceptation.
  assert.equal(
    canTransition(DELIVERY_STATUS.WAITING_FOR_DRIVER, DELIVERY_STATUS.IN_TRANSIT),
    false,
  );
  assert.throws(
    () => assertTransition(DELIVERY_STATUS.CREATED, DELIVERY_STATUS.DELIVERED),
    (error: unknown) => error instanceof DeliveryTransitionError,
  );
});

test("une commande déjà livrée ne peut plus être modifiée", () => {
  assert.equal(canTransition(DELIVERY_STATUS.DELIVERED, DELIVERY_STATUS.PICKED_UP), false);
  assert.equal(canTransition(DELIVERY_STATUS.DELIVERED, DELIVERY_STATUS.IN_TRANSIT), false);
  assert.deepEqual(nextStatuses(DELIVERY_STATUS.DELIVERED), [DELIVERY_STATUS.DISPUTED]);
  assert.equal(isTerminalStatus(DELIVERY_STATUS.DELIVERED), true);
});

test("un état final (annulée / retournée) n'a aucune sortie", () => {
  assert.equal(isTerminalStatus(DELIVERY_STATUS.CANCELLED), true);
  assert.equal(isTerminalStatus(DELIVERY_STATUS.RETURNED_TO_SELLER), true);
  assert.equal(DELIVERY_TRANSITIONS[DELIVERY_STATUS.CANCELLED].length, 0);
});

test("le retour en arrière est limité (réattribution uniquement)", () => {
  assert.equal(
    canTransition(DELIVERY_STATUS.DRIVER_ASSIGNED, DELIVERY_STATUS.WAITING_FOR_DRIVER),
    true,
  );
  // On ne peut pas revenir du transit vers la recherche de livreur.
  assert.equal(
    canTransition(DELIVERY_STATUS.IN_TRANSIT, DELIVERY_STATUS.WAITING_FOR_DRIVER),
    false,
  );
});

test("le cycle de retour est cohérent", () => {
  assert.equal(
    canTransition(DELIVERY_STATUS.RETURN_REQUIRED, DELIVERY_STATUS.RETURN_ASSIGNED),
    true,
  );
  assert.equal(canTransition(DELIVERY_STATUS.RETURN_ASSIGNED, DELIVERY_STATUS.RETURN_PICKUP), true);
  assert.equal(
    canTransition(DELIVERY_STATUS.RETURN_PICKUP, DELIVERY_STATUS.RETURN_IN_TRANSIT),
    true,
  );
  assert.equal(
    canTransition(DELIVERY_STATUS.RETURN_IN_TRANSIT, DELIVERY_STATUS.RETURNED_TO_SELLER),
    true,
  );
});

test("les passages critiques exigent un code à usage unique", () => {
  assert.equal(
    transitionRequiresVerification(
      DELIVERY_STATUS.PICKUP_VERIFICATION,
      DELIVERY_STATUS.PICKED_UP,
    ),
    "pickup_code",
  );
  assert.equal(
    transitionRequiresVerification(
      DELIVERY_STATUS.DELIVERY_VERIFICATION,
      DELIVERY_STATUS.DELIVERED,
    ),
    "delivery_code",
  );
  assert.equal(
    transitionRequiresVerification(DELIVERY_STATUS.CREATED, DELIVERY_STATUS.WAITING_FOR_DRIVER),
    null,
  );
});

test("tous les statuts connus sont déclarés dans la machine d'état", () => {
  for (const status of Object.values(DELIVERY_STATUS)) {
    assert.equal(isDeliveryStatus(status), true);
    assert.ok(Array.isArray(DELIVERY_TRANSITIONS[status]));
  }
  assert.equal(isDeliveryStatus("statut_inconnu"), false);
});

/* ─────────────── Réattribution (§6, §20.5) ─────────────── */

test("un livreur qui ne peut plus collecter bascule en réattribution", () => {
  // Avant la remise du colis, la réattribution est autorisée.
  assert.equal(
    canTransition(DELIVERY_STATUS.DRIVER_ASSIGNED, DELIVERY_STATUS.REASSIGNMENT_REQUIRED),
    true,
  );
  assert.equal(
    canTransition(DELIVERY_STATUS.DRIVER_ACCEPTED, DELIVERY_STATUS.REASSIGNMENT_REQUIRED),
    true,
  );
  assert.equal(
    canTransition(DELIVERY_STATUS.DRIVER_ARRIVED_PICKUP, DELIVERY_STATUS.REASSIGNMENT_REQUIRED),
    true,
  );
});

test("la mission réattribuée repart dans le pool sans sauter la collecte", () => {
  // Retour au pool : une nouvelle affectation peut être proposée.
  assert.equal(
    canTransition(DELIVERY_STATUS.REASSIGNMENT_REQUIRED, DELIVERY_STATUS.WAITING_FOR_DRIVER),
    true,
  );
  // Aucun colis n'a été remis : impossible de prétendre qu'il est collecté.
  assert.equal(
    canTransition(DELIVERY_STATUS.REASSIGNMENT_REQUIRED, DELIVERY_STATUS.PICKED_UP),
    false,
  );
  assert.equal(
    canTransition(DELIVERY_STATUS.REASSIGNMENT_REQUIRED, DELIVERY_STATUS.DELIVERED),
    false,
  );
});

test("après collecte, on ne réattribue plus : c'est un retour", () => {
  assert.equal(
    canTransition(DELIVERY_STATUS.PICKED_UP, DELIVERY_STATUS.REASSIGNMENT_REQUIRED),
    false,
  );
  assert.equal(
    canTransition(DELIVERY_STATUS.IN_TRANSIT, DELIVERY_STATUS.REASSIGNMENT_REQUIRED),
    false,
  );
});

test("la réattribution exige toujours une trace et reste non terminale", () => {
  assert.equal(isTerminalStatus(DELIVERY_STATUS.REASSIGNMENT_REQUIRED), false);
  assert.equal(canTransition(DELIVERY_STATUS.REASSIGNMENT_REQUIRED, DELIVERY_STATUS.INCIDENT), true);
  assert.equal(canTransition(DELIVERY_STATUS.REASSIGNMENT_REQUIRED, DELIVERY_STATUS.CANCELLED), true);
});

