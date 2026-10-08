/**
 * IBXpress – Régie publicitaire : TARIFICATION (fonction pure, testable).
 *
 * Cette fonction reproduit EXACTEMENT la règle de la base
 * (`public.banner_price_for`, migration 82). Elle sert à afficher un prix
 * immédiat dans l'interface sans aller-retour réseau, et à vérifier la règle
 * dans les tests sans Postgres.
 *
 * ⚠️ Le prix qui FAIT FOI est celui calculé par la base au moment du paiement :
 * une interface ne décide jamais d'un montant.
 */

import { BANNER_DEFAULTS } from "./constants";

export type ExplicitPrices = Record<number, number | null | undefined>;

export interface PriceInput {
  days?: number;
  placementPrice24h?: number | null;
  basePrice24h?: number;
  explicitPrices?: ExplicitPrices;
  discount7dPercent?: number;
}

export interface PriceLine {
  days: number;
  price: number;
  perDay: number;
}

export interface WalletImpact {
  available: number;
  total: number;
  after: number;
  sufficient: boolean;
  shortfall: number;
}

/** Arrondi monétaire, comme NUMERIC(14,2) côté base. */
export function roundMoney(value: unknown): number {
  const parsed = Number(value);
  if (!Number.isFinite(parsed)) return 0;
  return Math.round((parsed + Number.EPSILON) * 100) / 100;
}

/** Les tarifs explicites par durée, tels que stockés dans les réglages. */
export function explicitPricesFromSettings(settings: Record<string, unknown> | null | undefined): ExplicitPrices {
  if (!settings) {
    return { 1: null, 2: null, 3: null, 4: null, 5: null, 7: null };
  }
  const pick = (snake: string, camel: string): number | null => {
    const value = settings[snake] !== undefined ? settings[snake] : settings[camel];
    if (value === null || value === undefined || value === "") return null;
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : null;
  };

  return {
    1: pick("price_1d", "price1d"),
    2: pick("price_2d", "price2d"),
    3: pick("price_3d", "price3d"),
    4: pick("price_4d", "price4d"),
    5: pick("price_5d", "price5d"),
    7: pick("price_7d", "price7d"),
  };
}

/**
 * Prix d'une campagne.
 *
 * Règle (identique à la base) :
 *   1. un tarif explicite pour cette durée gagne toujours ;
 *   2. sinon : prix de l'emplacement (repli : prix général) × nombre de jours ;
 *   3. une remise s'applique à partir de 7 jours.
 */
export function bannerPriceFor({
  days,
  placementPrice24h = null,
  basePrice24h = BANNER_DEFAULTS.basePrice24h,
  explicitPrices = {},
  discount7dPercent = 0,
}: PriceInput = {}): number {
  const duration = Number(days);
  if (!Number.isFinite(duration) || duration < 1) return 0;

  const explicit = explicitPrices?.[duration];
  if (explicit !== null && explicit !== undefined) return roundMoney(explicit);

  const unit =
    placementPrice24h === null || placementPrice24h === undefined
      ? Number(basePrice24h) || 0
      : Number(placementPrice24h) || 0;

  let total = unit * duration;

  const discount = Number(discount7dPercent) || 0;
  if (duration >= 7 && discount > 0) {
    total *= 1 - discount / 100;
  }

  return roundMoney(total);
}

export interface PricingGridInput extends Omit<PriceInput, "days"> {
  days?: number[];
}

/**
 * Grille de prix proposée au vendeur : une ligne par durée disponible.
 * Chaque ligne porte le prix ET le prix ramené au jour, utile pour montrer
 * l'intérêt d'une durée plus longue.
 */
export function buildPricingGrid({
  days = BANNER_DEFAULTS.offeredDays,
  placementPrice24h = null,
  basePrice24h = BANNER_DEFAULTS.basePrice24h,
  explicitPrices = {},
  discount7dPercent = 0,
}: PricingGridInput = {}): PriceLine[] {
  const list = Array.isArray(days) && days.length > 0 ? days : BANNER_DEFAULTS.offeredDays;

  return list
    .map((value) => Number(value))
    .filter((value) => Number.isFinite(value) && value >= 1)
    .sort((a, b) => a - b)
    .map((value) => {
      const price = bannerPriceFor({
        days: value,
        placementPrice24h,
        basePrice24h,
        explicitPrices,
        discount7dPercent,
      });
      return { days: value, price, perDay: value > 0 ? roundMoney(price / value) : price };
    });
}

export interface PaymentWalletChoice {
  /** Portefeuille qui sera réellement débité. */
  walletType: "customer" | "seller";
  /** Solde de CE portefeuille : c'est le montant à afficher au vendeur. */
  available: number;
  sufficient: boolean;
  shortfall: number;
  customerAvailable: number;
  sellerAvailable: number;
  /** Somme des deux portefeuilles : information, JAMAIS utilisée pour payer. */
  totalAvailable: number;
}

/**
 * Quel portefeuille paie la campagne ?
 *
 * Règle IDENTIQUE à celle de la base (`wallet_charge_banner_campaign`, migration
 * 83) — c'est essentiel : l'écran doit annoncer le solde que la base va débiter,
 * sinon le vendeur voit « 500 FCFA » et se fait refuser pour « 0 FCFA ».
 *
 *   1. le portefeuille CLIENT s'il suffit (le solde que la personne voit et
 *      recharge, celui qui règle aussi ses commandes) ;
 *   2. sinon le portefeuille VENDEUR s'il suffit (ses gains de vente) ;
 *   3. sinon le plus garni des deux, pour que le manque annoncé soit le vrai.
 */
export function selectPaymentWallet({
  customerAvailable = 0,
  sellerAvailable = 0,
  price = 0,
}: {
  customerAvailable?: number | null;
  sellerAvailable?: number | null;
  price?: number | null;
} = {}): PaymentWalletChoice {
  const customer = roundMoney(customerAvailable ?? 0);
  const seller = roundMoney(sellerAvailable ?? 0);
  const total = roundMoney(price ?? 0);

  let walletType: "customer" | "seller";

  if (customer >= total) walletType = "customer";
  else if (seller >= total) walletType = "seller";
  else walletType = customer >= seller ? "customer" : "seller";

  const available = walletType === "customer" ? customer : seller;

  return {
    walletType,
    available,
    sufficient: available >= total,
    shortfall: roundMoney(Math.max(0, total - available)),
    customerAvailable: customer,
    sellerAvailable: seller,
    totalAvailable: roundMoney(customer + seller),
  };
}

export function walletImpactPreview(available: number | null | undefined, price: number | null | undefined): WalletImpact {
  const balance = roundMoney(available ?? 0);
  const total = roundMoney(price ?? 0);
  return {
    available: balance,
    total,
    after: roundMoney(balance - total),
    sufficient: balance >= total,
    shortfall: roundMoney(Math.max(0, total - balance)),
  };
}
