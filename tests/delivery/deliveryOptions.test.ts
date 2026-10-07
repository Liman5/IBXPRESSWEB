/**
 * IBXpress – Options de livraison : prix du vendeur, formulation honnête.
 *
 * Ce que ces tests protègent :
 *  - le montant vient TOUJOURS des lignes tarifaires du vendeur ;
 *  - une distance donne une ESTIMATION, jamais un prix présenté comme définitif ;
 *  - sans tarif exploitable, l'option est « sur devis » et non un montant inventé ;
 *  - le retrait chez le vendeur est gratuit par nature ;
 *  - le seuil de livraison offerte s'applique sur le montant des articles.
 */

import test from "node:test";
import assert from "node:assert/strict";

import {
  buildDeliveryOption,
  describeDeliveryPrice,
  summarizeDeliveryOptions,
  type DeliveryOptionContext,
} from "../../app/lib/delivery/deliveryOptions";
import { DELIVERY_MODES, DELIVERY_RATE_MODELS } from "../../app/lib/delivery/constants";
import type { DeliveryRate } from "../../app/lib/delivery/types";

function rate(patch: Partial<DeliveryRate>): DeliveryRate {
  return {
    id: "rate-1",
    sellerId: "seller-1",
    zoneId: null,
    mode: DELIVERY_MODES.IBXPRESS_DRIVER,
    rateModel: DELIVERY_RATE_MODELS.SELLER_FLAT,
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
    ...patch,
  };
}

/**
 * Les montants sont formatés en français : l'espace insécable fine (U+202F)
 * n'est pas un espace ordinaire. On normalise avant de comparer, sinon le test
 * échouerait sur une différence invisible à l'œil.
 */
function normalizeSpaces(text: string): string {
  return text.replace(/[  ]/g, " ");
}

function context(patch: Partial<DeliveryOptionContext> = {}): DeliveryOptionContext {
  return {
    sellerId: "seller-1",
    mode: DELIVERY_MODES.IBXPRESS_DRIVER,
    rate: null,
    distanceKm: null,
    productAmount: 0,
    ...patch,
  };
}

test("un forfait vendeur est un PRIX FIXE, pas une estimation", () => {
  const option = buildDeliveryOption(
    context({ rate: rate({ rateModel: DELIVERY_RATE_MODELS.SELLER_FLAT, flatAmount: 1500 }) }),
  );

  assert.equal(option.priceKind, "fixed");
  assert.equal(option.amount, 1500);
  assert.equal(normalizeSpaces(describeDeliveryPrice(option)), "Prix fixe : 1 500 XOF");
});

test("un tarif au km avec distance donne une ESTIMATION", () => {
  const option = buildDeliveryOption(
    context({
      rate: rate({
        rateModel: DELIVERY_RATE_MODELS.DISTANCE,
        baseAmount: 500,
        pricePerKm: 50,
      }),
      distanceKm: 12.4,
      distanceLabel: "≈ 12,4 km · 25 min",
    }),
  );

  // 500 + 50 × 12,4 = 1 120
  assert.equal(option.amount, 1120);
  assert.equal(option.priceKind, "estimated");
  assert.equal(normalizeSpaces(describeDeliveryPrice(option)), "Livraison estimée : 1 120 XOF");
  assert.match(option.details, /12,4 km/);
});

