/**
 * §8 – Workflow d'inscription des livreurs : statuts, transitions et règles de
 * modification. Un livreur non approuvé ne peut jamais être considéré comme actif.
 */

import test from "node:test";
import assert from "node:assert/strict";

import { DRIVER_STATUS } from "../../app/lib/delivery/constants";
import {
  DRIVER_EDITABLE_FIELDS,
  DRIVER_ONBOARDING_STEPS,
  DriverStatusTransitionError,
  assertDriverStatusTransition,
  assessDriverApplication,
  canDriverEditField,
  canDriverStatusTransition,
  canDriverSubmitApplication,
  canDriverUploadDocuments,
  driverNeedsApprovalBeforeMissions,
  driverStatusAfterDocumentChange,
  isDriverActiveForMissions,
  isDriverStatus,
} from "../../app/lib/delivery/driverWorkflow";

test("un dossier doit passer par l'examen avant d'être approuvé", () => {
  assert.equal(
    canDriverStatusTransition(DRIVER_STATUS.PENDING, DRIVER_STATUS.APPROVED),
    false,
    "pending → approved doit être interdit",
  );
  assert.equal(canDriverStatusTransition(DRIVER_STATUS.PENDING, DRIVER_STATUS.UNDER_REVIEW), true);
  assert.equal(canDriverStatusTransition(DRIVER_STATUS.UNDER_REVIEW, DRIVER_STATUS.APPROVED), true);
  assert.throws(
    () => assertDriverStatusTransition(DRIVER_STATUS.PENDING, DRIVER_STATUS.APPROVED),
    (error: unknown) => error instanceof DriverStatusTransitionError,
  );
});

test("l'administration peut suspendre, refuser, corriger ou réactiver", () => {
  assert.equal(canDriverStatusTransition(DRIVER_STATUS.APPROVED, DRIVER_STATUS.SUSPENDED), true);
  assert.equal(canDriverStatusTransition(DRIVER_STATUS.SUSPENDED, DRIVER_STATUS.APPROVED), true);
  assert.equal(canDriverStatusTransition(DRIVER_STATUS.UNDER_REVIEW, DRIVER_STATUS.REJECTED), true);
  assert.equal(canDriverStatusTransition(DRIVER_STATUS.APPROVED, DRIVER_STATUS.PENDING), true);
  assert.equal(canDriverStatusTransition(DRIVER_STATUS.EXPIRED, DRIVER_STATUS.UNDER_REVIEW), true);
});

test("un statut de livreur inconnu est rejeté", () => {
  assert.equal(isDriverStatus("pending"), true);
  assert.equal(isDriverStatus("approved"), true);
  assert.equal(isDriverStatus("super_livreur"), false);
  assert.equal(isDriverStatus(null), false);
});

test("seul un livreur approuvé peut recevoir des missions", () => {
  assert.equal(isDriverActiveForMissions(DRIVER_STATUS.APPROVED), true);
  for (const status of Object.values(DRIVER_STATUS)) {
    if (status === DRIVER_STATUS.APPROVED) continue;
    assert.equal(isDriverActiveForMissions(status), false, `${status} ne doit pas être actif`);
    assert.equal(driverNeedsApprovalBeforeMissions(status), true);
  }
});

test("les champs modifiables dépendent du statut", () => {
  assert.equal(canDriverEditField(DRIVER_STATUS.PENDING, "vehicle"), true);
  assert.equal(canDriverEditField(DRIVER_STATUS.PENDING, "full_name"), true);
  assert.equal(canDriverEditField(DRIVER_STATUS.APPROVED, "vehicle"), false);
  assert.equal(canDriverEditField(DRIVER_STATUS.APPROVED, "phone"), true);
  assert.equal(canDriverEditField(DRIVER_STATUS.SUSPENDED, "full_name"), false);

  // Le nom complet n'est plus modifiable une fois le dossier examiné.
  assert.equal(DRIVER_EDITABLE_FIELDS.approved.includes("full_name"), false);
});

