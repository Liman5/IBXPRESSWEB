/**
 * IBXpress – Récapitulatif d'une commande (E7). Module PUR, testable.
 *
 * OBJECTIF : qu'un client, un vendeur ou l'administration puisse lire, sur UNE
 * seule fiche, ce qui a été commandé, ce qui a été payé en ligne et ce qui reste
 * éventuellement à régler à la remise — sans jamais additionner des devises
 * différentes ni présenter un total non vérifié.
 *
 * CE QUI EST CALCULÉ ICI (à partir des données réelles, jamais d'un montant
 * envoyé par le navigateur) :
 *   * montant des articles  = somme des lignes de commande ;
 *   * remise appliquée ;
 *   * frais de livraison réglés en ligne = livraisons dont le prix est FERME
 *     (`amount` renseigné), y compris un devis que le client a accepté
 *     (`quote_confirmed`) puisque ce montant entre dans le total de la commande ;
 *   * frais restant à régler à la réception = `cod_expected_amount` (le livreur
 *     encaisse ces frais, jamais le prix du produit) ;
 *   * total recalculé, puis COMPARÉ au total enregistré : un écart est signalé
 *     explicitement, il n'est jamais masqué.
 *
 * HYPOTHÈSE ASSUMÉE (documentée) : pour `cod_pending` / `cod_collected`, le prix
 * des produits a été réglé sur IBXpress et seuls les frais de livraison sont
 * encaissés à la remise. C'est la règle appliquée au checkout et par le service
 * COD ; elle n'est pas inventée ici.
 */

import { paymentStatusLabel } from "./paymentPolicy";

function num(value: unknown): number {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : 0;
}

function round(amount: number): number {
  return Math.round(amount * 100) / 100;
}

/** Libellés d'exécution attendue (le mode d'expédition, pas le choix client). */
const MODE_LABELS: Record<string, string> = {
  ibxpress_driver: "Réseau de livreurs IBXpress",
  seller_driver: "Livraison par le vendeur",
  external_carrier: "Transporteur externe",
  pickup_point: "Point relais",
  seller_pickup: "Retrait chez le vendeur",
};

export interface SummaryReceptionLine {
  mode: string;
  label: string;
  priceKind: string;
  status: string;
  /** Prix ferme retenu (null tant que le vendeur n'a pas chiffré un devis). */
  amount: number | null;
  currency: string;
  /** Ce mode est-il un retrait (aucune expédition, aucun frais de livraison) ? */
  isPickup: boolean;
}

export interface OrderSummary {
  currency: string;
  /** Montant des articles, remise déduite ensuite. */
  productsAmount: number;
  discountAmount: number;
  /** Total des frais de livraison réglés en ligne. */
  deliveryOnlineAmount: number;
  /** Frais de livraison encore sur devis (aucun montant facturé). */
  deliveryPendingQuote: boolean;
  /** Total recalculé = articles − remise + livraison en ligne. */
  totalComputed: number;
  /** Total enregistré sur la commande (source de vérité pour le paiement). */
  totalStored: number;
  /** `totalStored − totalComputed` : 0 = cohérent. */
  difference: number;
  reconciles: boolean;

  payment: {
    status: string;
    label: string;
    /** Montant effectivement réglé sur IBXpress. */
    paidOnline: number;
    /** Reste à encaisser à la remise (frais de livraison). */
    dueOnDelivery: number;
    /** Frais déjà encaissés à la remise (`cod_collected`). */
    collectedOnDelivery: number;
    isCashOnDelivery: boolean;
  };

  reception: SummaryReceptionLine[];
  /** Le client a-t-il choisi le retrait chez le vendeur ? */
  isPickup: boolean;
  /** Un vendeur distinct ? (une commande = un vendeur sur IBXpress) */
  sellerIds: string[];
}

/** Le statut correspond-il à un montant déjà réglé sur IBXpress ? */
function paidOnlineFor(status: string, totalStored: number, dueOnDelivery: number): number {
  switch (status) {
    case "paid":
      return totalStored;
    case "cod_pending":
    case "cod_collected":
    case "cod_incident":
      /* Produits réglés en ligne ; les frais de livraison seront/sont encaissés. */
      return round(Math.max(0, totalStored - dueOnDelivery));
    case "refunded":
    case "written_off":
    case "unpaid":
    case "declared":
    default:
      return 0;
  }
}

