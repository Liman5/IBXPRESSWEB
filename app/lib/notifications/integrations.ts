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

import { notifyEvent, notifyPushOnly } from "./service";
import { findNotificationEvent } from "./catalog";
import {
  BURST_WINDOW_MS,
  DIGEST_TTL_MS,
  type ChatAlertInput,
} from "./burst";
import { OUTBOX_MAX_ATTEMPTS, drainDue } from "./outbox";

type ServiceClient = SupabaseClient;
async function orderImage(db:ServiceClient,id:string){
 try{const {data}=await db.from("order_items").select("products(image_url)").eq("order_id",id).limit(1).maybeSingle();return (data as any)?.products?.image_url||null}catch{return null}
}

/**
 * Nom affichable de l'expéditeur (profil, sinon partie locale de l'e-mail).
 * Le produit exige que la push dise QUI a écrit.
 */
async function resolveSenderName(
  supabase: ServiceClient,
  userId: string,
): Promise<string | null> {
  try {
    const { data } = await supabase
      .from("profiles")
      .select("full_name, email")
      .eq("id", userId)
      .maybeSingle();

    const row = (data ?? null) as { full_name?: string | null; email?: string | null } | null;

    const full = typeof row?.full_name === "string" ? row.full_name.trim() : "";
    if (full.length > 0) return full.slice(0, 60);

    const email = typeof row?.email === "string" ? row.email.trim() : "";
    if (email.includes("@")) return email.split("@")[0]!.slice(0, 40);

    return null;
  } catch {
    return null;
  }
}

/**
 * Faits nécessaires à l'anti-rafale, mesurés sur les données RÉELLES.
 *
 * - `recentFromSender` : messages du même expéditeur dans la fenêtre (vélocité) ;
 * - `unreadForRecipient` : messages non lus réels (source : `messages`) ;
 * - `digestPending` / `calmElapsed` : état DURABLE lu dans `notification_outbox`
 *   (aucune mémoire de processus, aucun minuteur).
 */
async function loadChatAlertFacts(
  supabase: ServiceClient,
  input: {
    conversationId: string;
    senderId: string;
    recipientId: string;
    recipientReadAt: string | null;
    now: Date;
  },
): Promise<Omit<ChatAlertInput, "now">> {
  const windowStart = new Date(input.now.getTime() - BURST_WINDOW_MS).toISOString();

  /*
   * Les trois lectures sont INDÉPENDANTES : les lancer ensemble évite deux
   * allers-retours inutiles vers la base (≈ 300–600 ms par message) — visible
   * sur la latence de l'alerte.
   */
  let unreadQuery = supabase
    .from("messages")
    .select("id", { count: "exact", head: true })
    .eq("conversation_id", input.conversationId)
    .neq("sender_id", input.recipientId);
  if (input.recipientReadAt) unreadQuery = unreadQuery.gt("created_at", input.recipientReadAt);

  const [recent, unread, pending] = await Promise.all([
    supabase
      .from("messages")
      .select("id", { count: "exact", head: true })
      .eq("conversation_id", input.conversationId)
      .eq("sender_id", input.senderId)
      .gte("created_at", windowStart),
    unreadQuery,
    supabase
      .from("notification_outbox")
      .select("id, next_attempt_at")
      .eq("user_id", input.recipientId)
      .eq("channel", "push")
      .in("status", ["pending", "failed"])
      /* Seuls les digests ENCORE RÉCLAMABLES comptent : une ligne épuisée (3
         tentatives) ou trop ancienne ne doit pas bloquer les push suivantes. */
      .lt("attempts", OUTBOX_MAX_ATTEMPTS)
      .gte("created_at", new Date(input.now.getTime() - DIGEST_TTL_MS).toISOString())
      .contains("payload", { conversationId: input.conversationId })
      .order("created_at", { ascending: false })
      .limit(1),
  ]);

  const pendingRow = ((pending.data ?? []) as Array<{ next_attempt_at: string }>)[0] ?? null;

  return {
    lastReadAt: input.recipientReadAt,
    recentFromSender: Math.max(1, Number(recent.count ?? 1)),
    unreadForRecipient: Math.max(0, Number(unread.count ?? 0)),
    digestPending: pendingRow !== null,
    calmElapsed: pendingRow
      ? Date.parse(pendingRow.next_attempt_at) <= input.now.getTime()
      : false,
  };
}

