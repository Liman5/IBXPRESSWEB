/**
 * IBXpress – Annulation d'une commande (SERVEUR UNIQUEMENT).
 *
 * L'annulation elle-même (statut + stock rendu) est faite par la fonction SQL
 * `public.cancel_order` (migration 54) : atomique, idempotente et autorisée
 * côté base. Ce module s'occupe du reste :
 * * laisser une TRACE visible dans la conversation (message système) ;
 * * prévenir l'acheteur (notification réelle).
 *
 * Rien ici ne supprime de données : une commande annulée reste consultable.
 */

import { HttpError } from "../http";
import type { ServiceClient } from "../delivery/missionService";
import { notifyChat } from "../chat/notify";
import { notifyUser } from "../notifications/service";
import { formatOrderReference } from "./orderReference";
import { refundOrderIfPaid, type OrderRefundResult } from "./orderRefundService";

const UUID_RE = /^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$/;

export interface CancelOrderResult {
  orderId: string;
  status: "cancelled";
  restoredItems: number;
  /** Remboursement (produit + livraison) effectué sur le portefeuille client. */
  refund: { refunded: boolean; amount: number; currency: string } | null;
  /** Remboursement demandé mais refusé (fonds déjà versés…) : à traiter. */
  refundError: string | null;
}

function describeCancelError(message: string): { status: number; message: string } {
  if (/COMMANDE_LIVREE/i.test(message)) {
    return {
      status: 409,
      message: "Cette commande est déjà livrée : elle ne peut plus être annulée.",
    };
  }
  if (/LIVRAISON_EN_COURS/i.test(message)) {
    return {
      status: 409,
      message:
        "Une expédition est en cours sur cette commande : réglez la livraison avant de l'annuler.",
    };
  }
  if (/COMMANDE_INTERDITE/i.test(message)) {
    return { status: 403, message: "Seul le vendeur concerné peut annuler cette commande." };
  }
  if (/COMMANDE_INTROUVABLE/i.test(message)) {
    return { status: 404, message: "Commande introuvable." };
  }
  if (/COMMANDE_INVALIDE/i.test(message)) {
    return { status: 400, message: "Commande invalide." };
  }
  if (/cancel_order|does not exist|schema cache/i.test(message)) {
    return {
      status: 503,
      message: "L'annulation de commande n'est pas encore activée .",
    };
  }
  return { status: 500, message: `Annulation impossible : ${message}` };
}

/**
 * Annule une commande et prévient l'acheteur dans la conversation liée.
 * Le motif est conservé dans la note de la commande.
 */
export async function cancelOrder(
  supabase: ServiceClient,
  orderId: string,
  userId: string,
  reason: string | null,
): Promise<CancelOrderResult> {
  if (!UUID_RE.test(orderId)) throw new HttpError(400, "Identifiant de commande invalide.");

  const { data, error } = await supabase.rpc("cancel_order", {
    p_order_id: orderId,
    p_actor_id: userId,
    p_reason: reason && reason.trim().length > 0 ? reason.trim().slice(0, 300) : null,
  });

  if (error) {
    const described = describeCancelError(error.message ?? "");
    throw new HttpError(described.status, described.message);
  }

  const row = Array.isArray(data) ? (data[0] as Record<string, unknown> | undefined) : undefined;
  const restoredItems = Number(row?.restored_items ?? 0);

  const reference = formatOrderReference(orderId);

  /**
   * REMBOURSEMENT — on ne rend que ce qui a réellement été encaissé.
   *
   * L'annulation (statut + stock) est déjà faite : un échec de remboursement ne
   * doit donc pas la cacher, mais il doit être DIT (fonds déjà versés au
   * vendeur → un humain doit trancher). Le remboursement est idempotent.
   */
  const { data: orderRow } = await supabase
    .from("orders")
    .select("user_id")
    .eq("id", orderId)
    .maybeSingle();

  const buyerId = orderRow?.user_id ? String(orderRow.user_id) : null;

  let refund: OrderRefundResult | null = null;
  let refundFailure: string | null = null;

  try {
    refund = await refundOrderIfPaid(supabase, {
      orderId,
      actorId: userId,
      reason: reason && reason.trim().length > 0 ? reason.trim().slice(0, 300) : null,
    });
  } catch (error) {
    refundFailure = error instanceof Error ? error.message : "Remboursement impossible.";
    console.error(`[orders] remboursement de ${orderId} non effectué :`, refundFailure);
  }

  const refundSentence = refund?.refunded
    ? ` Le montant payé (${refund.amount.toLocaleString("fr-FR")} ${refund.currency}) a été remboursé sur le portefeuille du client.`
    : refundFailure
      ? ` Remboursement à reprendre : ${refundFailure}`
      : " Aucun montant n'avait été encaissé en ligne : aucun remboursement n'est nécessaire.";

  // Trace dans les conversations liées à cette commande (aujourd'hui : celle du
  // client qui a négocié la vente, s'il y en a une).
  const { data: conversations } = await supabase
    .from("conversations")
    .select("id, buyer_id, seller_id")
    .eq("order_id", orderId);

  for (const conversation of (conversations ?? []) as Record<string, unknown>[]) {
    const conversationId = String(conversation.id);

    const { error: messageError } = await supabase.from("messages").insert({
      conversation_id: conversationId,
      sender_id: null,
      sender_role: "system",
      type: "system",
      body:
        reason && reason.trim().length > 0
          ? `Le vendeur a annulé la commande ${reference} — motif : ${reason.trim()}.${refundSentence}`
          : `Le vendeur a annulé la commande ${reference}.${refundSentence}`,
      metadata: { order: { order_id: orderId, reference }, status: "cancelled" },
    });

    if (messageError) {
      console.warn(`[orders] message d'annulation non écrit : ${messageError.message}`);
      continue;
    }

    if (conversation.buyer_id) {
      await notifyChat(supabase, {
        userId: String(conversation.buyer_id),
        audience: "buyer",
        type: "chat_order",
        title: "Commande annulée",
        body: `La commande ${reference} a été annulée par le vendeur.${refundSentence}`,
        conversationId,
        orderId,
      });
    }
  }

  /*
   * NOTIFICATION DE REMBOURSEMENT (cloche + push) : uniquement si un montant a
   * réellement été rendu. L'événement `payment.refunded` existe déjà et vise
   * l'acheteur (critique, 365 jours de rétention).
   */
  if (buyerId && refund?.refunded) {
    await notifyUser(supabase, {
      eventKey: "payment.refunded",
      userId: buyerId,
      audience: "buyer",
      params: {
        orderShort: orderId.slice(0, 8),
        amount: refund.amount,
        currency: refund.currency,
        reason: reason && reason.trim().length > 0 ? reason.trim() : "",
      },
    });
  }

  return {
    orderId,
    status: "cancelled",
    restoredItems,
    refund: refund?.refunded
      ? { refunded: true, amount: refund.amount, currency: refund.currency }
      : null,
    refundError: refundFailure,
  };
}
