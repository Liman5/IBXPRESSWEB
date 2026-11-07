/**
 * IBXpress – Notifications : CYCLE DE VIE (module PUR).
 *
 * Calcule la date d'expiration d'une notification et décide ce qu'une purge
 * peut supprimer. Les notifications CRITIQUES gardent un plancher de 365 jours :
 * même une erreur d'administration ne peut pas les effacer trop tôt.
 */

import { RETENTION_FLOOR_DAYS, type NotificationRuleLevel } from "./catalog";

/** Date d'expiration ISO à partir de maintenant. */
export function computeExpireAt(
  level: NotificationRuleLevel,
  retentionDays: number,
  now: Date = new Date(),
): string {
  const floor = RETENTION_FLOOR_DAYS[level];
  const days = Math.max(floor, Math.trunc(Number.isFinite(retentionDays) ? retentionDays : floor));
  return new Date(now.getTime() + days * 24 * 60 * 60 * 1000).toISOString();
}

/** Nombre de jours restants avant expiration (négatif = déjà expirée). */
export function daysUntil(expireAt: string | null | undefined, now: Date = new Date()): number | null {
  if (!expireAt) return null;
  const time = Date.parse(expireAt);
  if (!Number.isFinite(time)) return null;
  return Math.round((time - now.getTime()) / (24 * 60 * 60 * 1000));
}

/** Une notification doit-elle être masquée de la cloche ? */
export function isExpired(expireAt: string | null | undefined, now: Date = new Date()): boolean {
  const remaining = daysUntil(expireAt, now);
  return remaining !== null && remaining <= 0;
}

/**
 * Une ligne peut-elle être purgée physiquement ?
 * - supprimée logiquement par l'utilisateur depuis plus de 30 jours : oui ;
 * - expirée : oui ;
 * - critique : uniquement après le plancher de 365 jours.
 */
export function canPurge(
  row: {
    priority?: string | null;
    createdAt: string;
    expireAt?: string | null;
    deletedAt?: string | null;
  },
  now: Date = new Date(),
): boolean {
  const critical = String(row.priority ?? "").toLowerCase() === "critical";
  const ageDays = -1 * (daysUntil(row.createdAt, now) ?? 0);

  if (critical && ageDays < RETENTION_FLOOR_DAYS.critical) return false;

  if (row.deletedAt) {
    const deletedFor = -1 * (daysUntil(row.deletedAt, now) ?? 0);
    if (deletedFor >= 30) return true;
  }

  return isExpired(row.expireAt, now);
}