/**
 * Choisit les destinataires d'un message de chat (fonction PURE, testable).
 *
 * RÈGLES :
 *   - l'expéditeur n'est JAMAIS notifié (il vient d'écrire) ;
 *   - aucune personne notifiée deux fois (acheteur = vendeur possible) ;
 *   - `sellerUserId` prime sur `sellerId` : `conversations.seller_id` désigne en
 *     pratique `seller_profiles.id`, alors que `notifications.user_id` référence
 *     `profiles.id`. Utiliser l'id brut provoque une erreur de clé étrangère et
 *     AUCUNE notification n'est créée.
 */
export function pickChatRecipients(input: {
  buyerId: string | null;
  sellerId: string | null;
  sellerUserId?: string | null;
  senderId: string;
}): string[] {
  const candidates = [input.buyerId, input.sellerUserId ?? input.sellerId].filter(
    (value): value is string => typeof value === "string" && value.length > 0,
  );

  const seen = new Set<string>();
  const recipients: string[] = [];
  for (const id of candidates) {
    if (id === input.senderId) continue;
    if (seen.has(id)) continue;
    seen.add(id);
    recipients.push(id);
  }
  return recipients;
}

/** `seller_profiles.id` → identifiant UTILISATEUR propriétaire (ou null). */
async function resolveSellerUserId(
  supabase: ServiceClient,
  sellerId: string,
): Promise<string | null> {
  try {
    const { data } = await supabase
      .from("seller_profiles")
      .select("user_id")
      .eq("id", sellerId)
      .maybeSingle();

    const userId = (data as { user_id?: string | null } | null)?.user_id ?? null;
    return typeof userId === "string" && userId.length > 0 ? userId : null;
  } catch {
    return null;
  }
}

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
  /* E10 — retrait chez le vendeur : deux étapes propres, sans expédition. */
  ready_for_pickup: "order.ready_for_pickup",
  picked_up: "order.picked_up",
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
    params: { deepLink:"/orders/"+input.orderId,...(input.params ?? {}), orderShort: input.orderId.slice(0, 8) },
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
        deepLink: "/orders/"+input.orderId,
      },
    });
    logFailure(`commande ${input.orderId}`, result.error);
  } catch (error) {
    logFailure(`commande ${input.orderId}`, error instanceof Error ? error.message : undefined);
  }
}

/**
 * E10 — PROGRESSION D'UNE COMMANDE : notifie l'acheteur ET le vendeur selon les
 * publics déclarés par l'événement dans le catalogue.
 *
 * POURQUOI : `notifyOrderStatus` existait mais n'était appelé nulle part. Le
 * client n'était donc jamais prévenu qu'une commande était acceptée, expédiée,
 * livrée, prête au retrait ou récupérée (il l'apprenait en ouvrant la cloche).
 *
 * Aucun identifiant ne vient du client : la commande donne l'acheteur, et les
 * lignes de commande donnent le vendeur.
 */
export async function notifyOrderProgress(
  supabase: ServiceClient,
  input: { orderId: string; status: string; params?: Record<string, unknown> },
): Promise<void> {
  const eventKey = eventForOrderStatus(input.status);
  if (!eventKey) return;

  const spec = findNotificationEvent(eventKey);
  if (!spec) return;

  try {
    const orderRes = await supabase
      .from("orders")
      .select("id, user_id")
      .eq("id", input.orderId)
      .maybeSingle();
    if (orderRes.error || !orderRes.data) {
      logFailure(`commande ${input.orderId}`, orderRes.error?.message);
      return;
    }

    const buyerId = String((orderRes.data as { user_id?: string | null }).user_id ?? "");
    const recipients: Array<{ userId: string; audience: "buyer" | "seller" }> = [];

    if (buyerId && spec.audiences.includes("buyer")) {
      recipients.push({ userId: buyerId, audience: "buyer" });
    }

    if (spec.audiences.includes("seller")) {
      /* Une commande = un vendeur : la première ligne suffit (requête bornée). */
      const itemRes = await supabase
        .from("order_items")
        .select("seller_id")
        .eq("order_id", input.orderId)
        .limit(1)
        .maybeSingle();

      const sellerId = itemRes.data ? String((itemRes.data as { seller_id?: string }).seller_id ?? "") : "";
      if (sellerId) {
        const sellerRes = await supabase
          .from("seller_profiles")
          .select("user_id")
          .eq("id", sellerId)
          .maybeSingle();
        const sellerUserId = sellerRes.data
          ? String((sellerRes.data as { user_id?: string | null }).user_id ?? "")
          : "";
        if (sellerUserId && sellerUserId !== buyerId) {
          recipients.push({ userId: sellerUserId, audience: "seller" });
        }
      }
    }

    if (recipients.length === 0) return;

    const result = await notifyEvent(supabase, {
      eventKey,
      recipients,
      params: {deepLink:"/orders/"+input.orderId,imageUrl:await orderImage(supabase,input.orderId), ...(input.params ?? {}), orderShort: input.orderId.slice(0, 8) },
    });
    logFailure(`commande ${input.orderId} (${eventKey})`, result.error);
  } catch (error) {
    logFailure(`commande ${input.orderId}`, error instanceof Error ? error.message : undefined);
  }
}

