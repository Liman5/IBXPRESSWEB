/**
 * §8 et §33 – Validation serveur des entrées liées aux livreurs.
 */

import test from "node:test";
import assert from "node:assert/strict";

import {
  validateDriverAdminActionInput,
  validateDriverApplicationInput,
  validateDriverContactInput,
  validateDriverDocumentMetaInput,
} from "../../app/lib/delivery/validation";

const VALID_APPLICATION = {
  fullName: "Kossi Adjovi",
  phone: "+228 90 00 00 00",
  city: "Lomé",
  countryCode: "tg",
  acceptedTerms: true,
  vehicle: {
    vehicleType: "moto",
    plateNumber: "AB 1234 TG",
    brand: "Yamaha",
    capacityWeightKg: "30",
  },
};

test("une candidature livreur valide est normalisée", () => {
  const result = validateDriverApplicationInput(VALID_APPLICATION);
  assert.equal(result.ok, true);
  assert.equal(result.value?.fullName, "Kossi Adjovi");
  assert.equal(result.value?.countryCode, "TG");
  assert.equal(result.value?.vehicle.vehicleType, "moto");
  assert.equal(result.value?.vehicle.capacityWeightKg, 30);
});

test("l'acceptation des conditions de service est obligatoire", () => {
  const result = validateDriverApplicationInput({ ...VALID_APPLICATION, acceptedTerms: false });
  assert.equal(result.ok, false);
  assert.ok(result.errors.some((message) => message.includes("conditions")));
});

test("le véhicule et le téléphone sont contrôlés", () => {
  const noVehicle = validateDriverApplicationInput({ ...VALID_APPLICATION, vehicle: null });
  assert.equal(noVehicle.ok, false);

  const badType = validateDriverApplicationInput({
    ...VALID_APPLICATION,
    vehicle: { vehicleType: "soucoupe-volante" },
  });
  assert.equal(badType.ok, false);

  const badPhone = validateDriverApplicationInput({ ...VALID_APPLICATION, phone: "abc" });
  assert.equal(badPhone.ok, false);

  const badCapacity = validateDriverApplicationInput({
    ...VALID_APPLICATION,
    vehicle: { vehicleType: "moto", capacityWeightKg: "999999" },
  });
  assert.equal(badCapacity.ok, false);

  assert.equal(validateDriverApplicationInput(null).ok, false);
});

test("les champs de contact modifiables sont validés", () => {
  const ok = validateDriverContactInput({ phone: "+228 90 00 00 00", city: "Lomé", isAvailable: true });
  assert.equal(ok.ok, true);
  assert.equal(ok.value?.isAvailable, true);

  const partial = validateDriverContactInput({ isAvailable: false });
  assert.equal(partial.ok, true);
  assert.equal(partial.value?.phone, null);
  assert.equal(partial.value?.city, null);

  assert.equal(validateDriverContactInput({ phone: "12" }).ok, false);
  assert.equal(validateDriverContactInput({ city: "x".repeat(200) }).ok, false);
});

test("une action d'administration invalide est refusée", () => {
  assert.equal(validateDriverAdminActionInput({ status: "inconnu" }).ok, false);
  assert.equal(validateDriverAdminActionInput({ status: "approved", level: 99 }).ok, false);
  assert.equal(validateDriverAdminActionInput({ status: "approved", verificationLevel: 9 }).ok, false);
  assert.equal(validateDriverAdminActionInput({ status: "approved", level: 2 }).ok, true);
});

test("refuser ou suspendre un livreur exige un motif", () => {
  const rejectWithoutNote = validateDriverAdminActionInput({ status: "rejected" });
  assert.equal(rejectWithoutNote.ok, false);
  assert.ok(rejectWithoutNote.errors.some((message) => message.includes("motif")));

  const suspendWithoutNote = validateDriverAdminActionInput({ status: "suspended" });
  assert.equal(suspendWithoutNote.ok, false);

  const rejectWithNote = validateDriverAdminActionInput({
    status: "rejected",
    reviewNote: "Documents illisibles",
  });
  assert.equal(rejectWithNote.ok, true);
  assert.equal(rejectWithNote.value?.reviewNote, "Documents illisibles");

  // L'approbation n'exige aucun motif.
  assert.equal(validateDriverAdminActionInput({ status: "approved" }).ok, true);
});

test("les métadonnées d'un document sont contrôlées", () => {
  const ok = validateDriverDocumentMetaInput({ docType: "id_card" });
  assert.equal(ok.ok, true);
  assert.equal(ok.value?.expiresAt, null);

  const withExpiry = validateDriverDocumentMetaInput({
    docType: "insurance",
    expiresAt: "2027-01-31",
  });
  assert.equal(withExpiry.ok, true);
  assert.equal(typeof withExpiry.value?.expiresAt, "string");

  assert.equal(validateDriverDocumentMetaInput({ docType: "inconnu" }).ok, false);
  assert.equal(validateDriverDocumentMetaInput({ docType: "id_card", expiresAt: "zzz" }).ok, false);
});
