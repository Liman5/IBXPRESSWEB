/**
 * §13, §14, §33 – Règles d'usage des codes et politique de preuve.
 */

import test from "node:test";
import assert from "node:assert/strict";

import { DELIVERY_CONFIG } from "../../app/lib/delivery/config";
import {
  CODE_FAILURE_REASONS,
  CODE_PURPOSES,
  PROOF_KINDS,
  attemptsRemaining,
  buildProofStoragePath,
  codeTtlMinutes,
  computeCodeExpiry,
  evaluateCodeAvailability,
  hasRequiredPickupProof,
  pickupProofRequirements,
  proofExtensionForMimeType,
  validateProofUploadMeta,
} from "../../app/lib/delivery/codePolicy";

const NOW = new Date("2026-01-01T12:00:00Z");

function state(overrides: Partial<{ consumedAt: string | null; expiresAt: string; attempts: number; maxAttempts: number }> = {}) {
  return {
    consumedAt: null,
    expiresAt: "2026-01-01T13:00:00Z",
    attempts: 0,
    maxAttempts: 5,
    ...overrides,
  };
}

test("un code valide est utilisable", () => {
  assert.deepEqual(evaluateCodeAvailability(state(), NOW), { available: true });
  assert.equal(attemptsRemaining(state({ attempts: 2 })), 3);
});

test("un code consommé, expiré ou verrouillé est refusé", () => {
  assert.deepEqual(evaluateCodeAvailability(state({ consumedAt: "2026-01-01T11:00:00Z" }), NOW), {
    available: false,
    reason: CODE_FAILURE_REASONS.ALREADY_USED,
  });
  assert.deepEqual(evaluateCodeAvailability(state({ expiresAt: "2026-01-01T11:00:00Z" }), NOW), {
    available: false,
    reason: CODE_FAILURE_REASONS.EXPIRED,
  });
  assert.deepEqual(evaluateCodeAvailability(state({ attempts: 5 }), NOW), {
    available: false,
    reason: CODE_FAILURE_REASONS.TOO_MANY_ATTEMPTS,
  });
  assert.equal(attemptsRemaining(state({ attempts: 5 })), 0);
});

test("la durée de vie dépend de l'usage", () => {
  assert.equal(codeTtlMinutes(CODE_PURPOSES.PICKUP), DELIVERY_CONFIG.codes.ttlMinutesByPurpose.pickup);
  assert.equal(
    codeTtlMinutes(CODE_PURPOSES.DELIVERY),
    DELIVERY_CONFIG.codes.ttlMinutesByPurpose.delivery,
  );

  const expiry = new Date(computeCodeExpiry(CODE_PURPOSES.PICKUP, NOW));
  assert.equal(
    expiry.getTime(),
    NOW.getTime() + DELIVERY_CONFIG.codes.ttlMinutesByPurpose.pickup * 60_000,
  );
});

test("aucune photo n'est exigée sous le seuil de valeur", () => {
  const low = pickupProofRequirements(10_000);
  assert.equal(low.photoRequired, false);
  assert.equal(low.reason, undefined);
  assert.equal(hasRequiredPickupProof([], low), true);
});

test("une photo est exigée au-dessus du seuil de valeur", () => {
  const threshold = DELIVERY_CONFIG.proof.pickup.photoRequiredAboveValue ?? 0;
  const high = pickupProofRequirements(threshold + 1);
  assert.equal(high.photoRequired, true);
  assert.ok((high.reason ?? "").length > 0);

  assert.equal(hasRequiredPickupProof([], high), false);
  assert.equal(hasRequiredPickupProof([{ kind: PROOF_KINDS.WEIGHT }], high), false);
  assert.equal(hasRequiredPickupProof([{ kind: PROOF_KINDS.PICKUP_PHOTO }], high), true);
  assert.equal(hasRequiredPickupProof([{ kind: PROOF_KINDS.PACKAGING_PHOTO }], high), true);
});

test("les fichiers de preuve sont contrôlés", () => {
  assert.equal(validateProofUploadMeta({ mimeType: "image/jpeg", sizeBytes: 1024 }).ok, true);
  assert.equal(validateProofUploadMeta({ mimeType: "application/pdf", sizeBytes: 1024 }).ok, false);
  assert.equal(
    validateProofUploadMeta({
      mimeType: "image/png",
      sizeBytes: DELIVERY_CONFIG.proof.pickup.maxFileSizeBytes + 1,
    }).ok,
    false,
  );
  assert.equal(validateProofUploadMeta({}).ok, false);

  assert.equal(proofExtensionForMimeType("image/webp"), "webp");
  assert.equal(proofExtensionForMimeType("image/gif"), null);
});

test("le chemin de preuve est cloisonné par mission", () => {
  const deliveryId = "11111111-2222-3333-4444-555555555555";
  assert.equal(
    buildProofStoragePath(deliveryId, "pickup_photo", "image/jpeg", 1),
    `deliveries/${deliveryId}/pickup_photo-1.jpg`,
  );
  assert.equal(buildProofStoragePath("pas-un-uuid", "pickup_photo", "image/jpeg"), null);
  assert.equal(buildProofStoragePath(deliveryId, "Photo", "image/jpeg"), null);
  assert.equal(buildProofStoragePath(deliveryId, "pickup_photo", "application/pdf"), null);
});