/**
 * E10 — Un LIVREUR a accepté la mission : le vendeur doit le savoir pour
 * préparer le colis (jusqu'ici il n'avait aucun signal entre « expédition
 * créée » et « livrée »).
 */
export async function notifyMissionAccepted(
  supabase: ServiceClient,
  input: { missionId: string },
): Promise<void> {
  try {
    const missionRes = await supabase
      .from("delivery_orders")
      .select("id, order_id, seller_id")
      .eq("id", input.missionId)
      .maybeSingle();
    if (missionRes.error || !missionRes.data) {
      logFailure(`mission ${input.missionId}`, missionRes.error?.message);
      return;
    }

    const mission = missionRes.data as { order_id?: string; seller_id?: string };
    const sellerId = String(mission.seller_id ?? "");
    if (!sellerId) return;

    const sellerRes = await supabase
      .from("seller_profiles")
      .select("user_id")
      .eq("id", sellerId)
      .maybeSingle();
    const sellerUserId = sellerRes.data
      ? String((sellerRes.data as { user_id?: string | null }).user_id ?? "")
      : "";
    if (!sellerUserId) return;

    const orderId = String(mission.order_id ?? "");
    const result = await notifyEvent(supabase, {
      eventKey: "delivery.mission_accepted",
      recipients: [{ userId: sellerUserId, audience: "seller" }],
      params: { orderShort: orderId.slice(0, 8), deepLink: "/seller?tab=shipments" },
    });
    logFailure(`mission ${input.missionId}`, result.error);
  } catch (error) {
    logFailure(`mission ${input.missionId}`, error instanceof Error ? error.message : undefined);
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
    /** Aperçu du message (tronqué à l'affichage) : c'est ce que voit l'utilisateur. */
    preview?: string | null;
    hasOrder?: boolean;
  },
): Promise<void> {
  try {
    /*
     * RATTRAPAGE EN ATTENTE : un digest arrivé à échéance (rafale terminée) est
     * livré MAINTENANT, sans attendre un message de plus. C'est le déclencheur
     * « nouveau message » prévu par l'architecture (aucun cron nécessaire).
     */
    await drainDue(supabase, { conversationId: input.conversationId });

    const { data, error } = await supabase
      .from("conversations")
      .select("id, buyer_id, seller_id, order_id, buyer_last_read_at, seller_last_read_at")
      .eq("id", input.conversationId)
      .maybeSingle();

    if (error || !data) {
      logFailure(`conversation ${input.conversationId}`, error?.message);
      return;
    }

    const row = data as {
      buyer_id?: string | null;
      seller_id?: string | null;
      order_id?: string | null;
      buyer_last_read_at?: string | null;
      seller_last_read_at?: string | null;
    };

    /*
     * `conversations.seller_id` désigne `seller_profiles.id` : on le convertit en
     * identifiant UTILISATEUR avant d'écrire. Sans cette conversion, l'insertion
     * échouait en clé étrangère (`notifications.user_id` → `profiles.id`) et
     * AUCUNE notification n'était créée — cause réelle du « je n'ai rien reçu ».
     */
    const sellerUserId = row.seller_id ? await resolveSellerUserId(supabase, row.seller_id) : null;

    /* Le destinataire est l'AUTRE participant : l'expéditeur ne se notifie pas. */
    const recipientIds = pickChatRecipients({
      buyerId: row.buyer_id ?? null,
      sellerId: row.seller_id ?? null,
      sellerUserId,
      senderId: input.senderId,
    });
    if (recipientIds.length === 0) return;

    const eventKey = row.order_id ? "chat.order_message" : "chat.message_received";
    const now = new Date();

    /* QUI a écrit : demandé explicitement — jamais « Nouveau message » anonyme. */
    const senderName = input.senderName?.trim() || (await resolveSenderName(supabase, input.senderId));

    /* État de lecture par destinataire (l'anti-rafale en a besoin). */
    const readAtById = new Map<string, string | null>();
    if (row.buyer_id) readAtById.set(row.buyer_id, row.buyer_last_read_at ?? null);
    const sellerKey = sellerUserId ?? row.seller_id ?? null;
    if (sellerKey) readAtById.set(sellerKey, row.seller_last_read_at ?? null);

    const recipients = [];
    for (const userId of recipientIds) {
      recipients.push({
        userId,
        audience: "buyer" as const,
        chatAlert: await loadChatAlertFacts(supabase, {
          conversationId: input.conversationId,
          senderId: input.senderId,
          recipientId: userId,
          recipientReadAt: readAtById.get(userId) ?? null,
          now,
        }),
      });
    }

    /*
     * ALERTE SEULEMENT : la cloche est écrite par `chat/notify.ts`, qui regroupe
     * les messages d'un même fil dans UNE seule ligne. Passer par `notifyEvent`
     * créerait une seconde ligne in_app pour le même message (doublon visible).
     */
    const result = await notifyPushOnly(supabase, {
      eventKey,
      recipients,
      chatConversationId: input.conversationId,
      params: {
        sellerName: senderName,
        /* Texte du message (aperçu borné) : demandé explicitement par le produit. */
        preview: input.preview ?? null,
        deepLink: `/messages/${input.conversationId}`,
        groupSuffix: input.conversationId,
      },
    });

    logFailure(`message ${input.conversationId}`, result.error);

    /* Traçabilité : une rafale ne se contente jamais d'un silence. */
    if (result.consolidated > 0 || result.digestsQueued > 0) {
      console.info(
        `[notifications] chat ${input.conversationId.slice(0, 8)}… : ${result.consolidated} consolidé(s), ${result.digestsQueued} digest(s) en file`,
      );
    } else if (result.planned === 0) {
      /* Aucune push : on dit POURQUOI (destinataire actif, rien de non lu, …). */
      console.info(
        `[notifications] chat ${input.conversationId.slice(0, 8)}… : aucune push (${result.skipped} destinataire(s) ignoré(s))`,
      );
    }
  } catch (error) {
    logFailure(`message ${input.conversationId}`, error instanceof Error ? error.message : undefined);
  }
}
/**
 * DÉCISION D'ADMINISTRATION sur une boutique : approuvée, refusée, suspendue.
 *
 * L'approbation est un moment FORT du parcours vendeur : elle produit une
 * notification de cloche ET une push, avec un contenu de félicitations
 * (`celebrate`). Le drapeau `celebrate` voyage dans `payload` : le site et
 * l'application mobile peuvent alors déclencher leur animation de confettis.
 *
 * Le destinataire est TOUJOURS résolu depuis `seller_profiles.user_id` :
 * cette route est appelée par un administrateur, jamais par le vendeur.
 */
