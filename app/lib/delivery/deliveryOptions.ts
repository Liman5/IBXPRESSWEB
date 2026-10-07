/**
 * IBXpress – Livraison : options proposées au client (PUR, testable).
 *
 * PHILOSOPHIE (§3, §7) — à ne jamais perdre de vue :
 *   * le PRIX appartient au vendeur : il vient de ses lignes `delivery_rates`,
 *     jamais d'un barème global codé ici ;
 *   * IBXpress calcule et SUGGÈRE : la distance vendeur → acheteur permet de
 *     chiffrer un tarif « base + prix/km + poids » que le vendeur a lui-même
 *     défini ;
 *   * un montant n'est jamais présenté comme une vérité absolue :
 *       - `fixed`     → « Prix fixe » (forfait, zone, partenaire) ;
 *       - `estimated` → « Livraison estimée » (calculée sur une distance) ;
 *       - `quote`     → « Sur devis » (le vendeur confirmera le prix).
 *
 * Aucune valeur n'est inventée : sans tarif exploitable, l'option est un devis.
 */

import {
  DELIVERY_MODE_LABELS,
  DELIVERY_MODES,
  DELIVERY_RATE_MODEL_LABELS,
  type DeliveryMode,
  type DeliveryRateModel,
} from "./constants";
import { applyFreeDeliveryThreshold, computeDeliveryFee } from "./pricing";
import type { DeliveryRate, PricingFailureReason, PricingResult } from "./types";

/** Nature du prix affiché : c'est ce qui décide de la formulation. */
export type DeliveryPriceKind = "fixed" | "estimated" | "quote";

/**
 * Ce que le CLIENT choisit réellement.
 *
 * Les modes internes (`ibxpress_driver`, `seller_driver`, `external_carrier`)
 * décrivent COMMENT le vendeur organise sa livraison : cela ne regarde pas
 * l'acheteur. Il voit des MÉTHODES DE RÉCEPTION :
 *
 *   zone     → le vendeur livre, avec un tarif par zone (le client choisit la sienne)
 *   delivery → le vendeur livre, à un tarif général
 *   relay    → retrait en point relais
 *   pickup   → retrait chez le vendeur (gratuit)
 *   quote    → le client contacte le vendeur pour convenir du prix
 *
 * Le mode d'exécution reste attaché à l'option : c'est lui qui est enregistré sur
 * la commande, jamais deviné plus tard.
 */
export type DeliveryOptionKind = "zone" | "delivery" | "relay" | "pickup" | "quote";

/** Libellés côté client — jamais de vocabulaire interne. */
export const DELIVERY_OPTION_KIND_LABELS: Record<DeliveryOptionKind, string> = {
  zone: "Livraison par zone",
  delivery: "Livraison à mon adresse",
  relay: "Retrait en point relais",
  pickup: "Retrait chez le vendeur",
  quote: "Contacter le vendeur pour la livraison",
};

export const DELIVERY_OPTION_KIND_HINTS: Record<DeliveryOptionKind, string> = {
  zone: "Choisissez votre zone : son tarif s'ajoute au total.",
  delivery: "Le vendeur organise la livraison jusqu'à votre adresse.",
  relay: "Vous récupérez le colis au point relais du vendeur.",
  pickup: "Gratuit : vous récupérez votre colis chez le vendeur.",
  quote: "Vous convenez du prix avec le vendeur dans la messagerie, puis vous acceptez son devis.",
};

/**
 * Une estimation ne se facture pas toute seule.
 *
 * Un tarif « base + prix/km » donne un montant INDICATIF : la distance est une
 * approximation, le poids peut être inconnu. Tant que le vendeur ne l'a pas
 * confirmé, ce montant n'entre pas dans le total payé — il est affiché à part,
 * comme « Estimation IBspress ».
 */
export function isProvisionalPrice(option: Pick<DeliveryOption, "priceKind">): boolean {
  return option.priceKind === "estimated";
}

/** Nature cliente d'un mode d'exécution. */
export function optionKindForMode(mode: DeliveryMode): DeliveryOptionKind {
  switch (mode) {
    case "seller_pickup":
      return "pickup";
    case "pickup_point":
      return "relay";
    case "contact_seller":
      return "quote";
    default:
      return "delivery";
  }
}

export interface DeliveryOptionContext {
  sellerId: string;
  mode: DeliveryMode;
  /** Ligne tarifaire choisie pour cette destination (null : aucune). */
  rate: DeliveryRate | null;
  /** Distance vendeur → acheteur, quand elle a pu être estimée. */
  distanceKm: number | null;
  /** La distance est une approximation (vol d'oiseau), pas un itinéraire. */
  distanceApproximate?: boolean;
  /** Phrase de distance déjà formatée (« ≈ 12,4 km · 25 min »). */
  distanceLabel?: string | null;
  durationMinutes?: number | null;
  weightKg?: number | null;
  parcelValue?: number | null;
  /** Montant des articles du vendeur : sert au seuil de livraison offerte. */
  productAmount: number;
  freeDeliveryAbove?: number | null;
  /** Le vendeur propose-t-il ce mode ? */
  enabled?: boolean;
  /** Zone reconnue pour l'adresse du client (tarif par zone). */
  zoneId?: string | null;
  zoneName?: string | null;
  /** Nature cliente forcée (ex. tarif de zone présenté comme « livraison par zone »). */
  kind?: DeliveryOptionKind;
}

