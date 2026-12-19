/**
 * IBXpress – Livraison : calcul des frais de livraison (§3, §20).
 *
 * REGLE : aucun prix fixe global n'est codé ici. Les montants proviennent
 * exclusivement de la ligne delivery_rates du vendeur (base de données) et,
 * pour le modèle "distance", de la distance calculée par le MapsProvider
 * (Phase 8). Pour le modèle "provider", le montant provient d'un adapter
 * partenaire côté serveur (Phase 11) : aucun partenaire n'est simulé.
 *
 * Ce module est PUR : il est utilisé côté serveur et couvert par
 * tests/delivery/pricing.test.ts.
 */

import { DELIVERY_CONFIG, isZeroDecimalCurrency } from "./config";
import { DELIVERY_RATE_MODELS, type DeliveryRateModel } from "./constants";
import type {
  DeliveryAmountSplit,
  DeliveryRate,
  PricingFailureReason,
  PricingInput,
  PricingResult,
} from "./types";

const MODEL = DELIVERY_RATE_MODELS;

function isUsableAmount(value: number | null | undefined): value is number {
  return typeof value === "number" && Number.isFinite(value) && value > 0;
}

/** Arrondi selon la devise (XOF = entier). */
export function roundAmount(amount: number, currency: string): number {
  if (isZeroDecimalCurrency(currency) || DELIVERY_CONFIG.pricing.roundToInteger) {
    return Math.round(amount);
  }
  return Math.round(amount * 100) / 100;
}

function result(
  fee: number | null,
  currency: string,
  model: DeliveryRateModel,
  breakdown: { label: string; amount: number }[],
  reason?: PricingFailureReason,
): PricingResult {
  return {
    fee,
    currency,
    model,
    breakdown,
    requiresQuote: fee === null,
    ...(reason ? { reason } : {}),
  };
}

/**
 * Calcule les frais de livraison pour une ligne tarifaire.
 *
 * Un résultat `requiresQuote: true` (fee = null) signifie : « Livraison sur
 * devis ». La commande ne doit alors PAS être considérée comme expédiable
 * tant que le tarif n'est pas validé (§3, modèle 5).
 */
export function computeDeliveryFee(input: PricingInput): PricingResult {
  const rate: DeliveryRate = input.rate;
  const currency = rate.currency || DELIVERY_CONFIG.defaultCurrency;
  const model = rate.rateModel;

  if (!rate.isActive) {
    return result(null, currency, model, [], "rate_inactive");
  }

  // Contrôles de capacité déclarés par le vendeur (avant tout calcul).
  if (rate.maxWeightKg !== null && rate.maxWeightKg !== undefined && input.weightKg != null) {
    if (input.weightKg > rate.maxWeightKg) {
      return result(null, currency, model, [], "weight_exceeds_limit");
    }
  }
  if (
    rate.maxParcelValue !== null &&
    rate.maxParcelValue !== undefined &&
    input.parcelValue != null
  ) {
    if (input.parcelValue > rate.maxParcelValue) {
      return result(null, currency, model, [], "value_exceeds_limit");
    }
  }

  let priced: PricingResult;

  switch (model) {
    /* Modèle 1 : tarif fourni par le partenaire (adapter serveur). */
    case MODEL.PROVIDER: {
      const quote = input.providerQuote;
      if (!quote || !isUsableAmount(quote.amount)) {
        // Aucune API partenaire réelle n'est configurée : on ne simule rien.
        priced = result(null, currency, model, [], "provider_quote_unavailable");
        break;
      }
      priced = result(
        roundAmount(quote.amount, quote.currency || currency),
        quote.currency || currency,
        model,
        [{ label: "Tarif du partenaire de livraison", amount: quote.amount }],
      );
      break;
    }

    /* Modèle 2 : tarif fixe défini par le vendeur. */
    case MODEL.SELLER_FLAT: {
      if (!isUsableAmount(rate.flatAmount)) {
        priced = result(null, currency, model, [], "missing_flat_amount");
        break;
      }
      priced = result(roundAmount(rate.flatAmount, currency), currency, model, [
        { label: "Forfait de livraison", amount: rate.flatAmount },
      ]);
      break;
    }

    /* Modèle 3 : tarif par zone (la ligne tarifaire porte le montant de la zone). */
    case MODEL.ZONE: {
      if (!isUsableAmount(rate.flatAmount)) {
        priced = result(null, currency, model, [], "missing_flat_amount");
        break;
      }
      priced = result(roundAmount(rate.flatAmount, currency), currency, model, [
        { label: "Tarif de la zone", amount: rate.flatAmount },
      ]);
      break;
    }

    /* Modèle 4 : prix de base + prix/km (+ supplément poids). */
    case MODEL.DISTANCE: {
      if (!isUsableAmount(rate.baseAmount)) {
        priced = result(null, currency, model, [], "missing_base_amount");
        break;
      }
      const distanceKm = input.distanceKm;
      if (distanceKm == null || !Number.isFinite(distanceKm) || distanceKm < 0) {
        priced = result(null, currency, model, [], "missing_distance");
        break;
      }

      const breakdown = [{ label: "Prix de base", amount: rate.baseAmount }];
      let amount = rate.baseAmount;

      if (isUsableAmount(rate.pricePerKm)) {
        const kmCost = rate.pricePerKm * distanceKm;
        amount += kmCost;
        breakdown.push({
          label: `Distance (${Math.round(distanceKm * 10) / 10} km)`,
          amount: kmCost,
        });
      }

      if (isUsableAmount(rate.pricePerKg) && input.weightKg != null && input.weightKg > 0) {
        const weightCost = rate.pricePerKg * input.weightKg;
        amount += weightCost;
        breakdown.push({ label: `Poids (${input.weightKg} kg)`, amount: weightCost });
      }

      priced = result(roundAmount(amount, currency), currency, model, breakdown);
      break;
    }

    /* Modèle 5 : devis obligatoire. */
    case MODEL.QUOTE:
    default: {
      priced = result(null, currency, model, [], "model_requires_quote");
      break;
    }
  }

  return applyRateBounds(priced, rate);
}

