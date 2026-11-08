/**
 * IBXpress – Notifications : boîte d'attente des envois différés (serveur).
 *
 * POURQUOI CE MODULE : la consolidation d'une rafale de chat ne peut pas être
 * programmée par un `setTimeout` (une fonction Vercel est gelée après la
 * réponse). L'état vit donc en BASE, dans `notification_outbox` (table de la
 * migration 99, jusqu'ici inutilisée par l'écrivain).
 *
 * GARANTIES
 *   1. IDEMPOTENCE : une seule ligne en attente par (utilisateur, conversation) ;
 *      un nouvel appel repousse l'échéance au lieu d'empiler.
 *   2. RÉCLAMATION ATOMIQUE : `UPDATE … WHERE id=? AND status=? RETURNING id`
 *      ⇒ deux déclencheurs simultanés ne peuvent pas envoyer deux fois.
 *   3. TENTATIVES LIMITÉES : 3 maximum, avec attente croissante.
 *   4. AUCUNE DÉCISION MUETTE : chaque annulation porte un motif lisible.
 *   5. Un digest périmé est ANNULÉ, jamais envoyé en retard.
 *
 * HORS PÉRIMÈTRE : aucune horloge, aucun cron dédié (Vercel Hobby = 1 cron/jour).
 * Le drain est déclenché par l'activité réelle (nouveau message, ouverture de la
 * cloche) et, en filet, par la maintenance quotidienne existante.
 */

import type { SupabaseClient } from "@supabase/supabase-js";

import { dispatchChannel } from "../delivery/channels";
import { NOTIFICATION_CHANNELS } from "../delivery/notificationPolicy";
import { buildGroupedCopy } from "./grouping";
import { loadQuietHoursSettingsForUser } from "./preferences";
import { isQuietHours, quietHoursResumeAt } from "./quietHours";
import { DIGEST_TTL_MS } from "./burst";

type ServiceClient = SupabaseClient;

/** Tentatives maximales avant abandon définitif (motif conservé). */
export const OUTBOX_MAX_ATTEMPTS = 3;

/** Clé de regroupement d'un digest de conversation. */
export function chatDigestKey(conversationId: string): string {
  return `chat_digest:${conversationId}`;
}

export interface ChatDigestPayload {
  kind: "chat_digest";
  groupKey: string;
  conversationId: string;
  eventKey: string;
  notificationId?: string | null;
  senderName?: string | null;
  deepLink?: string | null;
  groupCount: number;
  expireAt: string;
  /** Dernière décision connue (traçabilité). */
  decision?: string;
}

export interface OutboxRow {
  id: string;
  user_id: string;
  status: string;
  attempts: number;
  next_attempt_at: string;
  payload: Partial<ChatDigestPayload>;
  created_at: string;
}

export interface DrainResult {
  claimed: number;
  sent: number;
  cancelled: number;
  retried: number;
  deferred: number;
}