test("le dépôt de documents est bloqué pendant une suspension", () => {
  assert.equal(canDriverUploadDocuments(DRIVER_STATUS.APPROVED), true);
  assert.equal(canDriverUploadDocuments(DRIVER_STATUS.PENDING), true);
  assert.equal(canDriverUploadDocuments(DRIVER_STATUS.SUSPENDED), false);
});

test("modifier un document d'un livreur approuvé relance la vérification", () => {
  assert.equal(driverStatusAfterDocumentChange(DRIVER_STATUS.APPROVED), DRIVER_STATUS.UNDER_REVIEW);
  assert.equal(driverStatusAfterDocumentChange(DRIVER_STATUS.EXPIRED), DRIVER_STATUS.UNDER_REVIEW);
  assert.equal(driverStatusAfterDocumentChange(DRIVER_STATUS.PENDING), DRIVER_STATUS.PENDING);
  assert.equal(driverStatusAfterDocumentChange(DRIVER_STATUS.REJECTED), DRIVER_STATUS.REJECTED);
});

test("la soumission d'une candidature n'est possible que sur certains statuts", () => {
  assert.equal(canDriverSubmitApplication(null), true);
  assert.equal(canDriverSubmitApplication(DRIVER_STATUS.PENDING), true);
  assert.equal(canDriverSubmitApplication(DRIVER_STATUS.REJECTED), true);
  assert.equal(canDriverSubmitApplication(DRIVER_STATUS.EXPIRED), true);
  assert.equal(canDriverSubmitApplication(DRIVER_STATUS.UNDER_REVIEW), false);
  assert.equal(canDriverSubmitApplication(DRIVER_STATUS.APPROVED), false);
  assert.equal(canDriverSubmitApplication(DRIVER_STATUS.SUSPENDED), false);
});

test("le parcours d'inscription contient les étapes du cahier des charges", () => {
  const ids = DRIVER_ONBOARDING_STEPS.map((step) => step.id);
  assert.deepEqual(ids, ["account", "identity", "vehicle", "documents", "terms", "review"]);
});

test("une candidature incomplète est détectée avant soumission", () => {
  const empty = assessDriverApplication({
    fullName: "",
    phone: "",
    city: null,
    countryCode: "TG",
    vehicle: null,
    acceptedTerms: false,
    documents: [],
  });
  assert.equal(empty.complete, false);
  assert.ok(empty.missing.length >= 3);
  assert.equal(empty.missingDocuments.length, 4);
});

test("une candidature complète est acceptée", () => {
  const complete = assessDriverApplication({
    fullName: "Kossi Adjovi",
    phone: "+228 90 00 00 00",
    city: "Lomé",
    countryCode: "TG",
    vehicle: { vehicleType: "moto", plateNumber: "AB 1234 TG", capacityWeightKg: 30 },
    acceptedTerms: true,
    documents: [
      { docType: "id_card", status: "approved" },
      { docType: "driver_license", status: "approved" },
      { docType: "vehicle_registration", status: "approved" },
      { docType: "vehicle_photo", status: "approved" },
    ],
  });
  assert.deepEqual(complete.missing, []);
  assert.deepEqual(complete.missingDocuments, []);
  assert.equal(complete.complete, true);
});

test("des documents refusés rendent la candidature incomplète", () => {
  const assessment = assessDriverApplication({
    fullName: "Kossi Adjovi",
    phone: "+228 90 00 00 00",
    city: null,
    countryCode: "TG",
    vehicle: { vehicleType: "moto" },
    acceptedTerms: true,
    documents: [
      { docType: "id_card", status: "rejected" },
      { docType: "driver_license", status: "approved" },
      { docType: "vehicle_registration", status: "approved" },
      { docType: "vehicle_photo", status: "pending" },
    ],
  });
  assert.equal(assessment.complete, false);
  assert.ok(assessment.missingDocuments.includes("id_card"));
  assert.ok(assessment.missingDocuments.includes("vehicle_photo"));
});

