/**
 * IBXpress – Notifications : PLANIFICATION (module PUR, P2).
 *
 * C'est le CERVEAU du moteur : entrée = un événement + ses destinataires,
 * sortie = la liste EXACTE des envois à effectuer, des reports et des refus.
 * Aucune entrée/sortie réseau : `service.ts` exécute ce plan.
 *
 * Ordre des décisions (jamais contournable) :
 *   1. règle (catalogue + surcharge admin) ; 2. activation ;
 *   3. préférences utilisateur (les canaux critiques sont forcés) ;
 *   4. « ne pas déranger » (plage horaire : la push attend, la cloche reste) ;
 *   5. quotas anti-spam (critique jamais limité) ;
 *   6. regroupement (≥ 3 occurrences) ; 7. rendu + expiration.
 */

import type { NotificationAudience, NotificationChannel } from "./catalog";
import { applyUserChannelPreferences, isChannelSupported } from "./guards";
import { buildGroupedCopy, shouldGroup } from "./grouping";
import { evaluateQuota, type QuotaState } from "./quotas";
import { applyQuietHours, type QuietHoursSettings } from "./quietHours";
import { decideChatAlert, type ChatAlertInput } from "./burst";
import { renderNotification } from "./render";
import { resolveNotificationRule, type NotificationRuleOverride } from "./rules";
import { applyCategoryGate, type CategorySettingsMap } from "./categorySettings";
import { computeExpireAt } from "./expiry";
import type { NotificationCategory, NotificationPriority, NotificationRuleLevel } from "./catalog";

export interface RecipientInput {
  userId: string;
  audience: NotificationAudience;
  /** Compteurs de la fenêtre (lus en base par le service). */
  quota?: QuotaState;
  /** Préférences par catégorie (null = valeurs par défaut). */
  preferences?: { in_app?: boolean; push?: boolean; email?: boolean } | null;
  /** Plage de silence de l'utilisateur (null = aucune). */
  quietHours?: QuietHoursSettings | null;
  /**
   * Faits nécessaires à l'anti-rafale du chat (catégorie `communication`).
   * Absent ⇒ aucune régulation (comportement historique).
   */
  chatAlert?: Omit<ChatAlertInput, "now"> | null;
}


export interface PlanInput {
  smartLimit?:{daily?:number;gap?:number};
  eventKey: string;
  recipients: readonly RecipientInput[];
  params?: Record<string, unknown>;
  /** Surcharges admin déjà lues (évite N requêtes). */
  ruleOverrides?: readonly NotificationRuleOverride[];
  /** Nombre d'occurrences à regrouper (défaut : 1 = pas de regroupement). */
  occurrences?: number;
  /**
   * E11 — réglages GLOBAUX de l'administration (catégorie → canaux autorisés).
   * Absent = aucune restriction. Ne peut que RESTREINDRE : les préférences
   * personnelles s'appliquent ensuite, jamais l'inverse.
   */
  categorySettings?: CategorySettingsMap | null;
  now?: Date;
}

export interface PlannedJob {
  userId: string;
  audience: NotificationAudience;
  channels: NotificationChannel[];
  title: string;
  body: string;
  imageUrl: string | null;
  deepLink: string | null;
  category: NotificationCategory;
  priority: NotificationPriority;
  level: NotificationRuleLevel;
  groupKey: string | null;
  expireAt: string;
  locked: boolean;
  grouped: boolean;
}

export interface PlanResult {
  jobs: PlannedJob[];
  deferred: Array<{ userId: string; reason: "hour" | "day" | "gap" | "quiet" }>;
  /** Push reportées à la fin d'une plage de silence (la cloche est conservée). */
  quietDeferred: Array<{ userId: string; resumeAt: string | null }>;
  /**
   * Chat : rafale détectée. Aucune push immédiate ; le service met un digest en
   * file (`notification_outbox`) et la cloche porte le compte réel.
   */
  consolidated: Array<{
    userId: string;
    action: "consolidate" | "digest";
    reason: string;
    groupCount: number;
  }>;
  skipped: Array<{ userId: string; reason: string }>;
}

/**
 * Construit le plan d'envoi. Fonction PURE : mêmes entrées ⇒ mêmes sorties.
 */
