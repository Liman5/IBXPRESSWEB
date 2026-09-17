/**
 * IBXpress – Commandes : conversion des lignes de base en objets d'API.
 *
 * Les montants sont convertis en nombres pour l'affichage ; les calculs
 * officiels restent faits par le serveur (fonction `public.create_order`).
 */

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
}

export interface OrderView {
  id: string;
  userId: string;
  status: string;
  totalAmount: number;
  currency: string;
  paymentMethod: string | null;
  note: string | null;
  addressId: string | null;
  createdAt: string;
  updatedAt: string;
  items: OrderItemView[];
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
  };
}

export function mapOrderRow(row: Row, items: OrderItemView[] = []): OrderView {
  return {
    id: String(row.id),
    userId: String(row.user_id),
    status: String(row.status ?? "pending"),
    totalAmount: asNumber(row.total_amount),
    currency: String(row.currency ?? "XOF"),
    paymentMethod: asText(row.payment_method),
    note: asText(row.note),
    addressId: asText(row.address_id),
    createdAt: asText(row.created_at) ?? "",
    updatedAt: asText(row.updated_at) ?? "",
    items,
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

  return {
    status: 500,
    message: "La commande n'a pas pu être enregistrée. Aucun montant n'a été prélevé.",
  };
}
