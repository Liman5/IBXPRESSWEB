/**
 * IBXpress – Commandes : validation des entrées (§33).
 *
 * REGLE : le serveur ne fait JAMAIS confiance aux données du frontend. Aucun
 * prix, aucun total, aucun identifiant d'acheteur n'est accepté : seuls les
 * identifiants de produit et les quantités le sont. Les prix sont relus en base
 * par `public.create_order` (migration 27).
 *
 * Module PUR, couvert par tests/orders/orderValidation.test.ts.
 */

import type { ValidationResult } from "../delivery/types";

const UUID_RE = /^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$/;
const CURRENCY_RE = /^[A-Z]{3}$/;

export const ORDER_LIMITS = {
  maxLines: 50,
  maxQuantityPerLine: 99,
  maxNoteLength: 500,
} as const;

export const ORDER_PAYMENT_METHODS = [
  "mobile_money",
  "card",
  "cash_on_delivery",
  "bank_transfer",
] as const;

export type OrderPaymentMethod = (typeof ORDER_PAYMENT_METHODS)[number];

export interface OrderLineInput {
  productId: string;
  quantity: number;
}

export interface OrderCreateValue {
  items: OrderLineInput[];
  addressId: string | null;
  paymentMethod: OrderPaymentMethod | null;
  note: string | null;
  currency: string | null;
}

function asText(value: unknown, max: number): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  return trimmed.length === 0 ? null : trimmed.slice(0, max);
}

/**
 * Normalise et valide la demande de création de commande.
 * Les doublons de produit sont **regroupés** : le serveur applique un plafond de
 * quantité par article, ce qui évite qu'un client contourne la limite en
 * répétant la même ligne.
 */
export function validateOrderCreateInput(payload: unknown): ValidationResult<OrderCreateValue> {
  const errors: string[] = [];

  if (typeof payload !== "object" || payload === null || Array.isArray(payload)) {
    return { ok: false, errors: ["Demande de commande illisible."] };
  }

  const body = payload as Record<string, unknown>;
  const rawItems = Array.isArray(body.items) ? body.items : null;

  if (!rawItems || rawItems.length === 0) {
    return { ok: false, errors: ["Le panier est vide."] };
  }

  if (rawItems.length > ORDER_LIMITS.maxLines * 4) {
    return { ok: false, errors: ["Trop d'articles envoyés en une seule fois."] };
  }

  // Regroupement par produit : le plafond s'applique à la quantité cumulée.
  const merged = new Map<string, number>();

  for (const rawItem of rawItems) {
    if (typeof rawItem !== "object" || rawItem === null) {
      errors.push("Article de panier invalide.");
      continue;
    }

    const item = rawItem as Record<string, unknown>;
    const productId = typeof item.productId === "string" ? item.productId.trim() : "";

    if (!UUID_RE.test(productId)) {
      errors.push("Identifiant de produit invalide dans le panier.");
      continue;
    }

    const rawQty = item.quantity;
    // Une quantité peut arriver en texte (champ de formulaire) : elle est
    // convertie côté serveur, mais un décimal reste refusé.
    let quantity = Number.NaN;
    if (typeof rawQty === "number") {
      quantity = rawQty;
    } else if (typeof rawQty === "string" && /^[0-9]{1,3}$/.test(rawQty.trim())) {
      quantity = Number(rawQty.trim());
    }

    if (!Number.isInteger(quantity) || quantity <= 0) {
      errors.push("Quantité invalide : elle doit être un entier supérieur à 0.");
      continue;
    }

    const current = merged.get(productId) ?? 0;
    merged.set(productId, current + quantity);
  }

  if (errors.length > 0) {
    return { ok: false, errors: errors.slice(0, 10) };
  }

  const items: OrderLineInput[] = [];
  for (const [productId, quantity] of merged) {
    if (quantity > ORDER_LIMITS.maxQuantityPerLine) {
      errors.push(
        `Quantité maximale de ${ORDER_LIMITS.maxQuantityPerLine} par article (dépassée pour ${quantity}).`,
      );
      continue;
    }
    items.push({ productId, quantity });
  }

  if (errors.length > 0) {
    return { ok: false, errors: errors.slice(0, 10) };
  }

  if (items.length === 0) {
    return { ok: false, errors: ["Le panier est vide."] };
  }

  if (items.length > ORDER_LIMITS.maxLines) {
    return { ok: false, errors: [`Maximum ${ORDER_LIMITS.maxLines} articles différents par commande.`] };
  }

  const rawAddressId = asText(body.addressId, 64);
  if (rawAddressId !== null && !UUID_RE.test(rawAddressId)) {
    return { ok: false, errors: ["Adresse de livraison invalide."] };
  }

  const rawPayment = asText(body.paymentMethod, 32);
  let paymentMethod: OrderPaymentMethod | null = null;
  if (rawPayment !== null) {
    if (!(ORDER_PAYMENT_METHODS as readonly string[]).includes(rawPayment)) {
      return { ok: false, errors: ["Moyen de paiement inconnu."] };
    }
    paymentMethod = rawPayment as OrderPaymentMethod;
  }

  const rawCurrency = asText(body.currency, 8);
  let currency: string | null = null;
  if (rawCurrency !== null) {
    const upper = rawCurrency.toUpperCase();
    if (!CURRENCY_RE.test(upper)) {
      return { ok: false, errors: ["Devise invalide."] };
    }
    currency = upper;
  }

  return {
    ok: true,
    errors: [],
    value: {
      items,
      addressId: rawAddressId,
      paymentMethod,
      note: asText(body.note, ORDER_LIMITS.maxNoteLength),
      currency,
    },
  };
}