export interface DeliveryOption {
  sellerId: string;
  mode: DeliveryMode;
  rateId: string | null;
  rateModel: DeliveryRateModel;
  /** `fixed` | `estimated` | `quote` — décide du libellé affiché. */
  priceKind: DeliveryPriceKind;
  amount: number | null;
  currency: string;
  breakdown: { label: string; amount: number }[];
  /** Livraison offerte au-delà d'un montant d'achat. */
  free: boolean;
  /** Méthode de réception présentée au CLIENT (jamais le mode interne). */
  kind: DeliveryOptionKind;
  /** Libellé client de cette méthode. */
  customerLabel: string;
  /** Une phrase pour expliquer la méthode. */
  customerHint: string;
  /** Zone du vendeur appliquée (tarif par zone), si une zone a été reconnue. */
  zoneId: string | null;
  zoneName: string | null;
  distanceKm: number | null;
  distanceLabel: string | null;
  durationMinutes: number | null;
  approximateDistance: boolean;
  /** false quand ce mode ne peut pas être proposé (désactivé, plafond dépassé…). */
  available: boolean;
  reason: PricingFailureReason | null;
  label: string;
  /** Phrase honnête, prête à afficher au client. */
  details: string;
}

const MODEL = { DISTANCE: "distance", QUOTE: "quote" } as const;

/** Explication lisible d'un refus de calcul — jamais un message technique. */
export function describePricingReason(reason: PricingFailureReason | null): string {
  switch (reason) {
    case "rate_inactive":
      return "Ce tarif n'est plus actif : le vendeur doit le réactiver.";
    case "missing_flat_amount":
      return "Le vendeur n'a pas renseigné de montant pour cette destination.";
    case "missing_base_amount":
      return "Le vendeur n'a pas renseigné de prix de base pour ce tarif.";
    case "missing_distance":
      return "La distance n'a pas pu être calculée : le prix sera confirmé par le vendeur.";
    case "provider_quote_unavailable":
      return "Aucun tarif partenaire n'est disponible : le prix sera confirmé par le vendeur.";
    case "weight_exceeds_limit":
      return "Le poids du colis dépasse ce que le vendeur accepte pour ce tarif.";
    case "value_exceeds_limit":
      return "La valeur du colis dépasse ce que le vendeur accepte pour ce tarif.";
    case "model_requires_quote":
      return "Le vendeur a choisi de donner son prix lui-même.";
    default:
      return "Le prix de la livraison sera confirmé par le vendeur.";
  }
}

/** Formule affichée pour un montant (jamais un montant « nu »). */
export function describeDeliveryPrice(option: Pick<DeliveryOption, "priceKind" | "amount" | "currency" | "free">): string {
  if (option.free) return "Livraison offerte";
  if (option.priceKind === "quote" || option.amount === null) return "Sur devis";
  const amount = `${option.amount.toLocaleString("fr-FR")} ${option.currency}`;
  return option.priceKind === "fixed" ? `Prix fixe : ${amount}` : `Livraison estimée : ${amount}`;
}

function label(option: { mode: DeliveryMode; rateModel: DeliveryRateModel }): string {
  const mode = DELIVERY_MODE_LABELS[option.mode] ?? option.mode;
  // Le modèle de tarif n'est affiché que lorsqu'il apprend quelque chose.
  return option.rateModel === MODEL.DISTANCE ? `${mode} (au km)` : mode;
}

/**
 * Construit l'option de livraison d'un mode, pour une destination donnée.
 *
 * Le montant vient de `computeDeliveryFee` (donc des lignes du vendeur) ; il est
 * ensuite soumis au seuil de livraison offerte que le vendeur a configuré.
 */
