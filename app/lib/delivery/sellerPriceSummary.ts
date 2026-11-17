/**
 * IBXpress – Livraison : récapitulatif de prix côté VENDEUR (module PUR).
 *
 * PRINCIPE : le vendeur ne ressaisit JAMAIS une donnée que le système connaît.
 *   * le prix des articles vient de la commande ;
 *   * le prix de livraison vient de la GRILLE DU VENDEUR (`delivery_rates`, par
 *     mode) — pas d'un barème IBXpress, pas d'une saisie sur cet écran ;
 *   * si aucun tarif CERTAIN (`fixed`) ne couvre le mode retenu, aucun montant
 *     n'est inventé : `deliveryDefined = false` et l'écran renvoie vers la
 *     facture du chat ;
 *   * dès que le client a PAYÉ, le montant payé est la seule vérité : il est
 *     verrouillé et ne change plus, même si le vendeur change de mode.
 *
 * Aucune base, aucun réseau : couvert par tests/delivery/sellerPriceSummary.test.ts.
 */
import type { SellerModePrice, SellerPaidDelivery } from "./types";

export type { SellerModePrice, SellerPaidDelivery };

export interface SellerPriceSummary {
  productAmount: number;
  currency: string;
  /** Mode retenu pour l'affichage (celui du vendeur, sinon celui du client). */
  mode: string | null;
  modeLabel: string | null;
  /** Montant de livraison à afficher (null = non défini). */
  deliveryAmount: number | null;
  /** Montant connu ET certain (ou déjà payé) : le total est calculable. */
  deliveryDefined: boolean;
  deliveryLabel: string;
  /** Produit + livraison, ou null tant que la livraison n'est pas définie. */
  total: number | null;
  /** Le client a payé : le prix de livraison ne change plus. */
  locked: boolean;
  /** Montant réellement payé par le client (mode choisi au panier). */
  paidAmount: number | null;
  /** Phrase à afficher : verrouillage, écart avec ce que le client a payé, etc. */
  note: string | null;
}

const DEFAULT_CURRENCY = "XOF";
const UNDEFINED_LABEL = "À définir dans le chat";

function round(amount: number): number {
  return Math.round(amount * 100) / 100;
}

/** Montant lisible (« 2 000 FCFA »), sans dépendance à l'interface. */
export function formatMoney(amount: number, currency: string): string {
  return `${round(amount).toLocaleString("fr-FR")} ${currency || DEFAULT_CURRENCY}`;
}

/** Prix du mode demandé, s'il existe dans la grille du vendeur. */
export function findModePrice(
  prices: readonly SellerModePrice[],
  mode: string | null,
): SellerModePrice | null {
  if (!mode) return null;
  return prices.find((entry) => entry.mode === mode) ?? null;
}

/**
 * Construit le récapitulatif affiché au vendeur.
 *
 * `locked` = le client a payé : on affiche CE QU'IL A PAYÉ, jamais un autre prix.
 */
export function buildSellerPriceSummary(params: {
  productAmount: number;
  currency: string;
  mode: string | null;
  prices: readonly SellerModePrice[];
  paid: SellerPaidDelivery | null;
  locked: boolean;
}): SellerPriceSummary {
  const currency = params.currency || DEFAULT_CURRENCY;
  const productAmount = round(Math.max(0, Number(params.productAmount) || 0));
  const paidAmount = params.paid?.amount === null || params.paid?.amount === undefined
    ? null
    : round(params.paid.amount);
  const paidCurrency = params.paid?.currency || currency;
  const mode = params.mode ?? params.paid?.mode ?? null;
  const price = findModePrice(params.prices, mode);
  const modeLabel = price?.label ?? mode;

  /* ── 1. Le client a payé : le prix est FIGÉ (le mode peut encore changer) ── */
  if (params.locked) {
    const defined = paidAmount !== null;
    return {
      productAmount,
      currency,
      mode,
      modeLabel,
      deliveryAmount: paidAmount,
      deliveryDefined: defined,
      deliveryLabel: paidAmount === null ? UNDEFINED_LABEL : formatMoney(paidAmount, paidCurrency),
      total: paidAmount === null ? null : round(productAmount + paidAmount),
      locked: true,
      paidAmount,
      note:
        paidAmount === null
          ? "Commande payée : le prix de livraison ne peut plus être modifié ici."
          : `Prix verrouillé : le client a déjà payé la livraison (${formatMoney(
              paidAmount,
              paidCurrency,
            )}).`,
    };
  }

  /* ── 2. Prix du mode retenu : seul un tarif `fixed` engage le vendeur ───── */
  const fixedAmount =
    price && price.priceKind === "fixed" && price.amount !== null ? round(price.amount) : null;

  if (fixedAmount === null) {
    return {
      productAmount,
      currency,
      mode,
      modeLabel,
      deliveryAmount: null,
      deliveryDefined: false,
      deliveryLabel: UNDEFINED_LABEL,
      total: null,
      locked: false,
      paidAmount,
      note:
        price && price.priceKind === "estimated" && price.amount !== null
          ? `Estimation ${formatMoney(
              price.amount,
              price.currency,
            )} : un tarif certain doit être défini dans la facture du chat.`
          : "Aucun tarif ne couvre ce mode : définissez les frais de livraison dans la facture du chat.",
    };
  }

  /* ── 3. Prix certain : total calculable, écart éventuel signalé ─────────── */
  const note =
    paidAmount !== null && Math.abs(paidAmount - fixedAmount) > 0.004
      ? `Le client a payé ${formatMoney(
          paidAmount,
          paidCurrency,
        )} pour ce mode : c'est ce montant qui lui est facturé.`
      : null;

  return {
    productAmount,
    currency,
    mode,
    modeLabel,
    deliveryAmount: fixedAmount,
    deliveryDefined: true,
    deliveryLabel: formatMoney(fixedAmount, price?.currency || currency),
    total: round(productAmount + fixedAmount),
    locked: false,
    paidAmount,
    note,
  };
}
