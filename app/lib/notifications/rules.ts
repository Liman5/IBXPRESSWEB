/**
 * IBXpress – Notifications : RÉSOLUTION DES RÈGLES (module PUR).
 *
 * Fusionne :
 *   1. les règles PAR DÉFAUT du catalogue (codées en dur) ;
 *   2. les surcharges de l'administration (table `notification_rules`).
 *
 * Les événements CRITIQUES ignorent totalement la surcharge : même une erreur
 * d'administration ne peut pas les désactiver (voir guards.ts).
 */

import {
  RETENTION_CEILING_DAYS,
  RETENTION_FLOOR_DAYS,
  findNotificationEvent,
  type NotificationChannel,
  type NotificationEventSpec,
  type NotificationRuleLevel,
} from "./catalog";

/** Ligne de `notification_rules` telle que lue en base (surcharge admin). */
export interface NotificationRuleOverride {
  eventKey: string;
  channels?: readonly NotificationChannel[] | null;
  retentionDays?: number | null;
  isEnabled?: boolean | null;
}

/** Règle EFFECTIVE d'un événement. */
export interface EffectiveNotificationRule {
  eventKey: string;
  category: NotificationEventSpec["category"];
  level: NotificationRuleLevel;
  priority: NotificationEventSpec["priority"];
  channels: readonly NotificationChannel[];
  retentionDays: number;
  isEnabled: boolean;
  groupKey?: string;
  noImage: boolean;
  /** true = la règle vient du catalogue et NE PEUT PAS être modifiée. */
  locked: boolean;
}

function clampRetention(level: NotificationRuleLevel, days: number): number {
  const floor = RETENTION_FLOOR_DAYS[level];
  const value = Number.isFinite(days) ? Math.trunc(days) : floor;
  return Math.min(Math.max(value, floor), RETENTION_CEILING_DAYS);
}

/**
 * Applique la surcharge admin sur la règle par défaut.
 * @returns la règle effective, ou `null` si l'événement est inconnu.
 */
export function resolveNotificationRule(
  eventKey: string,
  override?: NotificationRuleOverride | null,
): EffectiveNotificationRule | null {
  const spec = findNotificationEvent(eventKey);
  if (!spec) return null; // événement inconnu ⇒ aucune notification (sûr par défaut)

  const locked = spec.level === "critical";

  /* Un événement critique ignore toute surcharge : c'est le garde-fou central. */
  if (locked) {
    return {
      eventKey: spec.key,
      category: spec.category,
      level: spec.level,
      priority: spec.priority,
      channels: spec.channels,
      retentionDays: spec.retentionDays,
      isEnabled: true,
      groupKey: spec.groupKey,
      noImage: spec.noImage === true,
      locked: true,
    };
  }

  const channels =
    override?.channels && override.channels.length > 0 ? override.channels : spec.channels;

  return {
    eventKey: spec.key,
    category: spec.category,
    level: spec.level,
    priority: spec.priority,
    channels,
    retentionDays: clampRetention(spec.level, override?.retentionDays ?? spec.retentionDays),
    /* La cloche reste active pour le transactionnel, même si l'admin « éteint »
       l'événement : on ne supprime pas une trace de commande. */
    isEnabled:
      spec.level === "transactional"
        ? true
        : override?.isEnabled === undefined
          ? true
          : override.isEnabled === true,
    groupKey: spec.groupKey,
    noImage: spec.noImage === true,
    locked: false,
  };
}

/** Construit une carte de règles effectives (1 lecture base → N événements). */
export function buildEffectiveRules(
  overrides: readonly NotificationRuleOverride[] = [],
): Map<string, EffectiveNotificationRule> {
  const byKey = new Map(overrides.map((row) => [String(row.eventKey), row]));
  const result = new Map<string, EffectiveNotificationRule>();

  for (const key of new Set(byKey.keys())) {
    const rule = resolveNotificationRule(key, byKey.get(key));
    if (rule) result.set(key, rule);
  }

  return result;
}
