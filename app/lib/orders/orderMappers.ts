/**
 * IBXpress – Commandes : conversion des lignes de base en objets d'API.
 *
 * Les montants sont convertis en nombres pour l'affichage ; les calculs
 * officiels restent faits par le serveur (fonction `public.create_order`).
 */

import type { PickupInstructions } from "./pickupInstructions";

export interface OrderItemView {
  id: string;
  orderId: string;
  sellerId: string;
  productId: string;
  productName: string;
  quantity: number;
  unitPrice: number;
  lineTotal: number;
  currency: string;
  /** Photo du produit commandé (bucket public R2), si elle existe encore. */
  imageUrl: string | null;
  /** Variante achetée (instantané) : « Taille M · Noir ». */
  variantLabel?: string | null;
  /** Référence vendeur de la variante au moment de l'achat. */
  variantSku?: string | null;
}

export interface OrderView {
  id: string;
  userId: string;
  status: string;
  isInternationalDelivery?: boolean;
  totalAmount: number;
  currency: string;
  paymentMethod: string | null;
  /**
   * État du règlement (migration 58) :
   * `unpaid` | `paid` | `cod_pending` (à encaisser à la remise) | `cod_collected`.
   * Absent d'une base non migrée : la valeur retombe sur « unpaid ».
   */
  paymentStatus: string;
  /**
   * Montant à encaisser par le livreur à la remise (migration 62) : les **frais
   * de livraison** uniquement — le prix du produit est réglé sur IBXpress.
   * `null` quand la commande n'est pas en paiement à la livraison.
   */
  codExpectedAmount: number | null;
  note: string | null;
  addressId: string | null;
  /** Code promo réellement appliqué (migration 47), `null` si aucun. */
  promoCode: string | null;
  /** Remise réellement appliquée au total (0 si aucun code promo valide). */
  discountAmount: number;
  createdAt: string;
  updatedAt: string;
  items: OrderItemView[];
  /**
   * Livraison choisie par l'acheteur, vendeur par vendeur (migration 56).
   * Vide tant que la migration n'est pas exécutée — aucune donnée inventée.
   */
  deliveries: OrderDeliveryView[];
  /**
   * E6 — Retrait chez le vendeur : où se présenter.
   *
   * Renseigné UNIQUEMENT quand le client a choisi le retrait (`seller_pickup`) :
   * nom de la boutique, point de retrait du vendeur, contact et consignes.
   * `null` pour toute commande livrée (aucun lieu à afficher).
   */
  pickup?: PickupInstructions | null;
}

/** Livraison retenue pour un vendeur, telle qu'enregistrée par le serveur. */
export interface OrderDeliveryView {
  id: string;
  sellerId: string;
  mode: string;
  rateModel: string;
  /** `fixed` | `estimated` | `quote` — décide du libellé affiché. */
  priceKind: string;
  /** `null` = sur devis : le vendeur n'a pas encore donné son prix. */
  amount: number | null;
  currency: string;
  distanceKm: number | null;
  status: string;
  breakdown: { label: string; amount: number }[];
}

type Row = Record<string, unknown>;

function asText(value: unknown): string | null {
  return typeof value === "string" && value.length > 0 ? value : null;
}

function asNumber(value: unknown): number {
  if (typeof value === "number") return value;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : 0;
}

export function mapOrderItemRow(row: Row, imageUrl: string | null = null): OrderItemView {
  return {
    id: String(row.id),
    orderId: String(row.order_id),
    sellerId: String(row.seller_id),
    productId: String(row.product_id),
    productName: String(row.product_name ?? ""),
    quantity: Math.trunc(asNumber(row.quantity)),
    unitPrice: asNumber(row.unit_price),
    // La colonne historique s'appelle `total_price` (06_order_items.sql) ; le nom
    // exposé par l'API reste `lineTotal` pour les clients web et mobile.
    lineTotal: asNumber(row.total_price ?? row.line_total),
    currency: String(row.currency ?? "XOF"),
    /** Photo du produit commandé : le client web et le mobile l'affichent. */
    imageUrl,
    /*
     * VARIANTE : instantané figé au moment de l'achat (`order_items`).
     * Reste lisible même si le vendeur modifie ou désactive la variante ensuite.
     */
    variantLabel: asText(row.variant_label),
    variantSku: asText(row.variant_sku),
  };
}

