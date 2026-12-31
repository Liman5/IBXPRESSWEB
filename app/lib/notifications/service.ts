/**
 * IBXpress – Notifications : EXÉCUTION (serveur uniquement, P2).
 *
 * Point d'entrée UNIQUE pour créer une notification métier :
 *   `notifyEvent(supabase, { eventKey, recipients, params })`
 *
 * Il lit les surcharges admin, les préférences par catégorie et les compteurs
 * anti-spam, délègue la décision à `planNotifications` (pur), puis écrit les
 * lignes et déclenche le push via le canal existant (delivery/channels).
 *
 * Tant que la migration 99 n'est pas appliquée, l'écriture se replie sur les
 * colonnes historiques : les notifications continuent de fonctionner.
 */

import type { SupabaseClient } from "@supabase/supabase-js";

import { dispatchChannel } from "../delivery/channels";
import { NOTIFICATION_CHANNELS } from "../delivery/notificationPolicy";
import { findNotificationEvent, type NotificationAudience, type NotificationChannel } from "./catalog";

import { planNotifications, type PlanResult, type RecipientInput } from "./dispatchPlan";
import { loadCategoryGate } from "./categoryService";
import { buildGroupedCopy } from "./grouping";
import { loadQuietHoursSettings } from "./preferences";
import { DEFAULT_QUIET_HOURS } from "./quietHours";
import { digestExpireAt, digestNextAttemptAt } from "./burst";
import { drainDue, enqueueChatDigest } from "./outbox";
import type { NotificationRuleOverride } from "./rules";

type ServiceClient = SupabaseClient;

const HOUR_MS = 60 * 60 * 1000;

export interface NotifyRecipient extends RecipientInput {
  /** Adresse e-mail : utilisée seulement pour les événements critiques. */
  email?: string | null;
}

export interface NotifyEventInput {
  preview?:{deviceId:string;title:string;body:string;imageUrl?:string;daily?:number;gap?:number};
  eventKey: string;
  recipients: readonly NotifyRecipient[];
  params?: Record<string, unknown>;
  /** Nombre d'occurrences déjà survenues dans la fenêtre (regroupement). */
  occurrences?: number;
  /** Fil de discussion concerné (chat uniquement) — sert au digest de rafale. */
  chatConversationId?: string | null;
  /**
   * Canaux à planifier pour cet appel.
   *
   * POURQUOI : certains événements ont déjà un écrivain pour la cloche (le chat,
   * qui regroupe ses messages dans UNE ligne). Sans ce filtre, l'appel créerait
   * une seconde ligne in_app pour le même événement. `["push"]` = « alerte
   * seulement, la cloche est gérée ailleurs ».
   */
  onlyChannels?: readonly NotificationChannel[];
}

export interface NotifyEventResult {
  planned: number;
  inserted: number;
  pushSent: number;
  pushFailed: number;
  deferred: number;
  /** Push retenues par une plage de silence (cloche conservée). */
  quietDeferred: number;
  /** Chat : messages consolidés dans une rafale (aucune push immédiate). */
  consolidated: number;
  /** Digests de rattrapage mis en file (jamais perdus, jamais silencieux). */
  digestsQueued: number;
  skipped: number;
  /** Renseigné si la base a refusé l'écriture (jamais silencieux). */
  error?: string;
}

/** Lit les surcharges admin (tolérant si la migration 99 n'est pas passée). */
async function loadRuleOverrides(
  supabase: ServiceClient,
  eventKey: string,
): Promise<NotificationRuleOverride[]> {
  const { data, error } = await supabase
    .from("notification_rules")
    .select("event_key, channels, retention_days, is_enabled")
    .eq("event_key", eventKey);

  if (error) return []; // table absente ou refusée : on garde le catalogue

  return ((data ?? []) as Array<Record<string, unknown>>).map((row) => ({
    eventKey: String(row.event_key ?? ""),
    channels: Array.isArray(row.channels) ? (row.channels as never[]) : null,
    retentionDays: typeof row.retention_days === "number" ? row.retention_days : null,
    isEnabled: typeof row.is_enabled === "boolean" ? row.is_enabled : null,
  }));
}

interface PreferenceRow {
  user_id: string;
  category: string;
  in_app_enabled: boolean;
  push_enabled: boolean;
  email_enabled: boolean;
  muted_until: string | null;
}