/**
 * Construit le récapitulatif d'UNE commande.
 * `items` et `deliveries` viennent de la base (aucun montant du navigateur).
 */
export function buildOrderSummary(input: {
  currency: string;
  totalAmount: number;
  discountAmount: number;
  paymentStatus: string;
  codExpectedAmount: number | null;
  codAmount?: number | null;
  items: readonly { lineTotal: number; sellerId?: string }[];
  deliveries: readonly {
    mode: string;
    priceKind?: string;
    status?: string;
    amount: number | null;
    currency?: string;
    sellerId?: string;
  }[];
}): OrderSummary {
  const currency = input.currency || "XOF";
  const status = String(input.paymentStatus ?? "unpaid").toLowerCase();

  const productsAmount = round(input.items.reduce((sum, item) => sum + num(item.lineTotal), 0));
  const discountAmount = round(Math.max(0, num(input.discountAmount)));

  /* Frais de livraison : uniquement les prix FERMES (un devis non chiffré n'est
   * pas une dépense). Un devis accepté (`quote_confirmed`) entre dans le total. */
  let deliveryOnlineAmount = 0;
  let deliveryPendingQuote = false;
  const reception: SummaryReceptionLine[] = [];

  for (const delivery of input.deliveries) {
    const mode = String(delivery.mode ?? "");
    const priceKind = String(delivery.priceKind ?? "fixed");
    const deliveryStatus = String(delivery.status ?? "selected");
    const amount = delivery.amount === null || delivery.amount === undefined ? null : num(delivery.amount);

    if (amount === null) {
      if (deliveryStatus === "quote_requested" || deliveryStatus === "quote_proposed" || priceKind === "quote") {
        deliveryPendingQuote = true;
      }
    } else {
      deliveryOnlineAmount = round(deliveryOnlineAmount + amount);
    }

    reception.push({
      mode,
      label: MODE_LABELS[mode] ?? mode,
      priceKind,
      status: deliveryStatus,
      amount,
      currency: delivery.currency || currency,
      isPickup: mode === "seller_pickup",
    });
  }

  const totalComputed = round(productsAmount - discountAmount + deliveryOnlineAmount);
  const totalStored = round(num(input.totalAmount));
  const difference = round(totalStored - totalComputed);

  /* Frais à encaisser à la remise : `cod_expected_amount` fait foi ; `cod_amount`
   * n'est qu'un repli pour les commandes antérieures (aucune valeur inventée). */
  const declaredDue = input.codExpectedAmount !== null && input.codExpectedAmount !== undefined
    ? num(input.codExpectedAmount)
    : input.codAmount !== null && input.codAmount !== undefined
      ? num(input.codAmount)
      : 0;

  const isCashOnDelivery = ["cod_pending", "cod_collected", "cod_incident"].includes(status);
  const dueOnDelivery = isCashOnDelivery && status !== "cod_collected" ? round(declaredDue) : 0;
  const collectedOnDelivery = status === "cod_collected" ? round(declaredDue) : 0;

  const sellerIds = [
    ...new Set(
      [
        ...input.items.map((item) => String(item.sellerId ?? "")),
        ...input.deliveries.map((delivery) => String(delivery.sellerId ?? "")),
      ].filter((value) => value.length > 0),
    ),
  ];

  return {
    currency,
    productsAmount,
    discountAmount,
    deliveryOnlineAmount,
    deliveryPendingQuote,
    totalComputed,
    totalStored,
    difference,
    reconciles: Math.abs(difference) < 0.01,
    payment: {
      status,
      label: paymentStatusLabel(status),
      paidOnline: round(paidOnlineFor(status, totalStored, round(declaredDue))),
      dueOnDelivery,
      collectedOnDelivery,
      isCashOnDelivery,
    },
    reception,
    isPickup: reception.some((line) => line.isPickup),
    sellerIds,
  };
}

