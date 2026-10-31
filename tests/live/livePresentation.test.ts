import test from "node:test";
import assert from "node:assert/strict";

import {
  LIVE_LABELS,
  sanitizeLiveLabels,
  sanitizeSizeGuideText,
} from "../../app/lib/live/policy";

/** Phase 3 – fiche produit du live : tailles bornées, étiquettes fermées. */

test("tailles : lignes nettoyées, vides retirées, 15 lignes maximum", () => {
  const text = sanitizeSizeGuideText("  M | 160-165 cm \n\n L | 165-170 cm  \r\n");
  assert.equal(text, "M | 160-165 cm\nL | 165-170 cm");

  const many = Array.from({ length: 30 }, (_, index) => `T${index}`).join("\n");
  assert.equal(sanitizeSizeGuideText(many).split("\n").length, 15);

  assert.equal(sanitizeSizeGuideText("x".repeat(1000)).length, 400);
  assert.equal(sanitizeSizeGuideText(null), "");
  assert.equal(sanitizeSizeGuideText({}), "");
});

test("étiquettes : uniquement la liste fermée, sans doublon", () => {
  assert.deepEqual(sanitizeLiveLabels([LIVE_LABELS[0], LIVE_LABELS[0]]), [LIVE_LABELS[0]]);
  assert.deepEqual(sanitizeLiveLabels([LIVE_LABELS[1], "Autre", 42]), [LIVE_LABELS[1]]);
  assert.deepEqual(sanitizeLiveLabels("Livraison offerte"), []);
  assert.deepEqual(sanitizeLiveLabels(null), []);
  assert.equal(LIVE_LABELS.length, 4);
});