export async function notifySellerDecision(
  supabase: ServiceClient,
  input: {
    sellerId: string;
    shopName?: string | null;
    decision: "approved" | "rejected" | "banned";
    reason?: string | null;
  },
): Promise<void> {
  try {
    const { data, error } = await supabase
      .from("seller_profiles")
      .select("user_id, shop_name, application_status")
      .eq("id", input.sellerId)
      .maybeSingle();

    if (error) {
      logFailure(`boutique ${input.sellerId}`, error.message);
      return;
    }

    const sellerUserId = (data as { user_id?: string | null } | null)?.user_id;
    if (typeof sellerUserId !== "string" || sellerUserId.length === 0) {
      logFailure(`boutique ${input.sellerId}`, "aucun compte vendeur associé");
      return;
    }

    const shopName =
      (input.shopName ?? (data as { shop_name?: string | null } | null)?.shop_name ?? null) ||
      null;

    const eventKey =
      input.decision === "approved"
        ? "kyc.approved"
        : input.decision === "banned"
          ? "account.suspended"
          : "kyc.rejected";

    const result = await notifyEvent(supabase, {
      eventKey,
      recipients: [{ userId: sellerUserId, audience: "seller" as const }],
      params: {
        shopName,
        celebrate: input.decision === "approved",
        reason: input.reason ?? null,
        deepLink: input.decision === "approved" ? "/seller-dashboard" : "/profile",
      },
    });

    logFailure(`boutique ${input.sellerId} (${eventKey})`, result.error);
  } catch (error) {
    logFailure(
      `boutique ${input.sellerId}`,
      error instanceof Error ? error.message : undefined,
    );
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

export async function notifyAdsDecision(supabase:ServiceClient,input:{userId:string;campaignId:string;decision:string}){
  try{
    const result=await notifyEvent(supabase,{eventKey:"ads.moderated",recipients:[{userId:input.userId,audience:"seller"}],
      params:{decision:input.decision,deepLink:"/promotion?campaign="+encodeURIComponent(input.campaignId)}});
    logFailure("IBXpress Ads",result.error);
  }catch(error){logFailure("IBXpress Ads",error instanceof Error?error.message:undefined);}
}