test("sans distance calculable, un tarif au km devient « sur devis »", () => {
  const option = buildDeliveryOption(
    context({
      rate: rate({
        rateModel: DELIVERY_RATE_MODELS.DISTANCE,
        baseAmount: 500,
        pricePerKm: 50,
      }),
      distanceKm: null,
    }),
  );

  assert.equal(option.amount, null);
  assert.equal(option.priceKind, "quote");
  assert.equal(describeDeliveryPrice(option), "Sur devis");
  assert.match(option.details, /distance n'a pas pu être calculée/i);
});

test("un supplément au kilo non chiffrable est annoncé, jamais oublié", () => {
  const option = buildDeliveryOption(
    context({
      rate: rate({
        rateModel: DELIVERY_RATE_MODELS.DISTANCE,
        baseAmount: 500,
        pricePerKm: 50,
        pricePerKg: 300,
      }),
      distanceKm: 10,
      weightKg: null,
    }),
  );

  assert.equal(option.amount, 1000); // 500 + 50 × 10
  assert.match(option.details, /après pesée/i);
});

test("aucun tarif pour cette destination : sur devis, jamais un montant inventé", () => {
  const option = buildDeliveryOption(context({ rate: null }));

  assert.equal(option.amount, null);
  assert.equal(option.priceKind, "quote");
  assert.equal(option.available, true);
  assert.match(option.details, /n'a pas fixé de tarif/i);
});

test("le retrait chez le vendeur est gratuit", () => {
  const option = buildDeliveryOption(
    context({ mode: DELIVERY_MODES.SELLER_PICKUP, rate: null }),
  );

  assert.equal(option.free, true);
  assert.equal(option.amount, 0);
  assert.equal(describeDeliveryPrice(option), "Livraison offerte");
  assert.match(option.details, /Retrait chez le vendeur/i);
});

test("la livraison offerte s'applique au-delà du seuil configuré", () => {
  const withThreshold = buildDeliveryOption(
    context({
      rate: rate({ rateModel: DELIVERY_RATE_MODELS.SELLER_FLAT, flatAmount: 1500 }),
      productAmount: 25_000,
      freeDeliveryAbove: 20_000,
    }),
  );

  assert.equal(withThreshold.free, true);
  assert.equal(withThreshold.amount, 0);
  assert.match(withThreshold.details, /offre la livraison/i);

  // En dessous du seuil : le prix normal s'applique.
  const below = buildDeliveryOption(
    context({
      rate: rate({ rateModel: DELIVERY_RATE_MODELS.SELLER_FLAT, flatAmount: 1500 }),
      productAmount: 5_000,
      freeDeliveryAbove: 20_000,
    }),
  );
  assert.equal(below.free, false);
  assert.equal(below.amount, 1500);

  // Sans seuil configuré, rien n'est offert : jamais de gratuité inventée.
  const noThreshold = buildDeliveryOption(
    context({
      rate: rate({ rateModel: DELIVERY_RATE_MODELS.SELLER_FLAT, flatAmount: 1500 }),
      productAmount: 500_000,
    }),
  );
  assert.equal(noThreshold.amount, 1500);
});

test("un mode non proposé par le vendeur est écarté", () => {
  const option = buildDeliveryOption(
    context({
      rate: rate({ rateModel: DELIVERY_RATE_MODELS.SELLER_FLAT, flatAmount: 1000 }),
      enabled: false,
    }),
  );

  assert.equal(option.available, false);
  assert.equal(option.amount, null);
  assert.match(option.details, /n'est pas proposé/i);
});

test("le total d'un panier additionne les prix connus et signale les devis", () => {
  const fixed = buildDeliveryOption(
    context({ rate: rate({ rateModel: DELIVERY_RATE_MODELS.SELLER_FLAT, flatAmount: 1000 }) }),
  );
  const quote = buildDeliveryOption(context({ sellerId: "seller-2", rate: null }));

  const withQuote = summarizeDeliveryOptions([fixed, quote]);
  assert.equal(withQuote.knownTotal, 1000);
  assert.equal(withQuote.hasQuote, true);

  const withoutQuote = summarizeDeliveryOptions([fixed]);
  assert.equal(withoutQuote.hasQuote, false);
  assert.equal(withoutQuote.knownTotal, 1000);
});

test("un poids connu chiffre le supplément au kilo, sans mention d'attente", () => {
  const option = buildDeliveryOption(
    context({
      rate: rate({
        rateModel: DELIVERY_RATE_MODELS.DISTANCE,
        baseAmount: 500,
        pricePerKm: 50,
        pricePerKg: 300,
      }),
      distanceKm: 10,
      weightKg: 3,
    }),
  );

  // 500 + 50 × 10 + 300 × 3 = 1 900
  assert.equal(option.amount, 1900);
  assert.equal(option.priceKind, "estimated");
  assert.ok(!/après pesée/i.test(option.details), "aucune attente de pesée quand le poids est connu");
  // Le détail du calcul explique le montant : base, distance, poids.
  assert.ok(option.breakdown.some((line) => /Poids \(3 kg\)/i.test(line.label)));
});
