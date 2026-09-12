/**
 * §33 – Autorisations sur les missions : chaque acteur ne peut déclencher qu'une
 * action autorisée, dans un état autorisé.
 */

import test from "node:test";
import assert from "node:assert/strict";

import { DELIVERY_STATUS } from "../../app/lib/delivery/constants";
import {
  MISSION_ACTIONS,
  MISSION_ACTORS,
  canPerformMissionAction,
  type MissionActionContext,
} from "../../app/lib/delivery/missionPermissions";

function context(overrides: Partial<MissionActionContext> = {}): MissionActionContext {
  return {
    status: DELIVERY_STATUS.CREATED,
    requiresQuote: false,
    deliveryFee: 2000,
    quoteAmount: null,
    targetStatus: DELIVERY_STATUS.WAITING_FOR_DRIVER,
    ...overrides,
  };
}

test("seuls le vendeur et IBXpress peuvent confirmer une expédition", () => {
  const decisionBuyer = canPerformMissionAction(
    MISSION_ACTORS.BUYER,
    MISSION_ACTIONS.CONFIRM,
    context(),
  );
  assert.equal(decisionBuyer.allowed, false);

  assert.equal(
    canPerformMissionAction(MISSION_ACTORS.SELLER, MISSION_ACTIONS.CONFIRM, context()).allowed,
    true,
  );
  assert.equal(
    canPerformMissionAction(MISSION_ACTORS.ADMIN, MISSION_ACTIONS.CONFIRM, context()).allowed,
    true,
  );
});

test("§3 – une livraison sur devis non validé n'est pas expédiable", () => {
  const decision = canPerformMissionAction(
    MISSION_ACTORS.SELLER,
    MISSION_ACTIONS.CONFIRM,
    context({ requiresQuote: true, deliveryFee: null }),
  );
  assert.equal(decision.allowed, false);
  assert.match(decision.reason ?? "", /tarif de livraison/i);
});

test("la confirmation exige l'état « créée »", () => {
  assert.equal(
    canPerformMissionAction(
      MISSION_ACTORS.SELLER,
      MISSION_ACTIONS.CONFIRM,
      context({ status: DELIVERY_STATUS.WAITING_FOR_DRIVER }),
    ).allowed,
    false,
  );
  assert.equal(
    canPerformMissionAction(
      MISSION_ACTORS.SELLER,
      MISSION_ACTIONS.CONFIRM,
      context({ status: DELIVERY_STATUS.DELIVERED }),
    ).allowed,
    false,
  );
});

test("l'annulation dépend de l'acteur ET de l'état (§33)", () => {
  const cancelContext = (status: string) =>
    context({ status: status as MissionActionContext["status"], targetStatus: DELIVERY_STATUS.CANCELLED });

  // Acheteur : uniquement avant attribution.
  assert.equal(
    canPerformMissionAction(MISSION_ACTORS.BUYER, MISSION_ACTIONS.CANCEL, cancelContext(DELIVERY_STATUS.CREATED))
      .allowed,
    true,
  );
  assert.equal(
    canPerformMissionAction(
      MISSION_ACTORS.BUYER,
      MISSION_ACTIONS.CANCEL,
      cancelContext(DELIVERY_STATUS.WAITING_FOR_DRIVER),
    ).allowed,
    true,
  );
  assert.equal(
    canPerformMissionAction(
      MISSION_ACTORS.BUYER,
      MISSION_ACTIONS.CANCEL,
      cancelContext(DELIVERY_STATUS.DRIVER_ASSIGNED),
    ).allowed,
    false,
  );

  // Vendeur : jusqu'à l'attribution comprise.
  assert.equal(
    canPerformMissionAction(
      MISSION_ACTORS.SELLER,
      MISSION_ACTIONS.CANCEL,
      cancelContext(DELIVERY_STATUS.DRIVER_ASSIGNED),
    ).allowed,
    true,
  );
  assert.equal(
    canPerformMissionAction(
      MISSION_ACTORS.SELLER,
      MISSION_ACTIONS.CANCEL,
      cancelContext(DELIVERY_STATUS.DRIVER_ACCEPTED),
    ).allowed,
    false,
  );

  // Le livreur ne peut jamais annuler une mission à la place des parties.
  assert.equal(
    canPerformMissionAction(
      MISSION_ACTORS.DRIVER,
      MISSION_ACTIONS.CANCEL,
      cancelContext(DELIVERY_STATUS.CREATED),
    ).allowed,
    false,
  );
});

test("un colis déjà livré ne peut plus être annulé", () => {
  assert.equal(
    canPerformMissionAction(
      MISSION_ACTORS.ADMIN,
      MISSION_ACTIONS.CANCEL,
      context({ status: DELIVERY_STATUS.DELIVERED, targetStatus: DELIVERY_STATUS.CANCELLED }),
    ).allowed,
    false,
  );
});

test("la validation d'un devis exige un montant positif et l'état « créée »", () => {
  assert.equal(
    canPerformMissionAction(
      MISSION_ACTORS.SELLER,
      MISSION_ACTIONS.VALIDATE_QUOTE,
      context({ requiresQuote: true, deliveryFee: null, quoteAmount: 3500 }),
    ).allowed,
    true,
  );
  assert.equal(
    canPerformMissionAction(
      MISSION_ACTORS.SELLER,
      MISSION_ACTIONS.VALIDATE_QUOTE,
      context({ quoteAmount: 0 }),
    ).allowed,
    false,
  );
  assert.equal(
    canPerformMissionAction(
      MISSION_ACTORS.SELLER,
      MISSION_ACTIONS.VALIDATE_QUOTE,
      context({ status: DELIVERY_STATUS.WAITING_FOR_DRIVER, quoteAmount: 3500 }),
    ).allowed,
    false,
  );
  // Un acheteur ne fixe jamais le prix (§33).
  assert.equal(
    canPerformMissionAction(
      MISSION_ACTORS.BUYER,
      MISSION_ACTIONS.VALIDATE_QUOTE,
      context({ quoteAmount: 1000 }),
    ).allowed,
    false,
  );
});
