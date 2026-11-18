/**
 * §38 – Tarification : 5 modèles, devis, et séparation des montants (§20, §21).
 */

import test from "node:test";
import assert from "node:assert/strict";

import type { DeliveryRate } from "../../app/lib/delivery/types";
import {
  applyFreeDeliveryThreshold,
  computeDeliveryFee,
  roundAmount,
  splitDeliveryAmounts,
} from "../../app/lib/delivery/pricing";

function rate(overrides: Partial<DeliveryRate> = {}): DeliveryRate {
  return {
    zoneId: null,
    mode: "ibxpress_driver",
    rateModel: "seller_flat",
    flatAmount: null,
    baseAmount: null,
    pricePerKm: null,
    pricePerKg: null,
    minAmount: null,
    maxAmount: null,
    maxWeightKg: null,
    maxParcelValue: null,
    currency: "XOF",
    isActive: true,
    ...overrides,
  };
}

test("modèle 2 – tarif fixe du vendeur", () => {
  const result = computeDeliveryFee({ rate: rate({ rateModel: "seller_flat", flatAmount: 2000 }) });
  assert.equal(result.fee, 2000);
  assert.equal(result.requiresQuote, false);
  assert.equal(result.currency, "XOF");
});

test("modèle 3 – tarif par zone", () => {
  const result = computeDeliveryFee({ rate: rate({ rateModel: "zone", flatAmount: 4000 }) });
  assert.equal(result.fee, 4000);
  assert.equal(result.model, "zone");
});

test("modèle 4 – base + prix/km + supplément poids", () => {
  const result = computeDeliveryFee({
    rate: rate({
      rateModel: "distance",
      baseAmount: 1000,
      pricePerKm: 250,
      pricePerKg: 100,
    }),
    distanceKm: 8,
    weightKg: 3,
  });
  // 1000 + (250 * 8) + (100 * 3) = 3300
  assert.equal(result.fee, 3300);
  assert.equal(result.breakdown.length, 3);
});

test("modèle 4 – sans distance connue, la livraison passe en devis", () => {
  const result = computeDeliveryFee({
    rate: rate({ rateModel: "distance", baseAmount: 1000, pricePerKm: 250 }),
    distanceKm: null,
  });
  assert.equal(result.fee, null);
  assert.equal(result.requiresQuote, true);
  assert.equal(result.reason, "missing_distance");
});

test("modèle 1 – sans devis partenaire, aucun tarif n'est inventé", () => {
  const result = computeDeliveryFee({ rate: rate({ rateModel: "provider" }) });
  assert.equal(result.fee, null);
  assert.equal(result.requiresQuote, true);
  assert.equal(result.reason, "provider_quote_unavailable");
});

test("modèle 1 – le tarif partenaire est utilisé quand il existe", () => {
  const result = computeDeliveryFee({
    rate: rate({ rateModel: "provider" }),
    providerQuote: { amount: 3500, currency: "XOF", quoteRef: "Q-1" },
  });
  assert.equal(result.fee, 3500);
  assert.equal(result.requiresQuote, false);
});

test("modèle 5 – livraison sur devis : non expédiable tant que le tarif n'est pas validé", () => {
  const result = computeDeliveryFee({ rate: rate({ rateModel: "quote" }) });
  assert.equal(result.fee, null);
  assert.equal(result.requiresQuote, true);
  assert.equal(result.reason, "model_requires_quote");
});

test("une ligne tarifaire désactivée ne produit jamais de prix", () => {
  const result = computeDeliveryFee({
    rate: rate({ rateModel: "seller_flat", flatAmount: 2000, isActive: false }),
  });
  assert.equal(result.fee, null);
  assert.equal(result.reason, "rate_inactive");
});

test("les limites de poids et de valeur du vendeur bloquent le calcul", () => {
  const heavy = computeDeliveryFee({
    rate: rate({ rateModel: "seller_flat", flatAmount: 2000, maxWeightKg: 10 }),
    weightKg: 25,
  });
  assert.equal(heavy.reason, "weight_exceeds_limit");

  const expensive = computeDeliveryFee({
    rate: rate({ rateModel: "seller_flat", flatAmount: 2000, maxParcelValue: 50_000 }),
    parcelValue: 120_000,
  });
  assert.equal(expensive.reason, "value_exceeds_limit");
});

test("les bornes min/max sont appliquées", () => {
  const tooLow = computeDeliveryFee({
    rate: rate({ rateModel: "distance", baseAmount: 500, pricePerKm: 10, minAmount: 1500 }),
    distanceKm: 1,
  });
  assert.equal(tooLow.fee, 1500);

  const tooHigh = computeDeliveryFee({
    rate: rate({ rateModel: "distance", baseAmount: 9000, pricePerKm: 100, maxAmount: 5000 }),
    distanceKm: 5,
  });
  assert.equal(tooHigh.fee, 5000);
});

test("§20 – séparation productAmount / deliveryFee / platformFee / driverAmount", () => {
  const split = splitDeliveryAmounts({
    productAmount: 50_000,
    deliveryFee: 3000,
    platformFeePercent: 10,
  });
  assert.equal(split.productAmount, 50_000);
  assert.equal(split.deliveryFee, 3000);
  assert.equal(split.platformFee, 300);
  assert.equal(split.sellerAmount, 50_000);
  assert.equal(split.driverAmount, 2700);
  // Le total payé par l'acheteur est bien reconstitué.
  assert.equal(split.productAmount + split.deliveryFee, 53_000);
});

test("§21 – la part du livreur reste nulle si aucun frais n'est perçu", () => {
  const split = splitDeliveryAmounts({ productAmount: 10_000, deliveryFee: 0 });
  assert.equal(split.platformFee, 0);
  assert.equal(split.driverAmount, 0);
});

test("équipe du vendeur ou livraison par lui-même : la part livraison lui revient", () => {
  const split = splitDeliveryAmounts({
    productAmount: 10_000,
    deliveryFee: 2000,
    platformFeePercent: 10,
    sellerExecutes: true,
  });

  assert.equal(split.platformFee, 200);
  assert.equal(split.driverAmount, 0);
  /* Produit + livraison − commission plateforme. */
  assert.equal(split.sellerAmount, 11_800);
});

test("réseau IBXpress : la part livraison va au livreur, pas au vendeur", () => {
  const split = splitDeliveryAmounts({
    productAmount: 10_000,
    deliveryFee: 2000,
    platformFeePercent: 10,
  });

  assert.equal(split.sellerAmount, 10_000);
  assert.equal(split.driverAmount, 1800);
});

test("livraison offerte au-delà d'un seuil", () => {
  assert.equal(applyFreeDeliveryThreshold(2000, 60_000, 50_000, "XOF").waived, true);
  assert.equal(applyFreeDeliveryThreshold(2000, 60_000, 50_000, "XOF").fee, 0);
  assert.equal(applyFreeDeliveryThreshold(2000, 20_000, 50_000, "XOF").fee, 2000);
  assert.equal(applyFreeDeliveryThreshold(2000, 20_000, null, "XOF").waived, false);
});

test("les montants XOF sont arrondis à l'entier", () => {
  assert.equal(roundAmount(1500.4, "XOF"), 1500);
  assert.equal(roundAmount(1500.6, "XOF"), 1501);
});
