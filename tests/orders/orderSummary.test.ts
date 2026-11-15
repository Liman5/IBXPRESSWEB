/**
 * IBXpress – E7 : récapitulatif d'une commande (montants, devise, réconciliation).
 *
 * Ces tests figent les règles qui protègent l'argent : un montant n'est jamais
 * inventé, une estimation n'est jamais facturée, un écart avec le total
 * enregistré est SIGNALÉ au lieu d'être lissé.
 */
import { test } from "node:test";
import assert from "node:assert/strict";

import { buildOrderSummary } from "../../app/lib/orders/orderSummary";

const ITEMS = [
  { lineTotal: 10000, sellerId: "s1" },
  { lineTotal: 5000, sellerId: "s1" },
];

test("E7 · récapitulatif d'une commande livrée et payée en ligne", () => {
  const summary = buildOrderSummary({
    currency: "XOF",
    totalAmount: 17000,
    discountAmount: 0,
    paymentStatus: "paid",
    codExpectedAmount: null,
    items: ITEMS,
    deliveries: [
      { mode: "ibxpress_driver", priceKind: "fixed", status: "selected", amount: 2000, currency: "XOF", sellerId: "s1" },
    ],
  });

  assert.equal(summary.productsAmount, 15000);
  assert.equal(summary.deliveryOnlineAmount, 2000);
  assert.equal(summary.totalComputed, 17000);
  assert.equal(summary.totalStored, 17000);
  assert.equal(summary.reconciles, true);
  assert.equal(summary.payment.paidOnline, 17000);
  assert.equal(summary.payment.dueOnDelivery, 0);
  assert.equal(summary.payment.isCashOnDelivery, false);
  assert.equal(summary.isPickup, false);
  assert.deepEqual(summary.sellerIds, ["s1"]);
});

test("E7 · la remise est déduite du montant des articles", () => {
  const summary = buildOrderSummary({
    currency: "XOF",
    totalAmount: 16500,
    discountAmount: 500,
    paymentStatus: "paid",
    codExpectedAmount: null,
    items: ITEMS,
    deliveries: [
      { mode: "seller_driver", priceKind: "fixed", status: "selected", amount: 2000, currency: "XOF" },
    ],
  });

  assert.equal(summary.productsAmount, 15000);
  assert.equal(summary.discountAmount, 500);
  assert.equal(summary.totalComputed, 16500);
  assert.equal(summary.reconciles, true);
});

test("E7 · un devis NON chiffré n'est jamais facturé", () => {
  const summary = buildOrderSummary({
    currency: "XOF",
    totalAmount: 15000,
    discountAmount: 0,
    paymentStatus: "unpaid",
    codExpectedAmount: null,
    items: ITEMS,
    deliveries: [
      { mode: "ibxpress_driver", priceKind: "quote", status: "quote_requested", amount: null, currency: "XOF" },
    ],
  });

  assert.equal(summary.deliveryOnlineAmount, 0);
  assert.equal(summary.deliveryPendingQuote, true);
  assert.equal(summary.totalComputed, 15000);
  assert.equal(summary.reception[0].amount, null);
});


test("E7 · un devis ACCEPTÉ entre dans le total (comme le fait le serveur)", () => {
  const summary = buildOrderSummary({
    currency: "XOF",
    totalAmount: 18000,
    discountAmount: 0,
    paymentStatus: "paid",
    codExpectedAmount: null,
    items: ITEMS,
    deliveries: [
      { mode: "ibxpress_driver", priceKind: "quote", status: "quote_confirmed", amount: 3000, currency: "XOF" },
    ],
  });

  assert.equal(summary.deliveryOnlineAmount, 3000);
  assert.equal(summary.totalComputed, 18000);
  assert.equal(summary.reconciles, true);
  assert.equal(summary.deliveryPendingQuote, false);
});

test("E7 · paiement à la livraison : produits réglés en ligne, frais à encaisser", () => {
  const summary = buildOrderSummary({
    currency: "XOF",
    totalAmount: 17000,
    discountAmount: 0,
    paymentStatus: "cod_pending",
    codExpectedAmount: 2000,
    items: ITEMS,
    deliveries: [
      { mode: "ibxpress_driver", priceKind: "fixed", status: "selected", amount: 2000, currency: "XOF" },
    ],
  });

  assert.equal(summary.payment.isCashOnDelivery, true);
  assert.equal(summary.payment.dueOnDelivery, 2000);
  assert.equal(summary.payment.paidOnline, 15000);
  assert.equal(summary.payment.label, "Frais à encaisser à la livraison");
});

test("E7 · frais encaissés à la remise : plus rien à payer", () => {
  const summary = buildOrderSummary({
    currency: "XOF",
    totalAmount: 17000,
    discountAmount: 0,
    paymentStatus: "cod_collected",
    codExpectedAmount: 2000,
    items: ITEMS,
    deliveries: [
      { mode: "ibxpress_driver", priceKind: "fixed", status: "selected", amount: 2000, currency: "XOF" },
    ],
  });

  assert.equal(summary.payment.dueOnDelivery, 0);
  assert.equal(summary.payment.collectedOnDelivery, 2000);
  assert.equal(summary.payment.paidOnline, 15000);
});

test("E7 · retrait chez le vendeur : aucun frais de livraison", () => {
  const summary = buildOrderSummary({
    currency: "XOF",
    totalAmount: 15000,
    discountAmount: 0,
    paymentStatus: "paid",
    codExpectedAmount: null,
    items: ITEMS,
    deliveries: [
      { mode: "seller_pickup", priceKind: "fixed", status: "selected", amount: 0, currency: "XOF" },
    ],
  });

  assert.equal(summary.isPickup, true);
  assert.equal(summary.deliveryOnlineAmount, 0);
  assert.equal(summary.totalComputed, 15000);
  assert.equal(summary.reception[0].label, "Retrait chez le vendeur");
});

test("E7 · un écart avec le total enregistré est signalé, jamais masqué", () => {
  const summary = buildOrderSummary({
    currency: "XOF",
    totalAmount: 19000,
    discountAmount: 0,
    paymentStatus: "paid",
    codExpectedAmount: null,
    items: ITEMS,
    deliveries: [
      { mode: "ibxpress_driver", priceKind: "fixed", status: "selected", amount: 2000, currency: "XOF" },
    ],
  });

  assert.equal(summary.totalComputed, 17000);
  assert.equal(summary.totalStored, 19000);
  assert.equal(summary.difference, 2000);
  assert.equal(summary.reconciles, false);
});

test("E7 · commande impayée : rien n'est présenté comme payé", () => {
  const summary = buildOrderSummary({
    currency: "XOF",
    totalAmount: 17000,
    discountAmount: 0,
    paymentStatus: "unpaid",
    codExpectedAmount: null,
    items: ITEMS,
    deliveries: [],
  });

  assert.equal(summary.payment.paidOnline, 0);
  assert.equal(summary.payment.dueOnDelivery, 0);
  assert.equal(summary.payment.label, "Non réglée");
});

test("E7 · la devise de la commande est conservée telle quelle", () => {
  const summary = buildOrderSummary({
    currency: "EUR",
    totalAmount: 25.5,
    discountAmount: 0,
    paymentStatus: "paid",
    codExpectedAmount: null,
    items: [{ lineTotal: 25.5 }],
    deliveries: [],
  });

  assert.equal(summary.currency, "EUR");
  assert.equal(summary.totalComputed, 25.5);
  assert.equal(summary.reconciles, true);
});
