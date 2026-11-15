/**
 * IBXpress – E8 : diagnostic d'une commande et droit de suppression.
 *
 * Ces tests protègent une règle simple : on ne supprime JAMAIS une commande qui
 * a produit un encaissement ou une opération logistique.
 */
import { test } from "node:test";
import assert from "node:assert/strict";

import { assessOrderHealth, needsReview } from "../../app/lib/admin/orderHealth";

const BASE = {
  id: "o1",
  status: "pending",
  paymentStatus: "unpaid",
  totalAmount: 15000,
  discountAmount: 0,
  itemsAmount: 15000,
  deliveries: [{ mode: "ibxpress_driver", amount: 2000, priceKind: "fixed", status: "selected" }],
  missions: [],
};

test("E8 · commande saine : aucune anomalie, suppression permise", () => {
  const health = assessOrderHealth({ ...BASE, totalAmount: 17000 });
  assert.deepEqual(health.reasons, []);
  assert.equal(needsReview(health), false);
  assert.equal(health.deletable, true);
  assert.deepEqual(health.blockers, []);
});

test("E8 · aucune réception enregistrée : anomalie bloquante", () => {
  const health = assessOrderHealth({ ...BASE, deliveries: [], deliveryMethod: null });
  assert.equal(health.reasons[0].code, "no_reception");
  assert.equal(health.reasons[0].severity, "blocking");
  assert.equal(needsReview(health), true);
});

test("E8 · total incohérent : signalé avec l'écart exact", () => {
  const health = assessOrderHealth({ ...BASE, totalAmount: 19000 });
  const mismatch = health.reasons.find((reason) => reason.code === "amount_mismatch");
  assert.ok(mismatch);
  assert.equal(health.difference, 2000);
  assert.match(mismatch.label, /2\s?000/);
});

test("E8 · devis jamais chiffré : signalé, montant non inventé", () => {
  const health = assessOrderHealth({
    ...BASE,
    totalAmount: 15000,
    deliveries: [{ mode: "ibxpress_driver", amount: null, priceKind: "quote", status: "quote_proposed" }],
  });
  assert.ok(health.reasons.some((reason) => reason.code === "quote_never_priced"));
  assert.equal(health.computedTotal, 15000);
});

test("E8 · livraison choisie sans expédition créée (après 48 h) : signalé", () => {
  const health = assessOrderHealth({
    ...BASE,
    totalAmount: 17000,
    createdAt: new Date(Date.now() - 3 * 86_400_000).toISOString(),
  });
  assert.ok(health.reasons.some((reason) => reason.code === "mission_missing"));
});

test("E8 · expédition jamais confirmée : signalée et suppression verrouillée", () => {
  const health = assessOrderHealth({
    ...BASE,
    totalAmount: 17000,
    missions: [{ id: "m1", status: "created" }],
  });
  assert.ok(health.reasons.some((reason) => reason.code === "mission_stuck"));
  assert.equal(health.deletable, false);
  assert.ok(health.blockers.some((blocker) => /expédition est rattachée/i.test(blocker)));
});

test("E8 · impayée depuis plus de 7 jours : simple information", () => {
  const health = assessOrderHealth({
    ...BASE,
    totalAmount: 17000,
    createdAt: new Date(Date.now() - 10 * 86_400_000).toISOString(),
  });
  const stale = health.reasons.find((reason) => reason.code === "stale_unpaid");
  assert.ok(stale);
  assert.equal(stale.severity, "info");
  /* Une information ne suffit pas à verrouiller la suppression. */
  assert.equal(health.deletable, true);
});

test("E8 · paiement encaissé : suppression TOUJOURS refusée", () => {
  for (const paymentStatus of ["paid", "cod_collected"]) {
    const health = assessOrderHealth({ ...BASE, totalAmount: 17000, paymentStatus });
    assert.equal(health.deletable, false, paymentStatus);
    assert.ok(health.blockers.length > 0);
  }
});

test("E8 · frais à encaisser ou portefeuille débité : suppression refusée", () => {
  const cod = assessOrderHealth({ ...BASE, totalAmount: 17000, paymentStatus: "cod_pending" });
  assert.equal(cod.deletable, false);

  const wallet = assessOrderHealth({
    ...BASE,
    totalAmount: 17000,
    walletTransactionId: "w1",
  });
  assert.equal(wallet.deletable, false);
  assert.ok(wallet.blockers.some((blocker) => /portefeuille/i.test(blocker)));
});

test("E8 · commande expédiée ou livrée : suppression refusée", () => {
  for (const status of ["shipped", "delivered", "picked_up", "ready_for_pickup"]) {
    const health = assessOrderHealth({ ...BASE, totalAmount: 17000, status });
    assert.equal(health.deletable, false, status);
  }
});

test("E8 · mission en cours : suppression refusée même sans paiement", () => {
  const health = assessOrderHealth({
    ...BASE,
    totalAmount: 17000,
    missions: [{ id: "m1", status: "in_transit" }],
  });
  assert.equal(health.deletable, false);
  assert.ok(health.blockers.some((blocker) => /mission en cours/i.test(blocker)));
});

test("E8 · retrait chez le vendeur : aucune mission attendue", () => {
  const health = assessOrderHealth({
    ...BASE,
    totalAmount: 15000,
    deliveries: [{ mode: "seller_pickup", amount: 0, priceKind: "fixed", status: "selected" }],
  });
  assert.equal(health.reasons.some((reason) => reason.code === "mission_missing"), false);
  assert.equal(health.deletable, true);
});

test("E8 · commande remboursée : suppression refusée", () => {
  const health = assessOrderHealth({ ...BASE, totalAmount: 17000, paymentStatus: "refunded" });
  assert.equal(health.deletable, false);
  assert.ok(health.blockers.some((blocker) => /remboursée/i.test(blocker)));
});
