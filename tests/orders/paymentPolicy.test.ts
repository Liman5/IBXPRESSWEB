/**
 * IBXpress – Clôture des commandes impayées : les règles qui protègent l'argent.
 *
 * Reconnaître une créance comme irrécouvrable retire une recette au vendeur :
 * cette décision ne doit jamais être possible par accident, ni pouvoir maquiller
 * une vente encaissée en perte.
 */

import assert from "node:assert/strict";
import { test } from "node:test";

import {
  WRITE_OFF_MIN_REASON_LENGTH,
  isCashOnDeliveryPayment,
  isSettledPayment,
  isWriteOffCandidate,
  isWrittenOff,
  paymentStatusLabel,
  validateWriteOffReason,
} from "../../app/lib/orders/paymentPolicy";

test("une commande jamais réglée est clôturable", () => {
  assert.equal(isWriteOffCandidate({ paymentStatus: "unpaid", status: "delivered" }), true);
  assert.equal(isWriteOffCandidate({ paymentStatus: "declared", status: "delivered" }), true);
});

test("une commande réglée ne peut JAMAIS être clôturée comme impayée", () => {
  assert.equal(isSettledPayment("paid"), true);
  assert.equal(isSettledPayment("cod_collected"), true);
  assert.equal(isWriteOffCandidate({ paymentStatus: "paid", status: "delivered" }), false);
  assert.equal(isWriteOffCandidate({ paymentStatus: "cod_collected", status: "delivered" }), false);
});

test("une commande en paiement à la livraison suit son propre circuit", () => {
  assert.equal(isCashOnDeliveryPayment("cod_pending"), true);
  assert.equal(isCashOnDeliveryPayment("cod_incident"), true);
  assert.equal(isWriteOffCandidate({ paymentStatus: "cod_pending", status: "pending" }), false);
});

test("une commande annulée ou déjà clôturée est écartée", () => {
  assert.equal(isWriteOffCandidate({ paymentStatus: "unpaid", status: "cancelled" }), false);
  assert.equal(isWrittenOff("written_off"), true);
  assert.equal(isWriteOffCandidate({ paymentStatus: "written_off", status: "delivered" }), false);
});

test("le motif de clôture est obligatoire et exploitable", () => {
  const tooShort = validateWriteOffReason("court");
  assert.equal(tooShort.ok, false);
  assert.match(tooShort.error, /Motif requis/);

  const empty = validateWriteOffReason("   ");
  assert.equal(empty.ok, false);

  const ok = validateWriteOffReason("Commande livrée avant la mise en place du paiement.");
  assert.equal(ok.ok, true);
  assert.equal(ok.reason, "Commande livrée avant la mise en place du paiement.");

  assert.ok(WRITE_OFF_MIN_REASON_LENGTH >= 10);
});

test("chaque état de paiement est nommé pour le client", () => {
  assert.equal(paymentStatusLabel("unpaid"), "Non réglée");
  assert.equal(paymentStatusLabel("cod_pending"), "Frais à encaisser à la livraison");
  assert.equal(paymentStatusLabel("written_off"), "Clôturée comme impayée");
  assert.equal(paymentStatusLabel("inconnu"), "État inconnu");
});