/** Préférences par catégorie des destinataires (une seule requête). */
async function loadCategoryPreferences(
  supabase: ServiceClient,
  userIds: readonly string[],
  category: string,
): Promise<Map<string, PreferenceRow>> {
  const map = new Map<string, PreferenceRow>();
  if (userIds.length === 0) return map;

  const { data, error } = await supabase
    .from("notification_category_preferences")
    .select("user_id, category, in_app_enabled, push_enabled, email_enabled, muted_until")
    .in("user_id", userIds as string[])
    .eq("category", category);

  if (error) return map; // table absente : valeurs par défaut

  for (const row of (data ?? []) as PreferenceRow[]) {
    map.set(String(row.user_id), row);
  }
  return map;
}

/** Compteurs d'envois des dernières 24 h (une seule requête, calcul local). */
async function loadQuotaStates(
  supabase: ServiceClient,
  userIds: readonly string[],
  now: Date,
): Promise<Map<string, { countLastHour: number; countLastDay: number; lastSentAt: string | null }>> {
  const states = new Map<
    string,
    { countLastHour: number; countLastDay: number; lastSentAt: string | null }
  >();
  if (userIds.length === 0) return states;

  const since = new Date(now.getTime() - 24 * HOUR_MS).toISOString();
  const { data, error } = await supabase
    .from("notifications")
    .select("user_id, created_at")
    .in("user_id", userIds as string[])
    .gte("created_at", since)
    .eq("channel", "push")
    .order("created_at", { ascending: false })
    .limit(5000);

  if (error) return states;

  const hourLimit = now.getTime() - HOUR_MS;
  for (const row of (data ?? []) as Array<{ user_id: string; created_at: string }>) {
    const userId = String(row.user_id);
    const current = states.get(userId) ?? { countLastHour: 0, countLastDay: 0, lastSentAt: null };
    current.countLastDay += 1;
    const at = Date.parse(row.created_at);
    if (Number.isFinite(at) && at >= hourLimit) current.countLastHour += 1;
    if (!current.lastSentAt) current.lastSentAt = row.created_at;
    states.set(userId, current);
  }
  return states;
}

/* ─────────────────────── Écriture et envoi ──────────────────────────────── */

function buildRows(
  job: PlanResult["jobs"][number],
  eventKey: string,
  params: Record<string, unknown>,
  now: Date,
) {
  return job.channels.map((channel) => ({
    user_id: job.userId,
    audience: job.audience as NotificationAudience,
    notification_type: eventKey,
    channel,
    status: channel === NOTIFICATION_CHANNELS.IN_APP ? "sent" : "pending",
    title: job.title,
    body: job.body,
    payload: {
      deepLink: job.deepLink,
      imageUrl: job.imageUrl,
      groupKey: job.groupKey,
      grouped: job.grouped,
      level: job.level,
      priority: job.priority,
      /* Traçabilité : toute ligne dit ce qui a été décidé pour elle. */
      decision: "sent",
      params: { ...params },
    } as Record<string, unknown>,
    category: job.category,
    priority: job.priority,
    level: job.level,
    event_key: eventKey,
    group_key: job.groupKey,
    deep_link: job.deepLink,
    image_url: job.imageUrl,
    expire_at: job.expireAt,
    rule_locked: job.locked,
    sent_at: channel === NOTIFICATION_CHANNELS.IN_APP ? now.toISOString() : null,
  }));
}

/** Colonnes ajoutées par la migration 99 (repli si elle n'est pas passée). */
const EXTENDED_COLUMNS = [
  "category",
  "priority",
  "level",
  "event_key",
  "group_key",
  "deep_link",
  "image_url",
  "expire_at",
  "rule_locked",
] as const;

function stripExtended(row: Record<string, unknown>): Record<string, unknown> {
  const copy: Record<string, unknown> = { ...row };
  for (const column of EXTENDED_COLUMNS) delete copy[column];
  return copy;
}


/**
 * Met en file un digest de rattrapage par destinataire consolidé (IDEMPOTENT).
 * Si la rafale est TERMINÉE (`digest`), le rattrapage est tenté immédiatement ;
 * sinon il attend le calme (`digestNextAttemptAt`).
 */
