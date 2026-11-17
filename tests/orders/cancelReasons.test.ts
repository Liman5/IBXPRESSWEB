/**
 * Annulation d'une commande : motifs proposés au vendeur.
 *
 * Vérifie que le client reçoit toujours un motif LISIBLE (jamais un code
 * technique) et que « Autre » exige une précision.
 */

import test from "node:test";
import assert from "node:assert/strict";

import {
  CANCEL_REASON_MAX_LENGTH,
  ORDER_CANCEL_REASONS,
  findCancelReason,
  isCancelReasonReady,
  resolveCancelReason,
} from "../../app/lib/orders/cancelReasons";

test("la liste contient les motifs attendus et un seul « Autre »", () => {
  assert.ok(ORDER_CANCEL_REASONS.length >= 6);
  const others = ORDER_CANCEL_REASONS.filter((entry) => entry.requiresDetail);
  assert.equal(others.length, 1);
  assert.equal(others[0].code, "other");
});

test("un motif connu est enregistré en clair, jamais sous forme de code", () => {
  assert.equal(resolveCancelReason("stock", null), "Rupture de stock");
  assert.equal(resolveCancelReason("damaged", "ignoré"), "Article endommagé ou défectueux");
});

test("« Autre » exige une précision et la conserve", () => {
  assert.equal(resolveCancelReason("other", "   "), null);
  assert.equal(resolveCancelReason("other", "  Adresse fermée à 18 h  "), "Adresse fermée à 18 h");
});

test("« Autre » n'est pas validé sous 3 caractères", () => {
  assert.equal(isCancelReasonReady("other", "ab"), false);
  assert.equal(isCancelReasonReady("other", "abc"), true);
  assert.equal(isCancelReasonReady("stock", null), true);
});

test("un code inconnu retombe sur le texte libre (compatibilité)", () => {
  assert.equal(resolveCancelReason("ancien_code", "Motif saisi à la main"), "Motif saisi à la main");
  assert.equal(resolveCancelReason(null, null), null);
});

test("le motif est borné en longueur", () => {
  const long = "x".repeat(CANCEL_REASON_MAX_LENGTH + 50);
  assert.equal(resolveCancelReason("other", long)?.length, CANCEL_REASON_MAX_LENGTH);
});

test("findCancelReason ignore les codes vides ou inconnus", () => {
  assert.equal(findCancelReason(null), null);
  assert.equal(findCancelReason(""), null);
  assert.equal(findCancelReason("inconnu"), null);
  assert.equal(findCancelReason("delay")?.label, "Délai de livraison impossible à tenir");
});
