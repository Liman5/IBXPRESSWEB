/**
 * IBXpress – Régie publicitaire : tarification (règles d'argent).
 *
 * Ces tests reproduisent la règle de la base (`banner_price_for`) : si l'un tombe,
 * un vendeur peut payer un prix qui ne correspond pas à ce qui lui a été annoncé.
 */

import assert from "node:assert/strict";
import { test } from "node:test";

import {
  bannerPriceFor,
  buildPricingGrid,
  explicitPricesFromSettings,
  roundMoney,
  selectPaymentWallet,
  walletImpactPreview,
} from "../../app/lib/banners/pricing";

test("prix = tarif de l'emplacement × nombre de jours", () => {
  assert.equal(bannerPriceFor({ days: 1, placementPrice24h: 500, basePrice24h: 400 }), 500);
  assert.equal(bannerPriceFor({ days: 3, placementPrice24h: 500, basePrice24h: 400 }), 1500);
});

test("sans tarif d'emplacement, le prix général est utilisé", () => {
  assert.equal(bannerPriceFor({ days: 3, placementPrice24h: null, basePrice24h: 400 }), 1200);
});

test("un tarif explicite de l'administration gagne toujours", () => {
  const explicitPrices = { 3: 1200, 7: 3000 };

  assert.equal(bannerPriceFor({ days: 3, placementPrice24h: 500, explicitPrices }), 1200);
  assert.equal(bannerPriceFor({ days: 7, placementPrice24h: 500, explicitPrices }), 3000);
  // Une durée sans tarif explicite retombe sur le calcul normal.
  assert.equal(bannerPriceFor({ days: 2, placementPrice24h: 500, explicitPrices }), 1000);
});

test("la remise s'applique à partir de 7 jours (calcul), jamais avant", () => {
  const params = { placementPrice24h: 500, discount7dPercent: 14.2857 };

  assert.equal(bannerPriceFor({ days: 5, ...params }), 2500, "5 jours : aucune remise");
  // 7 × 500 = 3500 ; remise 14,2857 % → 3000.
  assert.equal(bannerPriceFor({ days: 7, ...params }), 3000);
});

test("une durée invalide ne produit jamais un prix inventé", () => {
  assert.equal(bannerPriceFor({ days: 0, placementPrice24h: 500 }), 0);
  assert.equal(bannerPriceFor({ days: -3, placementPrice24h: 500 }), 0);
  assert.equal(bannerPriceFor({ days: NaN, placementPrice24h: 500 }), 0);
  assert.equal(bannerPriceFor({}), 0);
});

test("la grille de prix est triée et porte le prix par jour", () => {
  const grid = buildPricingGrid({
    days: [7, 1, 3],
    placementPrice24h: 500,
    explicitPrices: { 7: 3000 },
  });

  assert.deepEqual(grid.map((line) => line.days), [1, 3, 7]);
  assert.deepEqual(grid.map((line) => line.price), [500, 1500, 3000]);
  assert.equal(grid[0].perDay, 500);
  // 3000 / 7
  assert.equal(grid[2].perDay, roundMoney(3000 / 7));
});

test("l'aperçu du solde montre exactement ce qu'il restera après paiement", () => {
  const ok = walletImpactPreview(2000, 1500);
  assert.equal(ok.available, 2000);
  assert.equal(ok.total, 1500);
  assert.equal(ok.after, 500);
  assert.equal(ok.sufficient, true);
  assert.equal(ok.shortfall, 0);

  const missing = walletImpactPreview(1000, 1500);
  assert.equal(missing.sufficient, false);
  assert.equal(missing.after, -500);
  assert.equal(missing.shortfall, 500, "il manque 500 FCFA");
});

test("les tarifs explicites sont lus depuis les réglages, quelle que soit la casse", () => {
  assert.deepEqual(
    explicitPricesFromSettings({ price_1d: 500, price_7d: 3000, price_3d: null }),
    { 1: 500, 2: null, 3: null, 4: null, 5: null, 7: 3000 },
  );
  assert.deepEqual(
    explicitPricesFromSettings({ price1d: 450 }),
    { 1: 450, 2: null, 3: null, 4: null, 5: null, 7: null },
  );
});

/* ───────────── Quel portefeuille paie la campagne (migration 83) ─────────── */

test("le portefeuille CLIENT paie en priorité : c'est le solde que la personne voit", () => {
  const choice = selectPaymentWallet({ customerAvailable: 2000, sellerAvailable: 0, price: 1500 });

  assert.equal(choice.walletType, "customer");
  assert.equal(choice.available, 2000, "le montant annoncé est celui du portefeuille débité");
  assert.equal(choice.sufficient, true);
  assert.equal(choice.shortfall, 0);
  assert.equal(choice.totalAvailable, 2000);
});

test("les gains VENDEUR prennent le relais quand le solde client ne suffit pas", () => {
  const choice = selectPaymentWallet({ customerAvailable: 100, sellerAvailable: 5000, price: 1500 });

  assert.equal(choice.walletType, "seller");
  assert.equal(choice.available, 5000);
  assert.equal(choice.sufficient, true);
});

test("aucun portefeuille ne suffit : on annonce le plus garni et le manque réel", () => {
  const choice = selectPaymentWallet({ customerAvailable: 1200, sellerAvailable: 300, price: 1500 });

  assert.equal(choice.walletType, "customer");
  assert.equal(choice.available, 1200);
  assert.equal(choice.sufficient, false);
  assert.equal(choice.shortfall, 300, "il manque 300 FCFA");
  assert.equal(choice.totalAvailable, 1500, "la somme est informative, jamais utilisée pour payer");
});

test("sans aucun portefeuille, on ne prétend pas que la campagne est payable", () => {
  const choice = selectPaymentWallet({ customerAvailable: 0, sellerAvailable: 0, price: 500 });

  assert.equal(choice.sufficient, false);
  assert.equal(choice.available, 0);
  assert.equal(choice.shortfall, 500);
});

test("une campagne offerte (0 F) est toujours payable", () => {
  const choice = selectPaymentWallet({ customerAvailable: 0, sellerAvailable: 0, price: 0 });
  assert.equal(choice.sufficient, true);
  assert.equal(choice.shortfall, 0);
});