async function enqueueChatDigests(
  supabase: ServiceClient,
  input: NotifyEventInput,
  consolidated: PlanResult["consolidated"],
  now: Date,
): Promise<number> {
  const conversationId =
    typeof input.chatConversationId === "string" ? input.chatConversationId.trim() : "";

  if (conversationId.length === 0) {
    console.warn(
      `[notifications] ${input.eventKey} consolidé sans conversation : digest impossible (aucune perte côté cloche)`,
    );
    return 0;
  }

  const senderName =
    typeof input.params?.senderName === "string" ? input.params.senderName.trim() : null;

  let queued = 0;
  let burstEnded = false;
  const seen = new Set<string>();

  for (const entry of consolidated) {
    if (seen.has(entry.userId)) continue;
    seen.add(entry.userId);

    if (entry.action === "digest") burstEnded = true;

    const outcome = await enqueueChatDigest(supabase, {
      userId: entry.userId,
      conversationId,
      groupCount: entry.groupCount,
      eventKey: input.eventKey,
      senderName,
      deepLink: `/messages/${conversationId}`,
      nextAttemptAt: entry.action === "digest" ? now.toISOString() : digestNextAttemptAt(now),
      expireAt: digestExpireAt(now),
      decision: entry.reason,
      now,
    });

    if (outcome.queued) queued += 1;
  }

  if (burstEnded) {
    const drained = await drainDue(supabase, { conversationId, now });
    if (drained.sent > 0 || drained.cancelled > 0 || drained.deferred > 0) {
      console.info(
        `[notifications] digest ${conversationId.slice(0, 8)}… : ${drained.sent} envoyé(s), ${drained.cancelled} annulé(s), ${drained.deferred} reporté(s)`,
      );
    }

    /*
     * FILET DE SÉCURITÉ — « aucune notification importante perdue » :
     * si aucune ligne n'a pu être réclamée (digest bloqué, épuisé ou absent), on
     * envoie l'alerte MAINTENANT plutôt que de rester muet. Une rafale ne doit
     * jamais se traduire par un silence.
     */
    const handled = drained.sent + drained.cancelled + drained.deferred + drained.retried;
    if (handled === 0) {
      let pushed = 0;

      for (const entry of consolidated) {
        if (entry.action !== "digest") continue;

        const copy = buildGroupedCopy(input.eventKey, entry.groupCount);
        const title = senderName ? `${copy.title} — ${senderName}` : copy.title;

        const outcome = await dispatchChannel(NOTIFICATION_CHANNELS.PUSH, {
          to: entry.userId,
          title,
          body: copy.body,
          metadata: {
            eventKey: input.eventKey,
            deepLink: `/messages/${conversationId}`,
            category: "communication",
            decision: "burst_digest_fallback",
            groupCount: entry.groupCount,
          },
        });

        if (outcome.status === "sent") pushed += 1;
      }

      console.warn(
        `[notifications] chat ${conversationId.slice(0, 8)}… : digest non réclamable → ${pushed} push directe(s) de secours`,
      );
    }
  }

  return queued;
}

/**
 * Crée les notifications d'un événement métier.
 *
 * Ne lève JAMAIS d'exception : un échec de notification ne doit pas faire
 * échouer une commande. L'erreur est retournée pour les journaux serveur.
 */
