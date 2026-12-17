/**
 * IBXpress – Livraison : code de livraison et preuve de livraison (§18, §19).
 */

import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { DELIVERY_CONFIG } from "../../app/lib/delivery/config";
import {
  CODE_PURPOSES,
  DELIVERY_PROOF_KINDS,
  codeTtlMinutes,
  deliveryProofRequirements,
  isDeliveryProofKind,
  isProofWindowOpen,
} from "../../app/lib/delivery/codePolicy";
import {
  DELIVERY_STATUS,
  DELIVERY_STATUS_LABELS,
} from "../../app/lib/delivery/constants";
import {
  canTransition,
  transitionRequiresVerification,
} from "../../app/lib/delivery/stateMachine";

const NOW = new Date("2026-03-01T12:00:00.000Z");

function minutesAgo(minutes: number): string {
  return new Date(NOW.getTime() - minutes * 60 * 1000).toISOString();
}

describe("code de livraison (§18)", () => {
  it("suit les durées validées : 30 minutes pour la collecte, 120 pour la livraison", () => {
    const pickup = codeTtlMinutes(CODE_PURPOSES.PICKUP);
    const delivery = codeTtlMinutes(CODE_PURPOSES.DELIVERY);
    // Règle validée (§12) : le code de collecte expire au bout de 30 minutes ;
    // le code de livraison, remis de la main à la main, garde ses 120 minutes.
    assert.equal(pickup, 30);
    assert.equal(delivery, 120);
    assert.equal(pickup, DELIVERY_CONFIG.codes.ttlMinutesByPurpose.pickup);
    assert.equal(delivery, DELIVERY_CONFIG.codes.ttlMinutesByPurpose.delivery);
  });

  it("la livraison n'est atteignable que par le code de livraison", () => {
    assert.equal(
      transitionRequiresVerification(
        DELIVERY_STATUS.DELIVERY_VERIFICATION,
        DELIVERY_STATUS.DELIVERED,
      ),
      "delivery_code",
    );
    assert.equal(canTransition(DELIVERY_STATUS.DELIVERY_VERIFICATION, DELIVERY_STATUS.DELIVERED), true);
    // On ne peut pas sauter l'étape de vérification.
    assert.equal(canTransition(DELIVERY_STATUS.DRIVER_ARRIVED_DELIVERY, DELIVERY_STATUS.DELIVERED), false);
  });

  it("le libellé de l'étape de vérification est explicite", () => {
    assert.match(DELIVERY_STATUS_LABELS.delivery_verification, /code/i);
  });
});

describe("preuve de livraison (§19)", () => {
  it("aucune photo n'est obligatoire par défaut", () => {
    const requirements = deliveryProofRequirements();
    assert.equal(requirements.photoRequired, false);
    assert.equal(requirements.allowSignature, true);
  });

  it("les types acceptés sont ceux prévus par la politique", () => {
    assert.equal(isDeliveryProofKind("delivery_photo"), true);
    assert.equal(isDeliveryProofKind("signature"), true);
    assert.equal(isDeliveryProofKind("pickup_photo"), false);
    assert.ok(DELIVERY_PROOF_KINDS.includes("delivery_photo"));
  });

  it("une preuve de livraison est refusée avant la prise en charge", () => {
    assert.equal(
      isProofWindowOpen({
        kind: "delivery_photo",
        status: DELIVERY_STATUS.DRIVER_ACCEPTED,
        deliveredAt: null,
        now: NOW,
      }),
      false,
    );
  });

  it("une preuve de livraison est acceptée pendant le transit et à l'arrivée", () => {
    for (const status of ["picked_up", "in_transit", "driver_arrived_delivery", "delivery_verification"]) {
      assert.equal(
        isProofWindowOpen({ kind: "delivery_photo", status, deliveredAt: null, now: NOW }),
        true,
        `statut ${status}`,
      );
    }
  });

  it("après livraison, la preuve reste possible dans la fenêtre configurée", () => {
    const windowMinutes = DELIVERY_CONFIG.proof.delivery.afterDeliveryWindowMinutes;
    assert.equal(
      isProofWindowOpen({
        kind: "delivery_photo",
        status: "delivered",
        deliveredAt: minutesAgo(windowMinutes - 1),
        now: NOW,
      }),
      true,
    );
    assert.equal(
      isProofWindowOpen({
        kind: "delivery_photo",
        status: "delivered",
        deliveredAt: minutesAgo(windowMinutes + 1),
        now: NOW,
      }),
      false,
    );
  });

  it("une preuve de collecte n'est plus acceptée après la livraison", () => {
    assert.equal(
      isProofWindowOpen({
        kind: "pickup_photo",
        status: "delivered",
        deliveredAt: minutesAgo(1),
        now: NOW,
      }),
      false,
    );
  });
});