export function planNotifications(input: PlanInput): PlanResult {
  const now = input.now ?? new Date();
  const occurrences = Math.max(1, Math.trunc(input.occurrences ?? 1));
  const grouped = shouldGroup(occurrences);
  const overrides = input.ruleOverrides ?? [];

  const result: PlanResult = {
    jobs: [],
    deferred: [],
    quietDeferred: [],
    consolidated: [],
    skipped: [],
  };

  for (const recipient of input.recipients) {
    const override = overrides.find((row) => row.eventKey === input.eventKey) ?? null;
    const rule = resolveNotificationRule(input.eventKey, override);

    if (!rule) {
      result.skipped.push({ userId: recipient.userId, reason: "unknown_event" });
      continue;
    }
    if (!rule.isEnabled) {
      result.skipped.push({ userId: recipient.userId, reason: "disabled" });
      continue;
    }

    /*
     * ANTI-RAFALE — UNIQUEMENT pour la catégorie `communication`.
     * Les catégories critique et transactionnelle (paiement, sécurité, commande,
     * livraison) n'entrent jamais ici : aucune n'est consolidée ni différée.
     */
    if (rule.category === "communication" && recipient.chatAlert) {
      const decision = decideChatAlert({ ...recipient.chatAlert, now });

      if (decision.action === "silent_active" || decision.action === "none") {
        result.skipped.push({ userId: recipient.userId, reason: decision.reason });
        continue;
      }

      if (decision.action === "consolidate" || decision.action === "digest") {
        result.consolidated.push({
          userId: recipient.userId,
          action: decision.action,
          reason: decision.reason,
          groupCount: decision.groupCount,
        });
        continue;
      }
      /* action === "send" : comportement normal (messages 1 → 7). */
    }

    /*
     * E11 — FILTRE GLOBAL DE L'ADMINISTRATION (catégorie × canal).
     * Il s'applique AVANT les préférences personnelles : une catégorie coupée
     * globalement ne peut pas être réactivée par un utilisateur. Les catégories
     * `payment` et `security` gardent toujours la cloche et la push.
     */
    const allowed = applyCategoryGate(
      rule.category,
      rule.channels.filter((channel) => isChannelSupported(channel)),
      input.categorySettings ?? null,
    );

    if (allowed.length === 0) {
      result.skipped.push({ userId: recipient.userId, reason: "category_disabled" });
      continue;
    }

    const preferred = applyUserChannelPreferences(
      rule.level,
      allowed,
      recipient.preferences ?? {},
    );

    if (preferred.length === 0) {
      result.skipped.push({ userId: recipient.userId, reason: "no_channel" });
      continue;
    }

    /* « Ne pas déranger » : la push attend la fin de la plage, la cloche reste. */
    const quiet = applyQuietHours({
      channels: preferred,
      level: rule.level,
      settings: recipient.quietHours ?? null,
      now,
    });

    if (quiet.pushDeferred) {
      result.quietDeferred.push({ userId: recipient.userId, resumeAt: quiet.resumeAt });
    }

    if (quiet.channels.length === 0) {
      /* Rien d'envoyable maintenant : reporté (jamais silencieusement jeté). */
      result.deferred.push({ userId: recipient.userId, reason: "quiet" });
      continue;
    }

    const channels = quiet.channels;

    const quota = evaluateQuota({
      smartLimit:input.smartLimit,
      category: rule.category,
      level: rule.level,
      state: recipient.quota ?? { countLastHour: 0, countLastDay: 0 },
      now,
    });

    if (!quota.allowed) {
      result.deferred.push({ userId: recipient.userId, reason: quota.reason ?? "hour" });
      continue;
    }

    const base = renderNotification(input.eventKey, input.params ?? {});
    const copy = grouped ? buildGroupedCopy(input.eventKey, occurrences) : base;

    result.jobs.push({
      userId: recipient.userId,
      audience: recipient.audience,
      channels,
      title: copy.title,
      body: copy.body,
      imageUrl: grouped ? null : base.imageUrl,
      deepLink: base.deepLink,
      category: rule.category,
      priority: rule.priority,
      level: rule.level,
      groupKey: grouped ? (rule.groupKey ?? null) : null,
      expireAt: computeExpireAt(rule.level, rule.retentionDays, now),
      locked: rule.locked,
      grouped,
    });
  }

  return result;
}

/** Le plan contient-il au moins un envoi ? */
export function hasDeliverableWork(result: PlanResult): boolean {
  return result.jobs.length > 0;
}