export async function notifyEvent(
  supabase: ServiceClient,
  input: NotifyEventInput,
): Promise<NotifyEventResult> {
  const now = new Date();
  const result: NotifyEventResult = {
    planned: 0,
    inserted: 0,
    pushSent: 0,
    pushFailed: 0,
    deferred: 0,
    quietDeferred: 0,
    consolidated: 0,
    digestsQueued: 0,
    skipped: 0,
  };

  try {
    const spec = findNotificationEvent(input.eventKey);
    if (!spec) {
      result.error = `Événement inconnu : ${input.eventKey}`;
      return result;
    }
    if (input.recipients.length === 0) return result;

    const userIds = [...new Set(input.recipients.map((item) => item.userId))];
    const [overrides, preferences, quotas, quietHours, categoryGate] = await Promise.all([
      loadRuleOverrides(supabase, input.eventKey),
      loadCategoryPreferences(supabase, userIds, spec.category),
      loadQuotaStates(supabase, userIds, now),
      loadQuietHoursSettings(supabase, userIds),
      /*
       * E11 — réglages GLOBAUX de l'administration (catégorie × canal). Une seule
       * requête pour tout l'événement. Absents (migration 106 non exécutée) =
       * aucune restriction : comportement historique conservé.
       */
      loadCategoryGate(supabase),
    ]);

    const recipients: Array<NotifyRecipient & { muted?: boolean }> = input.recipients
      .filter((item) => Boolean(item.userId))
      .map((item) => {
        const row = preferences.get(item.userId);
        const muted = row?.muted_until ? Date.parse(row.muted_until) > now.getTime() : false;

        return {
          ...item,
          muted,
          quota: quotas.get(item.userId) ?? { countLastHour: 0, countLastDay: 0 },
          /* Plage de silence : par défaut 21 h – 8 h (le critique y échappe). */
          quietHours: quietHours.get(item.userId) ?? DEFAULT_QUIET_HOURS,
          preferences: row
            ? { in_app: row.in_app_enabled, push: row.push_enabled, email: row.email_enabled }
            : null,
        };
      })
      /* « Ne pas déranger » ne prive que le non-critique. */
      .filter((item) => !item.muted || spec.level === "critical");

    const plan = planNotifications({
      eventKey: input.eventKey,
      smartLimit:input.preview,
      recipients,
      params: input.params ?? {},
      ruleOverrides: overrides,
      categorySettings: categoryGate,
      occurrences: input.occurrences ?? 1,
      now,
    });

    /*
     * Filtre de canaux (voir `onlyChannels`) : le chat garde SON écrivain pour la
     * cloche, ce moteur n'ajoute alors que l'alerte.
     */
    const jobs = input.onlyChannels
      ? plan.jobs
          .map((job) => ({
            ...job,
            channels: job.channels.filter((channel) => input.onlyChannels!.includes(channel)),
          }))
          .filter((job) => job.channels.length > 0)
      : plan.jobs;

    result.planned = jobs.length;
    result.deferred = plan.deferred.length;
    result.quietDeferred = plan.quietDeferred.length;
    result.skipped = plan.skipped.length;
    result.consolidated = plan.consolidated.length;

    /*
     * CHAT EN RAFALE : mise en file du digest de rattrapage — TOUJOURS, même
     * quand aucune push immédiate n'est planifiée. C'est ce qui garantit qu'une
     * rafale ne peut pas faire disparaître l'information.
     */
    if (plan.consolidated.length > 0) {
      result.digestsQueued = await enqueueChatDigests(supabase, input, plan.consolidated, now);
    }

    if (jobs.length === 0) {
      /*
       * RIEN À ENVOYER DOIT ÊTRE VISIBLE. Un report (quota, plage de silence) ou
       * un refus n'est jamais silencieux : sans cette trace, « plus aucune push »
       * ressemble à une panne alors que c'est une règle qui a parlé.
       */
      if (plan.deferred.length > 0) {
        console.warn(
          `[notifications] ${input.eventKey} différé pour ${plan.deferred.length} destinataire(s) : ${plan.deferred
            .map((row) => row.reason)
            .join(", ")}`,
        );
      }
      return result;
    }

    if(input.preview){
      if(userIds.length!==1)throw Error("Destinataire unique requis");
      for(const j of jobs){
        j.title=input.preview.title.slice(0,100);
        j.body=input.preview.body.slice(0,220);
        j.imageUrl=input.preview.imageUrl||null;
      }
    }
    const rows = jobs.flatMap((job) => buildRows(job, input.eventKey, input.params ?? {}, now));

    const first = await supabase.from("notifications").insert(rows).select("id, channel, user_id");

    /**
     * Identifiant de la ligne push RÉELLEMENT écrite, par destinataire.
     * Sans cela, deux envois rapprochés mettaient à jour la mauvaise ligne et
     * l'un restait `pending` alors qu'il avait bien été remis à Expo.
     */
    const pushRowIds = new Map<string, string>();

    /* Repli : base sans migration 99 ⇒ colonnes historiques seulement. */
    if (first.error) {
      const fallback = await supabase
        .from("notifications")
        .insert(rows.map((row) => stripExtended(row)));
      if (fallback.error) {
        result.error = `Notification non enregistrée : ${fallback.error.message}`;
        return result;
      }
    } else {
      for (const row of (first.data ?? []) as Array<{
        id: string;
        channel: string;
        user_id: string;
      }>) {
        if (row.channel === NOTIFICATION_CHANNELS.PUSH) pushRowIds.set(row.user_id, row.id);
      }
    }

    result.inserted = rows.length;

    /* Push : un seul appel par destinataire (tous ses jetons sont groupés). */
    for (const job of jobs) {
      if (!job.channels.includes(NOTIFICATION_CHANNELS.PUSH)) continue;

      const outcome = await dispatchChannel(NOTIFICATION_CHANNELS.PUSH, {
        to: job.userId,deviceId:input.preview?.deviceId,
        title: job.title,
        body: job.body,
        metadata: {
          eventKey: input.eventKey,
          deepLink: job.deepLink,
          imageUrl: job.imageUrl,
          category: job.category,
          /*
           * Identifiant de la ligne de cloche : l'application peut ainsi ACCUSER
           * RÉCEPTION (état « reçue sur l'appareil »), le seul état que seul le
           * téléphone peut attester.
           */
          notificationId: pushRowIds.get(job.userId) ?? null,
          /* Félicitations (boutique approuvée…) : l'app peut fêter ça. */
          celebrate: (input.params ?? {}).celebrate === true,
        },
      });

      if (outcome.status === "sent") result.pushSent += 1;
      else result.pushFailed += 1;

      await markPushOutcome(supabase, {
        rowId: pushRowIds.get(job.userId) ?? null,
        userId: job.userId,
        eventKey: input.eventKey,
        status: outcome.status === "sent" ? "sent" : outcome.status,
        reason: outcome.reason ?? null,
        providerReference: outcome.providerReference ?? null,
      });
    }

    return result;
  } catch (error) {
    result.error = error instanceof Error ? error.message : "erreur inconnue";
    return result;
  }
}

