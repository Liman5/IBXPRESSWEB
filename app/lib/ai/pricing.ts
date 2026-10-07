/**
 * IBXpress – IBX AI Core : prix et estimation des couts (PUR, testable).
 *
 * REGLE ABSOLUE : un cout inconnu reste `null`. Jamais 0, jamais un prix devine.
 * Un cout affiche a 0 ferait croire a l'administration que la fonctionnalite est
 * gratuite alors que le fournisseur facture : c'est exactement le genre d'erreur
 * qui se decouvre trop tard, sur la facture.
 *
 * Les prix viennent de la table `ai_provider_prices` (saisis par l'administration,
 * corrigeables sans redeployer). Ce module ne LIT rien : il recoit le tableau de
 * prix et calcule. Il est donc testable sans base ni reseau.
 */

import type { AiCallCost, AiModelPrice, AiUsageAmounts } from "./types";

/** Arrondi au millionieme de dollar (le cout se compte en fractions de centime). */
export function roundUsd(value: number): number {
  return Math.round(value * 1_000_000) / 1_000_000;
}

/** Prix enregistre pour un couple fournisseur / modele, ou `null` si absent. */
export function findPrice(
  prices: readonly AiModelPrice[],
  provider: string,
  model: string,
): AiModelPrice | null {
  return (
    prices.find((price) => price.provider === provider && price.model === model) ?? null
  );
}

/** Un prix utilisable : la ligne est active ET porte au moins un tarif. */
export function hasUsablePrice(price: AiModelPrice | null): boolean {
  if (!price || !price.isActive) return false;
  return (
    price.inputPer1kUsd !== null ||
    price.outputPer1kUsd !== null ||
    price.perImageUsd !== null
  );
}

export interface AiCostCallInput {
  provider: string;
  model: string;
  tokensIn: number | null;
  tokensOut: number | null;
  images: number | null;
}

/**
 * Cout ESTIME d'un appel a partir de ce que le fournisseur a reellement rapporte.
 *
 * `null` est renvoye — avec un motif lisible — des qu'une information manque :
 *   * modele sans prix enregistre, ou prix desactive par l'administration ;
 *   * consommation non communiquee par le fournisseur ;
 *   * quantite facturee (jetons, images) dont le tarif correspondant est vide.
 *
 * Un appel sans quantite facturee (0 jeton, 0 image) coute reellement 0 : c'est
 * le seul cas ou un `0` est renvoye.
 */
export function estimateCost(
  prices: readonly AiModelPrice[],
  call: AiCostCallInput,
): AiCallCost {
  const price = findPrice(prices, call.provider, call.model);

  if (!price) {
    return {
      costUsd: null,
      reason: `Aucun prix enregistré pour ${call.provider}/${call.model} : coût non estimable.`,
    };
  }
  if (!price.isActive) {
    return {
      costUsd: null,
      reason: `Prix désactivé pour ${call.provider}/${call.model} : coût non estimable.`,
    };
  }

  const hasUsage =
    call.tokensIn !== null || call.tokensOut !== null || call.images !== null;
  if (!hasUsage) {
    return {
      costUsd: null,
      reason: "Consommation non communiquée par le fournisseur : coût non estimable.",
    };
  }

  let cost = 0;
  let complete = true;

  if (call.tokensIn !== null && call.tokensIn > 0) {
    if (price.inputPer1kUsd === null) complete = false;
    else cost += (call.tokensIn / 1_000) * price.inputPer1kUsd;
  }

  if (call.tokensOut !== null && call.tokensOut > 0) {
    if (price.outputPer1kUsd === null) complete = false;
    else cost += (call.tokensOut / 1_000) * price.outputPer1kUsd;
  }

  if (call.images !== null && call.images > 0) {
    if (price.perImageUsd === null) complete = false;
    else cost += call.images * price.perImageUsd;
  }

  if (!complete) {
    return {
      costUsd: null,
      reason: `Prix incomplet pour ${call.provider}/${call.model} : coût non estimable.`,
    };
  }

  return { costUsd: roundUsd(cost), reason: "" };
}

/**
 * Approximation du nombre de jetons d'un texte (~4 caracteres par jeton).
 *
 * Elle sert UNIQUEMENT au controle de budget AVANT l'appel (pour refuser avant de
 * consommer). Elle n'est JAMAIS journalisee comme consommation reelle : le
 * journal ne contient que ce que le fournisseur a reellement rapporte.
 */
export function roughTokenEstimate(text: string): number {
  if (typeof text !== "string" || text.length === 0) return 0;
  return Math.max(1, Math.ceil(text.length / 4));
}

/**
 * Cout MAXIMAL envisageable d'un appel, calcule AVANT de le lancer.
 *
 * Sert au costGuard : si le plafond est deja entame et que ce maximum ne tient
 * plus dedans, l'appel est refuse AVANT consommation. Sans prix connu, le plafond
 * ne peut pas etre verifie : on renvoie alors `null` et l'appelant decide (le
 * plafond portant sur des couts ESTIMES, un cout inconnu ne le declenche pas).
 */
export function estimateCallCeiling(
  prices: readonly AiModelPrice[],
  call: {
    provider: string;
    model: string;
    promptText: string;
    maxOutputTokens: number;
    images?: number;
  },
): AiCallCost {
  const usage: AiUsageAmounts = {
    tokensIn: roughTokenEstimate(call.promptText),
    tokensOut: Math.max(0, Math.trunc(call.maxOutputTokens)),
    images: call.images ?? null,
  };

  return estimateCost(prices, {
    provider: call.provider,
    model: call.model,
    tokensIn: usage.tokensIn,
    tokensOut: usage.tokensOut,
    images: usage.images,
  });
}
