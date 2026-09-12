/**
 * IBXpress – Livraison : retours, incidents et litiges (§23 à §26).
 */

import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  DISPUTE_STATUS,
  INCIDENT_TYPES,
  RESPONSIBLE_PARTY_LABELS,
  RETURN_REASONS,
  RETURN_STATUS,
  RETURN_STATUS_LABELS,
  canAdvanceReturn,
  canAssignResponsibility,
  canTransitionDispute,
  isIncidentType,
  isTerminalReturn,
  resolveResponsibility,
  validateDisputeInput,
  validateResolution,
  validateReturnInput,
} from "../../app/lib/delivery/casePolicy";

describe("incidents et responsabilité (§23, §24)", () => {
  it("reconnaît uniquement les types prévus", () => {
    assert.equal(isIncidentType("package_damaged"), true);
    assert.equal(isIncidentType("inventé"), false);
    assert.ok(Object.keys(INCIDENT_TYPES).length >= 8);
  });

  it("n'attribue JAMAIS de responsabilité automatique", () => {
    assert.equal(resolveResponsibility(undefined), "unknown");
    assert.equal(resolveResponsibility("le livreur"), "unknown");
    assert.equal(resolveResponsibility("driver"), "driver");
    assert.equal(RESPONSIBLE_PARTY_LABELS.unknown, "À déterminer");
  });

  it("interdit une responsabilité sans preuve ni décision écrite", () => {
    assert.equal(
      canAssignResponsibility({ hasEvidence: false, hasResolutionNote: true, party: "seller" })
        .allowed,
      false,
    );
    assert.equal(
      canAssignResponsibility({ hasEvidence: true, hasResolutionNote: false, party: "seller" })
        .allowed,
      false,
    );
    assert.equal(
      canAssignResponsibility({ hasEvidence: true, hasResolutionNote: true, party: "seller" })
        .allowed,
      true,
    );
    // Rester « à déterminer » est toujours permis.
    assert.equal(
      canAssignResponsibility({ hasEvidence: false, hasResolutionNote: false, party: "unknown" })
        .allowed,
      true,
    );
  });
});

describe("retours (§25)", () => {
  it("les motifs couvrent le cahier des charges", () => {
    for (const reason of [
      "buyer_absent",
      "buyer_refused",
      "wrong_address",
      "not_as_described",
      "damaged",
      "seller_unavailable",
      "payment_issue",
      "transport_incident",
    ]) {
      assert.ok(reason in RETURN_REASONS, reason);
    }
  });

  it("respecte l'ordre du workflow, sans saut d'étape", () => {
    assert.equal(
      canAdvanceReturn(RETURN_STATUS.REQUIRED, RETURN_STATUS.ASSIGNED),
      true,
    );
    assert.equal(
      canAdvanceReturn(RETURN_STATUS.REQUIRED, RETURN_STATUS.RETURNED),
      false,
    );
    assert.equal(canAdvanceReturn(RETURN_STATUS.ASSIGNED, RETURN_STATUS.PICKUP), true);
    assert.equal(canAdvanceReturn(RETURN_STATUS.PICKUP, RETURN_STATUS.IN_TRANSIT), true);
    assert.equal(canAdvanceReturn(RETURN_STATUS.IN_TRANSIT, RETURN_STATUS.RETURNED), true);
  });

  it("un retour terminé ou annulé ne bouge plus", () => {
    assert.equal(isTerminalReturn(RETURN_STATUS.RETURNED), true);
    assert.equal(isTerminalReturn(RETURN_STATUS.CANCELLED), true);
    assert.equal(isTerminalReturn(RETURN_STATUS.REQUIRED), false);
    assert.equal(RETURN_STATUS_LABELS.returned_to_seller, "Retourné au vendeur");
  });

  it("un motif inconnu est refusé", () => {
    assert.equal(validateReturnInput({ reason: "inconnu" }).ok, false);
    assert.equal(validateReturnInput({ reason: "damaged" }).ok, true);
  });
});

describe("litiges (§26)", () => {
  it("exige un sujet exploitable", () => {
    assert.equal(validateDisputeInput({ subject: "oui" }).ok, false);
    assert.equal(validateDisputeInput({ subject: "Colis jamais reçu" }).ok, true);
  });

  it("refuse une catégorie inconnue", () => {
    assert.equal(
      validateDisputeInput({ subject: "Colis jamais reçu", category: "nimporte" }).ok,
      false,
    );
  });

  it("respecte le cycle de traitement", () => {
    assert.equal(canTransitionDispute(DISPUTE_STATUS.OPEN, DISPUTE_STATUS.INVESTIGATING), true);
    assert.equal(canTransitionDispute(DISPUTE_STATUS.OPEN, DISPUTE_STATUS.CLOSED), false);
    assert.equal(canTransitionDispute(DISPUTE_STATUS.RESOLVED, DISPUTE_STATUS.CLOSED), true);
    assert.equal(canTransitionDispute(DISPUTE_STATUS.CLOSED, DISPUTE_STATUS.OPEN), false);
  });

  it("une décision écrite est obligatoire pour résoudre ou rejeter", () => {
    assert.equal(
      validateResolution({ status: DISPUTE_STATUS.RESOLVED, resolution: "court" }).ok,
      true,
    );
    assert.equal(
      validateResolution({ status: DISPUTE_STATUS.RESOLVED, resolution: "court" }).errors.length,
      1,
    );
    assert.equal(
      validateResolution({
        status: DISPUTE_STATUS.RESOLVED,
        resolution: "Remboursement partiel accepté après vérification des preuves.",
      }).ok,
      true,
    );
    assert.equal(
      validateResolution({ status: DISPUTE_STATUS.INVESTIGATING, resolution: "" }).ok,
      true,
    );
  });
});
