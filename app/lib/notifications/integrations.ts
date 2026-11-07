/**
 * IBXpress – Notifications : branchements métier (P2).
 *
 * Une seule porte : les routes appellent ces fonctions, jamais `notifyEvent`
 * directement avec des identifiants issus du client. Chaque fonction :
 *   - vérifie l'existence des lignes concernées ;
 *   - ne notifie JAMAIS l'auteur de l'action ;
 *   - est « best-effort » : un échec est journalisé, jamais propagé.
 */

import type { SupabaseClient } from "@supabase/supabase-js";

import { notifyEvent } from "./service";

type ServiceClient = SupabaseClient;

function logFailure(context: string, error?: string): void {
  if (!error) return;
  console.error(`[notifications] ${context} : ${error}`);
}

/** Statuts de commande → événements de notification (clés STABLES). */
export const ORDER_STATUS_EVENTS: Record<string, string> = {
  accepted: "order.accepted",
  confirmed: "order.accepted",
  rejected: "order.rejected",
  refused: "order.rejected",
  cancelled: "order.cancelled",
  canceled: "order.cancelled",
  ready: "order.ready",
  shipped: "order.shipped",
  in_transit: "order.in_transit",
  delivering: "order.in_transit",
  delivered: "order.delivered",
  refunded: "payment.refunded",
  paid: "payment.completed",
  dispute: "order.dispute_opened",
};

/** Événement correspondant à un statut, ou `null` si aucun. */
export function eventForOrderStatus(status: string): string | null {
  const key = String(status ?? "").trim().toLowerCase();
  return ORDER_STATUS_EVENTS[key] ?? null;
}

/**
 * Notifie le SUIVI d'une commande (statut modifié).
 * Le destinataire est l'acheteur (ou le vendeur pour `order.created`).
 */
export async function notifyOrderStatus(
  supabase: ServiceClient,
  input: {
    orderId: string;
    status: string;
    buyerId?: string | null;
    sellerUserId?: string | null;
    params?: Record<string, unknown>;
  },
): Promise<void> {
  const eventKey = eventForOrderStatus(input.status);
  if (!eventKey) return;

  const recipients: Array<{ userId: string; audience: "buyer" | "seller" }> = [];
  if (input.buyerId) recipients.push({ userId: input.buyerId, audience: "buyer" });
  if (input.sellerUserId) recipients.push({ userId: input.sellerUserId, audience: "seller" });
  if (recipients.length === 0) return;

  const result = await notifyEvent(supabase, {
    eventKey,
    recipients,
    params: { ...(input.params ?? {}), orderShort: input.orderId.slice(0, 8) },
  });
  logFailure(`commande ${input.orderId} (${eventKey})`, result.error);
}

/**
 * Notifie le VENDEUR d'une nouvelle commande.
 * Le vendeur est retrouvé depuis `seller_profiles` (jamais depuis le client).
 */
export async function notifyOrderCreated(
  supabase: ServiceClient,
  input: { orderId: string; sellerId: string; buyerId?: string | null },
): Promise<void> {
  if (!input.sellerId) return;

  try {
    const { data, error } = await supabase
      .from("seller_profiles")
      .select("user_id")
      .eq("id", input.sellerId)
      .maybeSingle();

    if (error || !data) {
      logFailure(`vendeur ${input.sellerId}`, error?.message);
      return;
    }

    const sellerUserId = (data as { user_id?: string | null }).user_id;
    if (!sellerUserId || sellerUserId === input.buyerId) return;

    const result = await notifyEvent(supabase, {
      eventKey: "order.created",
      recipients: [{ userId: sellerUserId, audience: "seller" as const }],
      params: {
        orderShort: input.orderId.slice(0, 8),
        deepLink: "/orders",
      },
    });
    logFailure(`commande ${input.orderId}`, result.error);
  } catch (error) {
    logFailure(`commande ${input.orderId}`, error instanceof Error ? error.message : undefined);
  }
}

/**
 * Notifie un NOUVEAU MESSAGE au destinataire (jamais à l'expéditeur).
 * Aucun contenu de message n'est transmis : uniquement l'expéditeur.
 */
export async function notifyChatMessage(
  supabase: ServiceClient,
  input: {
    conversationId: string;
    senderId: string;
    senderName?: string | null;
    hasOrder?: boolean;
  },
): Promise<void> {
  try {
    const { data, error } = await supabase
      .from("conversations")
      .select("id, buyer_id, seller_id, order_id")
      .eq("id", input.conversationId)
      .maybeSingle();

    if (error || !data) {
      logFailure(`conversation ${input.conversationId}`, error?.message);
      return;
    }

    const row = data as { buyer_id?: string | null; seller_id?: string | null; order_id?: string | null };
    const candidates = [row.buyer_id, row.seller_id].filter(
      (value): value is string => typeof value === "string" && value.length > 0,
    );
    /* Le destinataire est l'AUTRE participant : l'expéditeur ne se notifie pas. */
    const recipientIds = candidates.filter((id) => id !== input.senderId);
    if (recipientIds.length === 0) return;

    const eventKey = row.order_id ? "chat.order_message" : "chat.message_received";

    const result = await notifyEvent(supabase, {
      eventKey,
      recipients: recipientIds.map((userId) => ({
        userId,
        audience: "buyer" as const,
      })),
      params: {
        sellerName: input.senderName ?? null,
        deepLink: `/messages/${input.conversationId}`,
        groupSuffix: input.conversationId,
      },
    });
    logFailure(`message ${input.conversationId}`, result.error);
  } catch (error) {
    logFailure(`message ${input.conversationId}`, error instanceof Error ? error.message : undefined);
  }
}

/** Notifie les abonnés qu'un vendeur est en direct (plafonné). */
export async function notifyLiveStarted(
  supabase: ServiceClient,
  input: { sellerId: string; shopName: string; liveId: string },
): Promise<void> {
  try {
    const { data, error } = await supabase
      .from("seller_follows")
      .select("user_id")
      .eq("seller_id", input.sellerId)
      .limit(200);

    if (error) {
      logFailure(`abonnés du vendeur ${input.sellerId}`, error.message);
      return;
    }

    const recipients = ((data ?? []) as Array<{ user_id: string }>)
      .map((row) => row.user_id)
      .filter((value): value is string => typeof value === "string" && value.length > 0);

    if (recipients.length === 0) return;

    const result = await notifyEvent(supabase, {
      eventKey: "live.started",
      recipients: recipients.map((userId) => ({ userId, audience: "buyer" as const })),
      params: {
        sellerName: input.shopName,
        deepLink: `/live/${input.liveId}`,
      },
    });
    logFailure(`live ${input.liveId}`, result.error);
  } catch (error) {
    logFailure(`live ${input.liveId}`, error instanceof Error ? error.message : undefined);
  }
}
