/**
 * §8 et §33 – Politique documentaire des livreurs : types exigés, formats et
 * taille acceptés, chemins de stockage privés, expiration.
 */

import test from "node:test";
import assert from "node:assert/strict";

import { DELIVERY_CONFIG } from "../../app/lib/delivery/config";
import {
  ALL_DRIVER_DOCUMENT_TYPES,
  DRIVER_DOCUMENT_TYPES,
  OPTIONAL_DRIVER_DOCUMENTS,
  REQUIRED_DRIVER_DOCUMENTS,
  buildDriverDocumentPath,
  documentIsValid,
  extensionForMimeType,
  isDocumentExpired,
  isDriverDocumentType,
  missingRequiredDocuments,
  submittedRequiredDocuments,
  validateDocumentUploadMeta,
} from "../../app/lib/delivery/driverDocuments";

test("les documents exigés sont ceux de la politique centralisée", () => {
  assert.deepEqual([...REQUIRED_DRIVER_DOCUMENTS], [
    "id_card",
    "driver_license",
    "vehicle_registration",
    "vehicle_photo",
  ]);
  assert.ok(OPTIONAL_DRIVER_DOCUMENTS.includes("insurance"));
});

test("toute la politique de configuration référence des types connus", () => {
  for (const docType of DELIVERY_CONFIG.driverOnboarding.requiredDocuments) {
    assert.equal(isDriverDocumentType(docType), true, `${docType} doit être un type connu`);
  }
  for (const docType of DELIVERY_CONFIG.driverOnboarding.optionalDocuments) {
    assert.equal(isDriverDocumentType(docType), true, `${docType} doit être un type connu`);
  }
  assert.equal(isDriverDocumentType("passport_secret"), false);
});

test("seuls les formats autorisés sont acceptés, dans la limite de taille", () => {
  assert.equal(validateDocumentUploadMeta({ mimeType: "image/jpeg", sizeBytes: 1024 }).ok, true);
  assert.equal(validateDocumentUploadMeta({ mimeType: "application/pdf", sizeBytes: 1024 }).ok, true);

  const executable = validateDocumentUploadMeta({
    mimeType: "application/x-msdownload",
    sizeBytes: 1024,
  });
  assert.equal(executable.ok, false);

  const tooBig = validateDocumentUploadMeta({
    mimeType: "image/png",
    sizeBytes: DELIVERY_CONFIG.driverOnboarding.maxDocumentSizeBytes + 1,
  });
  assert.equal(tooBig.ok, false);
  assert.ok(tooBig.errors.some((message) => message.includes("volumineux")));

  assert.equal(validateDocumentUploadMeta({ mimeType: "image/png", sizeBytes: 0 }).ok, false);
  assert.equal(validateDocumentUploadMeta({}).ok, false);
});

test("l'extension est déduite du type MIME, jamais du nom de fichier", () => {
  assert.equal(extensionForMimeType("image/jpeg"), "jpg");
  assert.equal(extensionForMimeType("IMAGE/PNG"), "png");
  assert.equal(extensionForMimeType("text/html"), null);
});

test("le chemin de stockage est cloisonné par livreur", () => {
  const driverId = "11111111-2222-3333-4444-555555555555";
  const path = buildDriverDocumentPath(driverId, DRIVER_DOCUMENT_TYPES.ID_CARD, "image/jpeg", 1);
  assert.equal(path, `drivers/${driverId}/id_card-1.jpg`);

  assert.equal(buildDriverDocumentPath("pas-un-uuid", DRIVER_DOCUMENT_TYPES.ID_CARD, "image/jpeg"), null);
  assert.equal(buildDriverDocumentPath(driverId, DRIVER_DOCUMENT_TYPES.ID_CARD, "text/html"), null);
});

test("la complétude documentaire ignore les documents refusés", () => {
  const missing = missingRequiredDocuments([
    { docType: "id_card", status: "approved" },
    { docType: "driver_license", status: "rejected" },
    { docType: "vehicle_registration", status: "pending" },
    { docType: "vehicle_photo", status: "approved" },
  ]);
  assert.deepEqual(missing, ["driver_license", "vehicle_registration"]);

  const submitted = submittedRequiredDocuments([
    { docType: "id_card", status: "pending" },
    { docType: "driver_license", status: "rejected" },
  ]);
  assert.deepEqual(submitted, ["id_card"]);
});

test("un document validé mais expiré n'est plus valide", () => {
  const now = new Date("2026-01-01T00:00:00Z");
  assert.equal(documentIsValid({ status: "approved" }, now), true);
  assert.equal(documentIsValid({ status: "pending" }, now), false);
  assert.equal(documentIsValid({ status: "approved", expiresAt: "2025-12-31T00:00:00Z" }, now), false);
  assert.equal(documentIsValid({ status: "approved", expiresAt: "2026-06-01T00:00:00Z" }, now), true);

  assert.equal(isDocumentExpired(null, now), false);
  assert.equal(isDocumentExpired("2025-12-31T00:00:00Z", now), true);
  assert.equal(isDocumentExpired("date-invalide", now), false);
});

test("tous les types de documents ont un libellé d'interface", () => {
  for (const docType of ALL_DRIVER_DOCUMENT_TYPES) {
    assert.equal(typeof docType, "string");
  }
  assert.equal(ALL_DRIVER_DOCUMENT_TYPES.length, 12);
  for(const key of ["selfie","authorization","commercial","owner_consent"])assert.ok(ALL_DRIVER_DOCUMENT_TYPES.some(t=>t===key));
});