/** Applique les bornes min/max configurées sur la ligne tarifaire. */
function applyRateBounds(priced: PricingResult, rate: DeliveryRate): PricingResult {
  if (priced.fee === null) return priced;

  let fee = priced.fee;
  const breakdown = [...priced.breakdown];

  if (isUsableAmount(rate.minAmount) && fee < rate.minAmount) {
    breakdown.push({ label: "Minimum appliqué", amount: rate.minAmount });
    fee = rate.minAmount;
  }
  if (isUsableAmount(rate.maxAmount) && fee > rate.maxAmount) {
    breakdown.push({ label: "Maximum appliqué", amount: rate.maxAmount });
    fee = rate.maxAmount;
  }

  return { ...priced, fee: roundAmount(fee, priced.currency), breakdown };
}

/* ─────────────── Répartition des montants d'une commande (§20, §21) ─────── */

export interface AmountSplitInput {
  productAmount: number;
  deliveryFee: number;
  currency?: string;
  /** Part IBXpress sur les frais de livraison (%, défaut : config centralisée). */
  platformFeePercent?: number;
  /**
   * Le VENDEUR exécute la livraison (son équipe, ou lui-même) : la part
   * livraison lui revient — c'est à lui de rémunérer son équipe. Quand c'est le
   * RÉSEAU IBXpress qui livre, la part livraison revient au livreur.
   *
   * Défaut `false` = comportement historique (réseau).
   */
  sellerExecutes?: boolean;
}

/**
 * Sépare les montants d'une commande :
 *   productAmount + deliveryFee = total payé par l'acheteur
 *   platformFee + driverAmount  = deliveryFee
 *
 * IMPORTANT (§20, §21) : ce calcul est effectué CÔTÉ SERVEUR uniquement.
 * Le montant du livreur n'est jamais "gagné" à l'acceptation de la mission :
 * il devient éligible après livraison effective (voir DELIVERY_CONFIG.payout).
 */
export function splitDeliveryAmounts(input: AmountSplitInput): DeliveryAmountSplit {
  const currency = input.currency ?? DELIVERY_CONFIG.defaultCurrency;

  const percent = Number.isFinite(input.platformFeePercent)
    ? Math.min(100, Math.max(0, input.platformFeePercent as number))
    : DELIVERY_CONFIG.platformDeliveryFeePercent;

  const productAmount = roundAmount(Math.max(0, input.productAmount), currency);
  const deliveryFee = roundAmount(Math.max(0, input.deliveryFee), currency);
  const sellerExecutes = input.sellerExecutes === true;
  // La commission produit est calculée séparément. Pour les devises entières,
  // arrondir une seule fois, après multiplication du taux décimal exact.
  const platformFee = sellerExecutes ? 0 : isZeroDecimalCurrency(currency)
    ? integerCommission(deliveryFee, percent)
    : roundAmount((deliveryFee * percent) / 100, currency);

  /*
   * QUI REÇOIT LA LIVRAISON ?
   *   * réseau IBXpress (`sellerExecutes = false`) → part livraison au livreur ;
   *   * équipe du vendeur ou livraison par lui-même → part livraison AU VENDEUR
   *     (il rémunère son équipe lui-même). Le produit lui revient dans les deux cas.
   */
  const driverAmount = sellerExecutes ? 0 : roundAmount(deliveryFee - platformFee, currency);
  const sellerAmount = sellerExecutes
    ? roundAmount(productAmount + deliveryFee - platformFee, currency)
    : productAmount;

  return {
    productAmount,
    deliveryFee,
    platformFee,
    sellerAmount,
    driverAmount,
    currency,
  };
}

export function integerCommission(fee: number, percent: number): number {
  if (!Number.isSafeInteger(fee)) throw new RangeError("Frais de livraison invalides.");
  const [whole, fraction = ""] = String(percent).split(".");
  if (!/^\d+$/.test(whole + fraction)) throw new RangeError("Taux de livraison invalide.");
  const divisor = 100n * 10n ** BigInt(fraction.length);
  return Number((BigInt(fee) * BigInt(whole + fraction) + divisor / 2n) / divisor);
}

/**
 * Livraison offerte au-delà d'un seuil d'achat (§2 : free_delivery_above).
 * Le montant est annulé, mais on conserve la trace du calcul.
 */
export function applyFreeDeliveryThreshold(
  fee: number,
  productAmount: number,
  threshold: number | null | undefined,
  currency: string,
): { fee: number; waived: boolean } {
  if (threshold == null || !Number.isFinite(threshold) || threshold < 0) {
    return { fee: roundAmount(fee, currency), waived: false };
  }
  if (productAmount >= threshold) {
    return { fee: 0, waived: true };
  }
  return { fee: roundAmount(fee, currency), waived: false };
}