export function buildDeliveryOption(context: DeliveryOptionContext): DeliveryOption {
  const rate = context.rate;
  const enabled = context.enabled !== false;

  const kind = context.kind ?? optionKindForMode(context.mode);

  const base: Omit<
    DeliveryOption,
    "priceKind" | "amount" | "breakdown" | "currency" | "details" | "free"
  > = {
    sellerId: context.sellerId,
    mode: context.mode,
    kind,
    customerLabel: DELIVERY_OPTION_KIND_LABELS[kind],
    customerHint: DELIVERY_OPTION_KIND_HINTS[kind],
    rateId: rate?.id ?? null,
    rateModel: rate?.rateModel ?? (MODEL.QUOTE as DeliveryRateModel),
    zoneId: context.zoneId ?? null,
    zoneName: context.zoneName ?? null,
    distanceKm: context.distanceKm,
    distanceLabel: context.distanceLabel ?? null,
    durationMinutes: context.durationMinutes ?? null,
    approximateDistance: context.distanceApproximate === true,
    available: enabled,
    reason: null,
    label: label({ mode: context.mode, rateModel: rate?.rateModel ?? ("quote" as DeliveryRateModel) }),
  };

  if (!enabled) {
    return {
      ...base,
      priceKind: "quote",
      amount: null,
      currency: rate?.currency ?? "XOF",
      breakdown: [],
      free: false,
      available: false,
      reason: null,
      details: "Ce mode n'est pas proposé par ce vendeur.",
    };
  }

  if (!rate) {
    // Le RETRAIT chez le vendeur est gratuit par nature : le client se déplace.
    // Un vendeur qui veut facturer une préparation configure un forfait, qui
    // s'appliquera alors normalement.
    if (context.mode === DELIVERY_MODES.SELLER_PICKUP) {
      return {
        ...base,
        priceKind: "fixed",
        amount: 0,
        currency: "XOF",
        breakdown: [],
        free: true,
        details: "Retrait chez le vendeur : aucun frais de livraison.",
      };
    }

    return {
      ...base,
      priceKind: "quote",
      amount: null,
      currency: "XOF",
      breakdown: [],
      free: false,
      details: "Le vendeur n'a pas fixé de tarif pour cette destination : il donnera son prix.",
    };
  }

  const pricing: PricingResult = computeDeliveryFee({
    rate,
    distanceKm: context.distanceKm,
    weightKg: context.weightKg ?? null,
    parcelValue: context.parcelValue ?? null,
  });

  if (pricing.fee === null) {
    // Retrait : même sans tarif exploitable, le client ne paie rien.
    if (context.mode === DELIVERY_MODES.SELLER_PICKUP) {
      return {
        ...base,
        rateModel: pricing.model,
        priceKind: "fixed",
        amount: 0,
        currency: pricing.currency,
        breakdown: [],
        free: true,
        details: "Retrait chez le vendeur : aucun frais de livraison.",
      };
    }

    return {
      ...base,
      rateModel: pricing.model,
      priceKind: "quote",
      amount: null,
      currency: pricing.currency,
      breakdown: pricing.breakdown,
      free: false,
      reason: pricing.reason ?? null,
      details: describePricingReason(pricing.reason ?? null),
    };
  }

  const threshold = applyFreeDeliveryThreshold(
    pricing.fee,
    context.productAmount,
    context.freeDeliveryAbove ?? null,
    pricing.currency,
  );

  const amount = threshold.fee;
  const free = amount === 0 && pricing.fee > 0;

  // Un tarif calculé à partir d'une distance reste une ESTIMATION : on ne le
  // présente jamais comme un prix définitif.
  const priceKind: DeliveryPriceKind =
    pricing.model === MODEL.DISTANCE ? "estimated" : "fixed";

  const reference = { priceKind, amount, currency: pricing.currency, free };
  /**
   * La distance n'est mentionnée QUE lorsqu'elle a servi à calculer le prix
   * (tarif au km). Sur un forfait ou un tarif de zone, l'afficher n'apprend rien
   * au client — et « 0 km » quand les deux points sont inconnus serait faux.
   */
  const suffix =
    pricing.model === MODEL.DISTANCE && context.distanceLabel ? ` Distance ${context.distanceLabel}.` : "";

  // Un supplément au kilo ne peut pas être chiffré avant que le vendeur ne pèse
  // le colis : on le dit, plutôt que d'afficher un montant incomplet en silence.
  const weightUnknown =
    context.weightKg == null && typeof rate.pricePerKg === "number" && rate.pricePerKg > 0
      ? " Le supplément au kilo sera ajouté après pesée du colis par le vendeur."
      : "";

  return {
    ...base,
    rateModel: pricing.model,
    currency: pricing.currency,
    breakdown: pricing.breakdown,
    priceKind,
    amount,
    free,
    details: `${describeDeliveryPrice(reference)}.${suffix}${weightUnknown}${
      free ? " Le vendeur offre la livraison au-delà du montant configuré." : ""
    }`,
  };
}

/** Modes pour lesquels un prix ne peut pas être calculé sans le vendeur. */
export function optionNeedsQuote(option: DeliveryOption): boolean {
  return option.priceKind === "quote" || option.amount === null;
}

/** Résumé d'un ensemble d'options, pour l'affichage d'un panier multi-vendeurs. */
export function summarizeDeliveryOptions(options: readonly DeliveryOption[]): {
  /** Somme des montants CONNUS (hors devis). */
  knownTotal: number;
  currency: string;
  hasQuote: boolean;
  count: number;
} {
  let knownTotal = 0;
  let currency = "XOF";
  let hasQuote = false;

  for (const option of options) {
    if (!option.available) continue;
    currency = option.currency || currency;
    if (option.amount === null) hasQuote = true;
    else knownTotal += option.amount;
  }

  return { knownTotal: Math.round(knownTotal * 100) / 100, currency, hasQuote, count: options.length };
}

export { DELIVERY_MODES, DELIVERY_RATE_MODEL_LABELS };
