/**
 * IBXpress – IBX AI Core : estimation des couts.
 *
 * La regle qui protege la plateforme : un cout INCONNU reste `null`. Jamais `0`,
 * jamais un prix devine — sinon l'administration croirait que l'IA est gratuite.
 */

import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  estimateCallCeiling,
  estimateCost,
  findPrice,
  hasUsablePrice,
  roughTokenEstimate,
  roundUsd,
} from "../../app/lib/ai/pricing";
import type { AiModelPrice } from "../../app/lib/ai/types";

const PRICES: AiModelPrice[] = [
  {
    provider: "deepseek",
    model: "deepseek-chat",
    inputPer1kUsd: 0.001,
    outputPer1kUsd: 0.002,
    perImageUsd: null,
    isActive: true,
  },
  {
    provider: "gemini",
    model: "image-model",
    inputPer1kUsd: null,
    outputPer1kUsd: null,
    perImageUsd: 0.04,
    isActive: true,
  },
  {
    provider: "openai",
    model: "modele-incomplet",
    inputPer1kUsd: 0.001,
    outputPer1kUsd: null,
    perImageUsd: null,
    isActive: true,
  },
  {
    provider: "openai",
    model: "modele-desactive",
    inputPer1kUsd: 0.001,
    outputPer1kUsd: 0.001,
    perImageUsd: null,
    isActive: false,
  },
];

describe("prix", () => {
  it("trouve le prix d'un modele, et rien pour un modele inconnu", () => {
    assert.equal(findPrice(PRICES, "deepseek", "deepseek-chat")?.inputPer1kUsd, 0.001);
    assert.equal(findPrice(PRICES, "deepseek", "jamais-vu"), null);
  });

  it("un prix desactive n'est pas « utilisable »", () => {
    assert.equal(hasUsablePrice(findPrice(PRICES, "openai", "modele-desactive")), false);
    assert.equal(hasUsablePrice(findPrice(PRICES, "deepseek", "deepseek-chat")), true);
    assert.equal(hasUsablePrice(null), false);
  });

  it("l'arrondi se fait au millionieme de dollar", () => {
    assert.equal(roundUsd(0.00123456789), 0.001235);
    assert.equal(roundUsd(0.0000001), 0);
  });
});

describe("estimation d'un appel", () => {
  it("calcule le cout a partir des jetons reellement rapportes", () => {
    const cost = estimateCost(PRICES, {
      provider: "deepseek",
      model: "deepseek-chat",
      tokensIn: 2_000,
      tokensOut: 500,
      images: null,
    });

    // 2 000 jetons * 0,001 $ / 1k + 500 jetons * 0,002 $ / 1k = 0,002 + 0,001
    assert.equal(cost.costUsd, 0.003);
    assert.equal(cost.reason, "");
  });

  it("facture les images a l'unite, pas au jeton", () => {
    const cost = estimateCost(PRICES, {
      provider: "gemini",
      model: "image-model",
      tokensIn: null,
      tokensOut: null,
      images: 3,
    });

    assert.equal(cost.costUsd, 0.12);
  });

  it("sans prix enregistre, le cout reste INCONNU (jamais 0)", () => {
    const cost = estimateCost(PRICES, {
      provider: "deepseek",
      model: "modele-sans-prix",
      tokensIn: 1_000,
      tokensOut: 1_000,
      images: null,
    });

    assert.equal(cost.costUsd, null);
    assert.match(cost.reason, /Aucun prix enregistré/i);
  });

  it("un prix desactive ne permet pas d'estimer", () => {
    const cost = estimateCost(PRICES, {
      provider: "openai",
      model: "modele-desactive",
      tokensIn: 1_000,
      tokensOut: 1_000,
      images: null,
    });

    assert.equal(cost.costUsd, null);
    assert.match(cost.reason, /désactivé/i);
  });

  it("une consommation non communiquee donne un cout inconnu", () => {
    const cost = estimateCost(PRICES, {
      provider: "deepseek",
      model: "deepseek-chat",
      tokensIn: null,
      tokensOut: null,
      images: null,
    });

    assert.equal(cost.costUsd, null);
    assert.match(cost.reason, /Consommation non communiquée/i);
  });

  it("un prix INCOMPLET face a une quantite facturee donne un cout inconnu", () => {
    const cost = estimateCost(PRICES, {
      provider: "openai",
      model: "modele-incomplet",
      tokensIn: 1_000,
      tokensOut: 2_000,
      images: null,
    });

    assert.equal(cost.costUsd, null);
    assert.match(cost.reason, /Prix incomplet/i);
  });

  it("zero consommation facturee vaut reellement 0", () => {
    const cost = estimateCost(PRICES, {
      provider: "deepseek",
      model: "deepseek-chat",
      tokensIn: 0,
      tokensOut: 0,
      images: 0,
    });

    assert.equal(cost.costUsd, 0);
  });
});

describe("estimation AVANT appel (controle de budget)", () => {
  it("approxime les jetons et borne le cout de l'appel a venir", () => {
    assert.equal(roughTokenEstimate(""), 0);
    assert.equal(roughTokenEstimate("abcd"), 1);
    assert.equal(roughTokenEstimate("a".repeat(400)), 100);

    const ceiling = estimateCallCeiling(PRICES, {
      provider: "deepseek",
      model: "deepseek-chat",
      promptText: "a".repeat(400),
      maxOutputTokens: 100,
    });

    // 100 jetons * 0,001 $ / 1k + 100 jetons * 0,002 $ / 1k = 0,0001 + 0,0002
    assert.equal(ceiling.costUsd, 0.0003);
  });

  it("sans prix connu, le plafond ne peut pas etre verifie : aucun cout invente", () => {
    const ceiling = estimateCallCeiling(PRICES, {
      provider: "deepseek",
      model: "modele-sans-prix",
      promptText: "texte",
      maxOutputTokens: 500,
    });

    assert.equal(ceiling.costUsd, null);
  });
});
