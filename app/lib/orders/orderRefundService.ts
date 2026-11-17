/**
 * IBXpress – REMBOURSEMENT d'une commande payée par le portefeuille (SERVEUR).
 *
 * PRINCIPE : on ne rembourse QUE ce qui a réellement été encaissé. La commande
 * porte sa transaction d'achat (`wallet_transaction_id`) ; la fonction SQL
 * `wallet_refund_order` poste son écriture INVERSE (produit + livraison +
 * commission) de façon IDEMPOTENTE (`REFUND-<commande>`).
 *
 * Ce module :
 *   * ne rembourse rien pour une commande non payée par le portefeuille
 *     (paiement à la livraison, commande jamais réglée) — aucun montant inventé ;
 *   * repasse `orders.payment_status` à `refunded` (valeur déjà prévue par l'enum) ;
 *   * journalise l'opération dans l'audit du portefeuille.
 */

import { HttpError } from "../http";
import { assertDbOk } from "../supabaseServer";
import type { ServiceClient } from "../delivery/missionService";
import { WALLET_CURRENCY } from "../wallet/constants";
import { throwIfSchemaError } from "../wallet/schemaErrors";
import { recordWalletAudit } from "../wallet/walletAudit";

export interface OrderRefundResult {
  refunded: boolean;
  amount: number;
  currency: string;
  reason: string | null;
}

/**
 * Rembourse une commande payée par le solde IBX.
 *
 * Rejouable : si la commande est déjà `refunded`, rien n'est déplacé une seconde
 * fois (même clé d'idempotence, et sortie immédiate).
 */
export async function refundOrderIfPaid(
  supabase: ServiceClient,
  params: { orderId: string; actorId: string | null; reason: string | null },
): Promise<OrderRefundResult> {
  const { data: orderRow, error } = await supabase
    .from("orders")
    .select("id, payment_status, wallet_transaction_id, total_amount, currency")
    .eq("id", params.orderId)
    .maybeSingle();

  throwIfSchemaError(error, "orders");
  assertDbOk(error, "orders");

  const order = orderRow as Record<string, unknown> | null;
  if (!order) throw new HttpError(404, "Commande introuvable.");

  const currency = String(order.currency ?? WALLET_CURRENCY);
  const total = Math.round((Number(order.total_amount) || 0) * 100) / 100;
  const status = String(order.payment_status ?? "");

  /* Déjà remboursée : on renvoie l'état sans rejouer d'écriture. */
  if (status === "refunded") {
    return { refunded: true, amount: total, currency, reason: params.reason };
  }

  /* Rien encaissé (COD, commande non réglée) : il n'y a rien à rendre. */
  if (status !== "paid" || !order.wallet_transaction_id || total <= 0) {
    return { refunded: false, amount: 0, currency, reason: params.reason };
  }

  const { data, error: refundError } = await supabase.rpc("wallet_refund_order", {
    p_order_id: params.orderId,
    p_reason: params.reason,
    p_idempotency_key: `REFUND-${params.orderId}`,
    p_created_by: params.actorId,
  });

  if (refundError) {
    /* Schéma incomplet (migration 113 absente) : la migration est NOMMÉE. */
    throwIfSchemaError(refundError, "wallet_refund_order");

    const message = String(refundError.message ?? "");
    if (/Remboursement impossible/i.test(message)) {
      throw new HttpError(409, message);
    }
    if (/could not find the function|does not exist/i.test(message)) {
      throw new HttpError(503, "Le remboursement n'est pas encore activé sur cette installation.");
    }
    throw new HttpError(500, "Le remboursement a échoué : aucun montant n'a été déplacé.");
  }

  /* `ledger_post` renvoie la transaction ; `null` = rien à inverser. */
  const transaction = (Array.isArray(data) ? data[0] : data) as Record<string, unknown> | null;
  if (!transaction) {
    return { refunded: false, amount: 0, currency, reason: params.reason };
  }

  const { error: updateError } = await supabase
    .from("orders")
    .update({ payment_status: "refunded" })
    .eq("id", params.orderId);

  throwIfSchemaError(updateError, "orders");
  if (updateError) {
    console.warn(`[refund] statut de paiement non mis à jour : ${updateError.message}`);
  }

  await recordWalletAudit(supabase, {
    actorId: params.actorId,
    walletId: null,
    action: "order.refunded",
    entityType: "order",
    entityId: params.orderId,
    details: {
      amount: total,
      currency,
      reason: params.reason,
      transactionId: transaction.id ?? null,
    },
  });

  return { refunded: true, amount: total, currency, reason: params.reason };
}
