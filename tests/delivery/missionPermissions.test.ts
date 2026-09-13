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

/* ───────── §6/§20.5 – libération d'une affectation (réattribution) ───────── */

test("seul le livreur affecté (ou IBXpress) peut libérer une mission", () => {
  const releaseContext = () =>
    context({
      status: DELIVERY_STATUS.DRIVER_ACCEPTED,
      targetStatus: DELIVERY_STATUS.REASSIGNMENT_REQUIRED,
    });

  assert.equal(
    canPerformMissionAction(MISSION_ACTORS.DRIVER, MISSION_ACTIONS.RELEASE, releaseContext()).allowed,
    true,
  );
  assert.equal(
    canPerformMissionAction(MISSION_ACTORS.ADMIN, MISSION_ACTIONS.RELEASE, releaseContext()).allowed,
    true,
  );

  // Ni l'acheteur ni le vendeur ne peuvent retirer une mission à un livreur.
  for (const actor of [MISSION_ACTORS.BUYER, MISSION_ACTORS.SELLER]) {
    assert.equal(
      canPerformMissionAction(actor, MISSION_ACTIONS.RELEASE, releaseContext()).allowed,
      false,
    );
  }
});

test("la libération est possible avant la collecte, jamais après", () => {
  const releaseContext = (status: string) =>
    context({
      status: status as MissionActionContext["status"],
      targetStatus: DELIVERY_STATUS.REASSIGNMENT_REQUIRED,
    });

  for (const status of [
    DELIVERY_STATUS.DRIVER_ASSIGNED,
    DELIVERY_STATUS.DRIVER_ACCEPTED,
    DELIVERY_STATUS.DRIVER_EN_ROUTE_TO_PICKUP,
    DELIVERY_STATUS.DRIVER_ARRIVED_PICKUP,
    DELIVERY_STATUS.PICKUP_VERIFICATION,
  ]) {
    assert.equal(
      canPerformMissionAction(MISSION_ACTORS.DRIVER, MISSION_ACTIONS.RELEASE, releaseContext(status))
        .allowed,
      true,
      `libération attendue autorisée depuis ${status}`,
    );
  }

  // Après la collecte, le colis est chez le livreur : circuit de retour (§16).
  for (const status of [
    DELIVERY_STATUS.PICKED_UP,
    DELIVERY_STATUS.IN_TRANSIT,
    DELIVERY_STATUS.DRIVER_ARRIVED_DELIVERY,
    DELIVERY_STATUS.DELIVERED,
  ]) {
    const decision = canPerformMissionAction(
      MISSION_ACTORS.DRIVER,
      MISSION_ACTIONS.RELEASE,
      releaseContext(status),
    );
    assert.equal(decision.allowed, false, `libération interdite depuis ${status}`);
    assert.match(decision.reason ?? "", /collecté|retour/i);
  }
});

test("une mission sans livreur affecté n'est pas libérable", () => {
  const decision = canPerformMissionAction(MISSION_ACTORS.DRIVER, MISSION_ACTIONS.RELEASE, {
    status: DELIVERY_STATUS.WAITING_FOR_DRIVER,
    requiresQuote: false,
    deliveryFee: 2000,
    targetStatus: DELIVERY_STATUS.REASSIGNMENT_REQUIRED,
  });

  assert.equal(decision.allowed, false);
});

