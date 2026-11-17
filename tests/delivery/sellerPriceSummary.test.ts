/**
 * Espace vendeur – écran de livraison : le prix ne se ressaisit pas.
 *
 * Vérifie la seule logique de décision de l'écran : prix du mode (grille du
 * vendeur), total, « à définir dans le chat » et verrouillage après paiement.
 */

import test from "node:test";
import assert from "node:assert/strict";

import {
  buildSellerPriceSummary,
  findModePrice,
  formatMoney,
} from "../../app/lib/delivery/sellerPriceSummary";
import type { SellerModePrice } from "../../app/lib/delivery/types";

function price(overrides: Partial<SellerModePrice> = {}): SellerModePrice {
  return {
    mode: "ibxpress_driver",
    label: "Réseau de livreurs IBXpress",
    amount: 3000,
    currency: "XOF",
    priceKind: "fixed",
    available: true,
    details: "",
    ...overrides,
  };
}

test("prix fixe du mode : livraison affichée et total calculé", () => {
  const summary = buildSellerPriceSummary({
    productAmount: 9000,
    currency: "XOF",
    mode: "ibxpress_driver",
    prices: [price()],
    paid: null,
    locked: false,
  });

  assert.equal(summary.deliveryDefined, true);
  assert.equal(summary.deliveryAmount, 3000);
  assert.equal(summary.total, 12000);
  /* `toLocaleString("fr-FR")` insère une espace fine insécable : on la tolère. */
  assert.match(summary.deliveryLabel, /^3\s000 XOF$/);
  assert.equal(summary.note, null);
});

test("aucun tarif (quote) : on renvoie vers la facture du chat, sans total", () => {
  const summary = buildSellerPriceSummary({
    productAmount: 9000,
    currency: "XOF",
    mode: "ibxpress_driver",
    prices: [price({ priceKind: "quote", amount: null })],
    paid: null,
    locked: false,
  });

  assert.equal(summary.deliveryDefined, false);
  assert.equal(summary.deliveryAmount, null);
  assert.equal(summary.total, null);
  assert.equal(summary.deliveryLabel, "À définir dans le chat");
  assert.match(summary.note ?? "", /facture du chat/);
});

test("estimation (distance) : jamais présentée comme un prix certain", () => {
  const summary = buildSellerPriceSummary({
    productAmount: 5000,
    currency: "XOF",
    mode: "seller_driver",
    prices: [price({ mode: "seller_driver", priceKind: "estimated", amount: 2500 })],
    paid: null,
    locked: false,
  });

  assert.equal(summary.deliveryDefined, false);
  assert.equal(summary.total, null);
  assert.match(summary.note ?? "", /Estimation/);
});

test("changer de mode met à jour le prix et le total", () => {
  const prices = [
    price({ mode: "ibxpress_driver", amount: 3000 }),
    price({ mode: "seller_driver", label: "Livraison par l'équipe du vendeur", amount: 1500 }),
  ];

  const reseau = buildSellerPriceSummary({
    productAmount: 2000,
    currency: "XOF",
    mode: "ibxpress_driver",
    prices,
    paid: null,
    locked: false,
  });
  const equipe = buildSellerPriceSummary({
    productAmount: 2000,
    currency: "XOF",
    mode: "seller_driver",
    prices,
    paid: null,
    locked: false,
  });

  assert.equal(reseau.total, 5000);
  assert.equal(equipe.total, 3500);
  assert.equal(equipe.deliveryAmount, 1500);
  assert.equal(equipe.modeLabel, "Livraison par l'équipe du vendeur");
});

test("commande payée : le montant payé est verrouillé, même si le mode change", () => {
  const prices = [
    price({ mode: "ibxpress_driver", amount: 3000 }),
    price({ mode: "seller_driver", amount: 1500 }),
  ];

  const summary = buildSellerPriceSummary({
    productAmount: 9000,
    currency: "XOF",
    mode: "seller_driver",
    prices,
    paid: { mode: "ibxpress_driver", amount: 3000, currency: "XOF", status: "selected" },
    locked: true,
  });

  assert.equal(summary.locked, true);
  assert.equal(summary.deliveryAmount, 3000);
  assert.equal(summary.total, 12000);
  assert.match(summary.note ?? "", /verrouillé/i);
});

test("commandée payée sans montant de livraison : rien n'est inventé", () => {
  const summary = buildSellerPriceSummary({
    productAmount: 9000,
    currency: "XOF",
    mode: null,
    prices: [],
    paid: null,
    locked: true,
  });

  assert.equal(summary.deliveryDefined, false);
  assert.equal(summary.deliveryAmount, null);
  assert.equal(summary.total, null);
});

test("mode sans prix dans la grille : à définir dans le chat", () => {
  const summary = buildSellerPriceSummary({
    productAmount: 4000,
    currency: "XOF",
    mode: "pickup_point",
    prices: [price()],
    paid: null,
    locked: false,
  });

  assert.equal(summary.deliveryDefined, false);
  assert.equal(summary.total, null);
});

test("le montant payé différent du tarif du mode est signalé", () => {
  const summary = buildSellerPriceSummary({
    productAmount: 1000,
    currency: "XOF",
    mode: "ibxpress_driver",
    prices: [price({ amount: 3000 })],
    paid: { mode: "ibxpress_driver", amount: 2000, currency: "XOF", status: "selected" },
    locked: false,
  });

  assert.equal(summary.deliveryAmount, 3000);
  assert.equal(summary.total, 4000);
  assert.match(summary.note ?? "", /Le client a payé 2\s000 XOF/);
});

test("arrondi monétaire et devise par défaut", () => {
  const summary = buildSellerPriceSummary({
    productAmount: 1999.999,
    currency: "XOF",
    mode: "ibxpress_driver",
    prices: [price({ amount: 2000.014 })],
    paid: null,
    locked: false,
  });

  assert.equal(summary.productAmount, 2000);
  assert.equal(summary.deliveryAmount, 2000.01);
  assert.equal(formatMoney(0, ""), "0 XOF");
});

test("findModePrice ignore un mode absent", () => {
  assert.equal(findModePrice([price()], null), null);
  assert.equal(findModePrice([price()], "pickup_point"), null);
  assert.equal(findModePrice([price()], "ibxpress_driver")?.amount, 3000);
});