function text(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

/**
 * Met un digest de conversation en file (ou repousse celui qui existe).
 * IDEMPOTENT : une seule ligne en attente par utilisateur et par fil.
 */
export async function enqueueChatDigest(
  supabase: ServiceClient,
  input: {
    userId: string;
    conversationId: string;
    groupCount: number;
    eventKey: string;
    notificationId?: string | null;
    senderName?: string | null;
    deepLink?: string | null;
    nextAttemptAt: string;
    expireAt: string;
    decision?: string;
    now?: Date;
  },
): Promise<{ queued: boolean; id: string | null }> {
  const now = input.now ?? new Date();
  const groupKey = chatDigestKey(input.conversationId);

  const payload: ChatDigestPayload = {
    kind: "chat_digest",
    groupKey,
    conversationId: input.conversationId,
    eventKey: input.eventKey,
    notificationId: input.notificationId ?? null,
    senderName: input.senderName ?? null,
    deepLink: input.deepLink ?? `/messages/${input.conversationId}`,
    groupCount: Math.max(1, Math.trunc(input.groupCount)),
    expireAt: input.expireAt,
    decision: input.decision ?? "burst",
  };

  try {
    const { data } = await supabase
      .from("notification_outbox")
      .select("id")
      .eq("user_id", input.userId)
      .eq("channel", "push")
      .in("status", ["pending", "failed"])
      .contains("payload", { groupKey })
      .order("created_at", { ascending: false })
      .limit(1);

    const existing = ((data ?? []) as Array<{ id: string }>)[0];

    if (existing?.id) {
      /* Rafale toujours en cours : on repousse l'échéance et on met à jour le
         compte RÉEL (jamais un incrément aveugle). */
      await supabase
        .from("notification_outbox")
        .update({
          status: "pending",
          next_attempt_at: input.nextAttemptAt,
          payload,
          updated_at: now.toISOString(),
        })
        .eq("id", existing.id);

      return { queued: true, id: existing.id };
    }

    const { data: inserted, error } = await supabase
      .from("notification_outbox")
      .insert({
        notification_id: input.notificationId ?? null,
        user_id: input.userId,
        channel: NOTIFICATION_CHANNELS.PUSH,
        status: "pending",
        next_attempt_at: input.nextAttemptAt,
        payload,
      })
      .select("id");

    if (error) {
      console.warn(`[notifications] digest non mis en file : ${error.message}`);
      return { queued: false, id: null };
    }

    return { queued: true, id: ((inserted ?? []) as Array<{ id: string }>)[0]?.id ?? null };
  } catch (error) {
    console.warn(
      `[notifications] digest non mis en file : ${error instanceof Error ? error.message : "erreur inconnue"}`,
    );
    return { queued: false, id: null };
  }
}

/** Réclame ATOMIQUEMENT les digests échus (au plus `limit`). */
export async function claimDue(
  supabase: ServiceClient,
  options: { userId?: string | null; conversationId?: string | null; now?: Date; limit?: number } = {},
): Promise<OutboxRow[]> {
  const now = options.now ?? new Date();
  const limit = Math.min(Math.max(Math.trunc(options.limit ?? 20), 1), 100);

  let query = supabase
    .from("notification_outbox")
    .select("id, user_id, status, attempts, next_attempt_at, payload, created_at")
    .eq("channel", NOTIFICATION_CHANNELS.PUSH)
    .in("status", ["pending", "failed"])
    .lt("attempts", OUTBOX_MAX_ATTEMPTS)
    .lte("next_attempt_at", now.toISOString())
    .order("next_attempt_at", { ascending: true })
    .limit(limit);

  if (options.userId) query = query.eq("user_id", options.userId);
  if (options.conversationId) {
    query = query.contains("payload", { conversationId: options.conversationId });
  }

  const { data, error } = await query;
  if (error) {
    console.warn(`[notifications] outbox illisible : ${error.message}`);
    return [];
  }

  const claimed: OutboxRow[] = [];

  for (const row of (data ?? []) as OutboxRow[]) {
    /*
     * RÉCLAMATION : la mise à jour n'est acceptée que si la ligne est encore
     * dans l'état lu. Deux déclencheurs simultanés (nouveau message + ouverture
     * de la cloche) ne peuvent donc pas envoyer deux fois le même digest.
     */
    const { data: won } = await supabase
      .from("notification_outbox")
      .update({ status: "sending", updated_at: now.toISOString() })
      .eq("id", row.id)
      .eq("status", row.status)
      .select("id");

    if (((won ?? []) as Array<{ id: string }>).length === 1) {
      claimed.push({ ...row, status: "sending" });
    }
  }

  return claimed;
}

/** Marque un digest comme réellement remis à Expo (ticket obtenu). */
export async function markDigestSent(
  supabase: ServiceClient,
  input: { id: string; attempts: number; providerReference: string | null; now?: Date },
): Promise<void> {
  const now = input.now ?? new Date();

  try {
    const { data } = await supabase
      .from("notification_outbox")
      .select("payload")
      .eq("id", input.id)
      .maybeSingle();

    const payload = ((data ?? {}) as { payload?: Record<string, unknown> }).payload ?? {};

    await supabase
      .from("notification_outbox")
      .update({
        status: "sent",
        attempts: input.attempts,
        last_error: null,
        payload: {
          ...payload,
          providerReference: input.providerReference ?? null,
          sentAt: now.toISOString(),
        },
        updated_at: now.toISOString(),
      })
      .eq("id", input.id);
  } catch {
    /* Le statut sera repris au prochain drain : jamais bloquant. */
  }
}

/** Échec d'envoi : nouvelle tentative (attente croissante) ou abandon définitif. */
export async function markDigestFailed(
  supabase: ServiceClient,
  input: { id: string; attempts: number; reason: string | null; now?: Date },
): Promise<"retry" | "abandoned"> {
  const now = input.now ?? new Date();
  const plan = retryPlan(input.attempts, now);

  await supabase
    .from("notification_outbox")
    .update({
      status: plan.abandoned ? "failed" : "pending",
      attempts: input.attempts + 1,
      last_error: input.reason,
      next_attempt_at: plan.nextAttemptAt,
      updated_at: now.toISOString(),
    })
    .eq("id", input.id);

  return plan.abandoned ? "abandoned" : "retry";
}

/**
 * Plan de nouvelle tentative (PUR, testable) : abandon au-delà de
 * `OUTBOX_MAX_ATTEMPTS`, attente exponentielle plafonnée à 15 min.
 */
export function retryPlan(
  attempts: number,
  now: Date = new Date(),
): { abandoned: boolean; nextAttemptAt: string } {
  const next = attempts + 1;
  const abandoned = next >= OUTBOX_MAX_ATTEMPTS;
  const delayMs = Math.min(2 ** next * 60_000, 15 * 60_000);
  return { abandoned, nextAttemptAt: new Date(now.getTime() + delayMs).toISOString() };
}

/** Annule une ligne avec un MOTIF lisible (jamais une disparition silencieuse). */
export async function cancelDigest(
  supabase: ServiceClient,
  input: { id: string; reason: string; now?: Date },
): Promise<void> {
  const now = input.now ?? new Date();

  await supabase
    .from("notification_outbox")
    .update({ status: "cancelled", last_error: input.reason, updated_at: now.toISOString() })
    .eq("id", input.id);
}

/** Annule tous les digests en attente d'un utilisateur ou d'un fil. */
export async function cancelDue(
  supabase: ServiceClient,
  options: { userId?: string | null; conversationId?: string | null; reason: string; now?: Date },
): Promise<number> {
  const now = options.now ?? new Date();

  let query = supabase
    .from("notification_outbox")
    .update({
      status: "cancelled",
      last_error: options.reason,
      updated_at: now.toISOString(),
    })
    .eq("channel", NOTIFICATION_CHANNELS.PUSH)
    .in("status", ["pending", "failed"]);

  if (options.userId) query = query.eq("user_id", options.userId);
  if (options.conversationId) {
    query = query.contains("payload", { conversationId: options.conversationId });
  }

  const { data, error } = await query.select("id");
  if (error) return 0;
  return (data ?? []).length;
}

/** Filet de sécurité (cron quotidien) : clôt les digests trop anciens. */
export async function expireStale(
  supabase: ServiceClient,
  now: Date = new Date(),
): Promise<number> {
  const cutoff = new Date(now.getTime() - DIGEST_TTL_MS).toISOString();

  const { data, error } = await supabase
    .from("notification_outbox")
    .update({ status: "cancelled", last_error: "expired", updated_at: now.toISOString() })
    .eq("channel", NOTIFICATION_CHANNELS.PUSH)
    .in("status", ["pending", "failed"])
    .lt("created_at", cutoff)
    .select("id");

  if (error) return 0;
  return (data ?? []).length;
}

/**
 * Compte RÉEL des non-lus d'un destinataire dans un fil (source : `messages`).
 *
 * Utilisé au moment d'envoyer un digest : c'est la seule mesure qui ne peut pas
 * mentir, et elle remplace l'ancienne vérification sur la cloche (qui n'existe
 * plus pour le chat — règle métier).
 */
export async function countUnreadForDigest(
  supabase: ServiceClient,
  input: { conversationId: string; recipientId: string },
): Promise<number> {
  try {
    const { data: conv } = await supabase
      .from("conversations")
      .select("buyer_id, seller_id, buyer_last_read_at, seller_last_read_at")
      .eq("id", input.conversationId)
      .maybeSingle();

    const row = (conv ?? null) as {
      buyer_id?: string | null;
      seller_id?: string | null;
      buyer_last_read_at?: string | null;
      seller_last_read_at?: string | null;
    } | null;

    if (!row) return 0;

    let readAt: string | null = null;

    if (row.buyer_id === input.recipientId) {
      readAt = row.buyer_last_read_at ?? null;
    } else if (row.seller_id === input.recipientId) {
      readAt = row.seller_last_read_at ?? null;
    } else if (row.seller_id) {
      /* Le destinataire est peut-être le PROPRIÉTAIRE du profil vendeur. */
      const { data: seller } = await supabase
        .from("seller_profiles")
        .select("user_id")
        .eq("id", row.seller_id)
        .maybeSingle();

      const sellerUserId = (seller as { user_id?: string | null } | null)?.user_id ?? null;
      if (sellerUserId === input.recipientId) readAt = row.seller_last_read_at ?? null;
    }

    let query = supabase
      .from("messages")
      .select("id", { count: "exact", head: true })
      .eq("conversation_id", input.conversationId)
      .neq("sender_id", input.recipientId);

    if (readAt) query = query.gt("created_at", readAt);

    const { count, error } = await query;
    /* En cas de doute, on PRÉFÈRE alerter plutôt que de rester muet. */
    if (error) return 1;
    return Math.max(0, count ?? 0);
  } catch {
    return 1;
  }
}

/**
 * Traite les digests échus : envoie, annule (déjà lu, périmé) ou reporte
 * (plage de silence). C'est LE point d'entrée des déclencheurs Hobby :
 *   - nouveau message dans le fil → `drainDue({ conversationId })` ;
 *   - ouverture de la cloche → `cancelDue(userId, "opened_in_app")` (pas de drain) ;
 *   - maintenance quotidienne → `expireStale()`.
 */
export async function drainDue(
  supabase: ServiceClient,
  options: { userId?: string | null; conversationId?: string | null; now?: Date; limit?: number } = {},
): Promise<DrainResult> {
  const now = options.now ?? new Date();
  const result: DrainResult = { claimed: 0, sent: 0, cancelled: 0, retried: 0, deferred: 0 };

  const rows = await claimDue(supabase, { ...options, now });
  result.claimed = rows.length;

  for (const row of rows) {
    const payload = row.payload ?? {};
    const expireAt = text(payload.expireAt);
    const conversationId = text(payload.conversationId);
    const eventKey = text(payload.eventKey) || "chat.order_message";
    const senderName = text(payload.senderName);
    const deepLink = text(payload.deepLink) || null;
    let groupCount = Math.max(1, Math.trunc(Number(payload.groupCount ?? 1)));

    /* 1) Périmé : annulé avec motif (jamais une alerte en retard). */
    if (expireAt.length > 0 && Date.parse(expireAt) <= now.getTime()) {
      await cancelDigest(supabase, { id: row.id, reason: "expired", now });
      result.cancelled += 1;
      continue;
    }

    /*
     * 2) RIEN DE NON LU ? (mesure sur `messages`, jamais sur la cloche)
     *
     * CORRECTION DU BUG « une seule push puis plus rien » : l'ancienne
     * vérification s'appuyait sur une ligne de cloche qui n'existe plus pour le
     * chat → elle concluait « déjà lu » et ANNULAIT systématiquement le digest,
     * donc plus aucune push n'était émise.
     */
    if (conversationId.length === 0) {
      await cancelDigest(supabase, { id: row.id, reason: "no_conversation", now });
      result.cancelled += 1;
      continue;
    }

    const unread = await countUnreadForDigest(supabase, {
      conversationId,
      recipientId: row.user_id,
    });

    if (unread <= 0) {
      await cancelDigest(supabase, { id: row.id, reason: "nothing_unread", now });
      result.cancelled += 1;
      continue;
    }

    /* Compte FRAIS : la push annonce exactement ce qui reste à lire. */
    groupCount = unread;

    /* 3) Plage de silence : reporté à la fin de la plage, rien n'est perdu. */
    const quiet = await loadQuietHoursSettingsForUser(supabase, row.user_id);
    if (isQuietHours(now, quiet.settings)) {
      const resumeAt = quietHoursResumeAt(now, quiet.settings);
      const nextAttempt = (resumeAt ?? new Date(now.getTime() + 15 * 60_000)).toISOString();

      await supabase
        .from("notification_outbox")
        .update({
          status: "pending",
          next_attempt_at: nextAttempt,
          last_error: "quiet_hours",
          updated_at: now.toISOString(),
        })
        .eq("id", row.id);

      result.deferred += 1;
      continue;
    }

    /* 4) Envoi : un seul appel par utilisateur, texte = compte RÉEL. */
    const copy = buildGroupedCopy(eventKey, groupCount);
    const title = senderName.length > 0 ? `${copy.title} — ${senderName}` : copy.title;

    const outcome = await dispatchChannel(NOTIFICATION_CHANNELS.PUSH, {
      to: row.user_id,
      title,
      body: copy.body,
      metadata: {
        eventKey,
        deepLink,
        category: "communication",
        decision: "burst_digest",
        groupCount,
      },
    });

    if (outcome.status === "sent") {
      await markDigestSent(supabase, {
        id: row.id,
        attempts: row.attempts,
        providerReference: outcome.providerReference ?? null,
        now,
      });
      result.sent += 1;
    } else {
      const state = await markDigestFailed(supabase, {
        id: row.id,
        attempts: row.attempts,
        reason: outcome.reason ?? "envoi refusé",
        now,
      });
      if (state === "retry") result.retried += 1;
      else result.cancelled += 1;
    }
  }

  return result;
}
