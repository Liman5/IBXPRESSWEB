/**
 * IBXpress – Livraison : livreurs propres aux vendeurs (§22).
 */

import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  SELLER_DRIVER_STATUS,
  SELLER_OPERATOR_ACTIONS,
  canAssignSellerDriver,
  describeOperatorAction,
  isPlausiblePhone,
  isSellerDriverStatus,
  normalizePhone,
  validateSellerDriverInput,
} from "../../app/lib/delivery/sellerDriverPolicy";
import { DELIVERY_STATUS } from "../../app/lib/delivery/constants";
import { canTransition } from "../../app/lib/delivery/stateMachine";

const base = {
  missionMode: "seller_driver",
  missionStatus: "waiting_for_driver",
  missionSellerId: "seller-1",
  sellerId: "seller-1",
  driverStatus: SELLER_DRIVER_STATUS.ACTIVE,
  alreadyDelivered: false,
} as const;

describe("livreurs d'équipe : validation", () => {
  it("accepte un livreur plausible", () => {
    const result = validateSellerDriverInput({
      fullName: "Kossi Adjo",
      phone: "+228 90 12 34 56",
      internalRef: "EQ-01",
    });
    assert.equal(result.ok, true);
    assert.equal(result.value?.phone, "+22890123456");
    assert.equal(result.value?.internalRef, "EQ-01");
  });

  it("refuse un nom trop court et un téléphone invalide", () => {
    assert.equal(validateSellerDriverInput({ fullName: "A", phone: "90123456" }).ok, false);
    assert.equal(validateSellerDriverInput({ fullName: "Kossi", phone: "123" }).ok, false);
  });

  it("normalise le numéro et borne sa longueur", () => {
    assert.equal(normalizePhone("90 12-34/56"), "90123456");
    assert.equal(isPlausiblePhone("1234567"), false);
    assert.equal(isPlausiblePhone("0022890123456"), true);
  });

  it("ne reconnaît que les statuts prévus", () => {
    assert.equal(isSellerDriverStatus("active"), true);
    assert.equal(isSellerDriverStatus("approved"), false);
  });
});

describe("assignation d'un livreur d'équipe (§22)", () => {
  it("accepte une expédition du vendeur en mode équipe", () => {
    assert.equal(canAssignSellerDriver(base).allowed, true);
  });

  it("refuse une expédition d'un autre vendeur", () => {
    const decision = canAssignSellerDriver({ ...base, missionSellerId: "seller-2" });
    assert.equal(decision.allowed, false);
    assert.match(decision.reason ?? "", /autre vendeur/i);
  });

  it("refuse un mode qui n'est pas « livraison par mon équipe »", () => {
    const decision = canAssignSellerDriver({ ...base, missionMode: "ibxpress_driver" });
    assert.equal(decision.allowed, false);
    assert.match(decision.reason ?? "", /mon équipe/i);
  });

  it("refuse un livreur d'équipe non actif", () => {
    const decision = canAssignSellerDriver({
      ...base,
      driverStatus: SELLER_DRIVER_STATUS.SUSPENDED,
    });
    assert.equal(decision.allowed, false);
    assert.match(decision.reason ?? "", /actif/i);
  });

  it("refuse une expédition déjà livrée ou trop avancée", () => {
    assert.equal(canAssignSellerDriver({ ...base, alreadyDelivered: true }).allowed, false);
    assert.equal(
      canAssignSellerDriver({ ...base, missionStatus: DELIVERY_STATUS.IN_TRANSIT }).allowed,
      false,
    );
  });

  it("reste possible tant que le livreur n'est pas parti (réassignation)", () => {
    assert.equal(
      canAssignSellerDriver({ ...base, missionStatus: DELIVERY_STATUS.DRIVER_ASSIGNED }).allowed,
      true,
    );
  });
});

describe("étapes opérées par le vendeur (§22)", () => {
  it("n'expose jamais la validation d'un code (client / vendeur uniquement)", () => {
    assert.equal("verify_pickup" in SELLER_OPERATOR_ACTIONS, false);
    assert.equal("verify_delivery" in SELLER_OPERATOR_ACTIONS, false);
  });

  it("les étapes restent conformes à la machine d'état", () => {
    assert.equal(canTransition(DELIVERY_STATUS.DRIVER_ASSIGNED, DELIVERY_STATUS.DRIVER_ACCEPTED), true);
    assert.equal(canTransition(DELIVERY_STATUS.PICKED_UP, DELIVERY_STATUS.IN_TRANSIT), true);
    assert.equal(
      canTransition(DELIVERY_STATUS.IN_TRANSIT, DELIVERY_STATUS.DRIVER_ARRIVED_DELIVERY),
      true,
    );
  });

  it("les libellés sont compréhensibles par le vendeur", () => {
    assert.match(describeOperatorAction("arrived_delivery"), /client/i);
    assert.match(describeOperatorAction("in_transit"), /transit/i);
  });
});