/** Livraison enregistrée → objet du domaine. */
export function mapOrderDeliveryRow(row: Row): OrderDeliveryView {
  const breakdown = Array.isArray(row.breakdown)
    ? (row.breakdown as Row[]).map((line) => ({
        label: String(line.label ?? ""),
        amount: asNumber(line.amount),
      }))
    : [];

  return {
    id: String(row.id),
    sellerId: String(row.seller_id),
    mode: String(row.mode ?? ""),
    rateModel: String(row.rate_model ?? "quote"),
    priceKind: String(row.price_kind ?? "quote"),
    amount: row.amount === null || row.amount === undefined ? null : asNumber(row.amount),
    currency: String(row.currency ?? "XOF"),
    distanceKm:
      row.distance_km === null || row.distance_km === undefined ? null : asNumber(row.distance_km),
    status: String(row.status ?? "selected"),
    breakdown,
  };
}

export function mapOrderRow(
  row: Row,
  items: OrderItemView[] = [],
  deliveries: OrderDeliveryView[] = [],
): OrderView {
  return {
    id: String(row.id),
    userId: String(row.user_id),
    status: String(row.status ?? "pending"),
    totalAmount: asNumber(row.total_amount),
    currency: String(row.currency ?? "XOF"),
    paymentMethod: asText(row.payment_method),
    paymentStatus: String(row.payment_status ?? "unpaid"),
    codExpectedAmount:
      row.cod_expected_amount === null || row.cod_expected_amount === undefined
        ? null
        : asNumber(row.cod_expected_amount),
    note: asText(row.note),
    addressId: asText(row.address_id),
    // Colonnes ajoutées par la migration 47 : absentes = commande sans promo.
    promoCode: asText(row.promo_code),
    discountAmount: asNumber(row.discount_amount),
    createdAt: asText(row.created_at) ?? "",
    updatedAt: asText(row.updated_at) ?? "",
    items,
    deliveries,
  };
}

/**
 * Traduit les messages de la fonction SQL en réponse HTTP lisible.
 * Les préfixes sont posés par `public.create_order` : aucun détail interne
 * (nom de table, contrainte) n'est exposé au client.
 */
export function describeOrderDatabaseError(message: string): { status: number; message: string } {
  const text = message ?? "";

  if (text.includes("PRODUIT_INTROUVABLE")) {
    return {
      status: 409,
      message:
        "Un article de votre panier n'existe plus. Retirez-le puis relancez la commande.",
    };
  }

  if (text.includes("PRODUIT_INDISPONIBLE")) {
    return {
      status: 409,
      message: text.split("PRODUIT_INDISPONIBLE:")[1]?.trim() || "Un article n'est plus en vente.",
    };
  }

  if (text.includes("STOCK_INSUFFISANT")) {
    return {
      status: 409,
      message: text.split("STOCK_INSUFFISANT:")[1]?.trim() || "Stock insuffisant pour un article.",
    };
  }

  if (text.includes("COMMANDE_INVALIDE")) {
    return {
      status: 400,
      message: text.split("COMMANDE_INVALIDE:")[1]?.trim() || "Demande de commande invalide.",
    };
  }

  // Codes promo (migration 47) : le motif réel est renvoyé à l'acheteur.
  if (text.includes("CODE_PROMO_EXPIRE")) {
    return {
      status: 409,
      message:
        text.split("CODE_PROMO_EXPIRE:")[1]?.trim() || "Ce code promo a expiré.",
    };
  }

  if (text.includes("CODE_PROMO_MINIMUM")) {
    return {
      status: 409,
      message:
        text.split("CODE_PROMO_MINIMUM:")[1]?.trim() ||
        "Le montant minimum de cette promotion n'est pas atteint.",
    };
  }

  if (text.includes("CODE_PROMO_INVALIDE")) {
    return {
      status: 409,
      message:
        text.split("CODE_PROMO_INVALIDE:")[1]?.trim() ||
        "Ce code promo n'existe pas ou n'est plus actif.",
    };
  }

  return {
    status: 500,
    message: "La commande n'a pas pu être enregistrée. Aucun montant n'a été prélevé.",
  };
}
