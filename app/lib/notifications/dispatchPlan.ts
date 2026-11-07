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
 *   4. quotas anti-spam (critique jamais limité) ;
 *   5. regroupement (≥ 3 occurrences) ; 6. rendu + expiration.
 */

import type { NotificationAudience, NotificationChannel } from "./catalog";
import { applyUserChannelPreferences, isChannelSupported } from "./guards";
import { buildGroupedCopy, shouldGroup } from "./grouping";
import { evaluateQuota, type QuotaState } from "./quotas";
import { renderNotification } from "./render";
import { resolveNotificationRule, type NotificationRuleOverride } from "./rules";
import { computeExpireAt } from "./expiry";
import type { NotificationCategory, NotificationPriority, NotificationRuleLevel } from "./catalog";

export interface RecipientInput {
  userId: string;
  audience: NotificationAudience;
  /** Compteurs de la fenêtre (lus en base par le service). */
  quota?: QuotaState;
  /** Préférences par catégorie (null = valeurs par défaut). */
  preferences?: { in_app?: boolean; push?: boolean; email?: boolean } | null;
}

export interface PlanInput {
  eventKey: string;
  recipients: readonly RecipientInput[];
  params?: Record<string, unknown>;
  /** Surcharges admin déjà lues (évite N requêtes). */
  ruleOverrides?: readonly NotificationRuleOverride[];
  /** Nombre d'occurrences à regrouper (défaut : 1 = pas de regroupement). */
  occurrences?: number;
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
  deferred: Array<{ userId: string; reason: "hour" | "day" | "gap" }>;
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

  const result: PlanResult = { jobs: [], deferred: [], skipped: [] };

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

    const allowed = rule.channels.filter((channel) => isChannelSupported(channel));
    const channels = applyUserChannelPreferences(
      rule.level,
      allowed,
      recipient.preferences ?? {},
    );

    if (channels.length === 0) {
      result.skipped.push({ userId: recipient.userId, reason: "no_channel" });
      continue;
    }

    const quota = evaluateQuota({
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