/**
 * Met à jour la ligne push de l'envoi (best-effort, jamais bloquant).
 *
 * On cible d'abord la ligne EXACTE (`rowId`) : deux messages rapprochés ne se
 * marchent plus dessus. À défaut (repli sans identifiants), on retombe sur la
 * ligne push la plus récente — comportement historique.
 */
async function markPushOutcome(
  supabase: ServiceClient,
  input: {
    rowId?: string | null;
    userId: string;
    eventKey: string;
    status: string;
    reason: string | null;
    providerReference: string | null;
  },
): Promise<void> {
  try {
    let targetId = input.rowId ?? null;

    if (!targetId) {
      const { data } = await supabase
        .from("notifications")
        .select("id")
        .eq("user_id", input.userId)
        .eq("notification_type", input.eventKey)
        .eq("channel", "push")
        .order("created_at", { ascending: false })
        .limit(1);

      targetId = ((data ?? []) as Array<{ id: string }>)[0]?.id ?? null;
    }

    if (!targetId) return;

    await supabase
      .from("notifications")
      .update({
        status: input.status,
        sent_at: input.status === "sent" ? new Date().toISOString() : null,
        failure_reason: input.status === "sent" ? null : input.reason,
        provider_reference: input.providerReference,
        attempts: 1,
      })
      .eq("id", targetId);
  } catch {
    /* Sans conséquence : la notification reste visible dans la cloche. */
  }
}

/**
 * Envoie UNIQUEMENT l'alerte (canal push) d'un événement.
 *
 * Utilisé par le chat : la cloche y est écrite par `chat/notify.ts` (une seule
 * ligne, regroupée). Ce moteur n'ajoute alors que la notification SYSTÈME, avec
 * ses règles, préférences par catégorie, quotas et sa plage de silence.
 */
export async function notifyPushOnly(
  supabase: ServiceClient,
  input: Omit<NotifyEventInput, "onlyChannels">,
): Promise<NotifyEventResult> {
  return notifyEvent(supabase, { ...input, onlyChannels: ["push"] });
}

/** Raccourci pour un destinataire unique. */
export async function notifyUser(
  supabase: ServiceClient,
  input: {
    eventKey: string;
    userId: string;
    audience: NotificationAudience;
    params?: Record<string, unknown>;
    occurrences?: number;
  },
): Promise<NotifyEventResult> {
  return notifyEvent(supabase, {
    eventKey: input.eventKey,
    recipients: [{ userId: input.userId, audience: input.audience }],
    params: input.params,
    occurrences: input.occurrences,
  });
}


