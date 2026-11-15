/**
 * IBXpress – Politique de rétention et d'expiration (E9). Module PUR, testable.
 *
 * Il répond à UNE question : « cet élément doit-il encore exister ? »
 * — sans base, sans réseau, donc vérifiable par des tests.
 *
 * QUATRE DÉCISIONS, chacune justifiée :
 *   1. MISSION JAMAIS CONFIRMÉE (`created`) : au-delà de 72 h, le vendeur ne
 *      l'expédiera pas. On l'annule (trace + notification) pour que la commande
 *      puisse être réexpédiée, au lieu de rester figée pour toujours.
 *   2. RÉMUNÉRATION LIVREUR (`pending`) : libération AUTOMATIQUE après le délai
 *      de sécurité (24 h) **si** la livraison est terminée et **si** aucun
 *      incident/litige/retour n'est ouvert.
 *   3. POSITIONS GPS : conservées le temps de traiter un incident (90 jours,
 *      valeur déjà présente dans `DELIVERY_CONFIG.location.retentionDays`), puis
 *      supprimées — sauf si un dossier est ouvert sur la mission.
 *   4. CODES EXPIRÉS : un code non utilisé, expiré depuis plus de 7 jours, n'a
 *      plus aucune valeur ; il est supprimé. Un code CONSOMMÉ reste : c'est la
 *      preuve de la remise.
 */

/** Une mission non confirmée au bout de 72 h ne le sera plus. */
export const MISSION_EXPIRY_HOURS = 72;

/** Délai de sécurité avant qu'une rémunération devienne disponible. */
export const DEFAULT_HOLD_HOURS = 24;

/** Rétention des positions GPS (jours) — aligné sur `DELIVERY_CONFIG.location`. */
export const DEFAULT_LOCATION_RETENTION_DAYS = 90;

/** Grâce accordée à un code expiré avant suppression (jours). */
export const CODE_PURGE_GRACE_DAYS = 7;

/** Statuts de mission considérés comme terminés (plus de suivi en direct). */
export const FINAL_MISSION_STATUSES: readonly string[] = [
  "delivered",
  "cancelled",
  "failed",
  "returned_to_seller",
];

function num(value: unknown, fallback = 0): number {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : fallback;
}

function ageHoursSince(iso: string | null | undefined, nowMs: number): number | null {
  if (!iso) return null;
  const time = new Date(iso).getTime();
  if (Number.isNaN(time)) return null;
  return (nowMs - time) / 3_600_000;
}

/** Une mission `created` doit-elle être annulée (jamais confirmée) ? */
export function shouldExpireMission(
  input: { status: string; createdAt?: string | null },
  options: { nowMs?: number; expiryHours?: number } = {},
): boolean {
  if (String(input.status) !== "created") return false;
  const nowMs = Number.isFinite(options.nowMs) ? Number(options.nowMs) : Date.now();
  const expiryHours = num(options.expiryHours, MISSION_EXPIRY_HOURS);
  const age = ageHoursSince(input.createdAt, nowMs);
  if (age === null) return false;
  return age >= expiryHours;
}

/**
 * Une rémunération peut-elle être libérée automatiquement ?
 * Toutes les conditions doivent être réunies — l'absence d'information sur le
 * délai ou sur les dossiers ouverts vaut REFUS (on ne libère pas dans le doute).
 */
export function canAutoReleaseEarning(
  input: {
    payoutStatus: string;
    missionStatus: string;
    deliveredAt?: string | null;
    openCases?: number;
  },
  options: { nowMs?: number; holdHours?: number } = {},
): boolean {
  if (String(input.payoutStatus) !== "pending") return false;
  if (String(input.missionStatus) !== "delivered") return false;
  if (num(input.openCases) > 0) return false;

  const nowMs = Number.isFinite(options.nowMs) ? Number(options.nowMs) : Date.now();
  const holdHours = num(options.holdHours, DEFAULT_HOLD_HOURS);
  const age = ageHoursSince(input.deliveredAt, nowMs);
  if (age === null) return false;
  return age >= holdHours;
}

/**
 * Une position GPS peut-elle être supprimée ?
 *   * mission terminée (aucun suivi en direct) ;
 *   * plus vieille que la rétention ;
 *   * aucun dossier ouvert sur la mission (preuve à conserver).
 */
export function shouldPurgeLocation(
  input: { recordedAt?: string | null; missionStatus: string; openCases?: number },
  options: { nowMs?: number; retentionDays?: number } = {},
): boolean {
  if (num(input.openCases) > 0) return false;
  if (!FINAL_MISSION_STATUSES.includes(String(input.missionStatus))) return false;

  const nowMs = Number.isFinite(options.nowMs) ? Number(options.nowMs) : Date.now();
  const retentionDays = num(options.retentionDays, DEFAULT_LOCATION_RETENTION_DAYS);
  const age = ageHoursSince(input.recordedAt, nowMs);
  if (age === null) return false;
  return age >= retentionDays * 24;
}

/**
 * Un code (retrait / livraison) peut-il être supprimé ?
 *   * jamais un code consommé : c'est la preuve de la remise ;
 *   * seulement s'il est expiré depuis plus que la grâce accordée.
 */
export function shouldPurgeCode(
  input: { expiresAt?: string | null; consumedAt?: string | null },
  options: { nowMs?: number; graceDays?: number } = {},
): boolean {
  if (input.consumedAt) return false;
  if (!input.expiresAt) return false;

  const nowMs = Number.isFinite(options.nowMs) ? Number(options.nowMs) : Date.now();
  const graceDays = num(options.graceDays, CODE_PURGE_GRACE_DAYS);
  const hoursSinceExpiry = ageHoursSince(input.expiresAt, nowMs);
  if (hoursSinceExpiry === null || hoursSinceExpiry <= 0) return false;
  return hoursSinceExpiry >= graceDays * 24;
}

/** Borne ISO utilisée pour les requêtes (`< cutoff`). */
export function cutoffIso(nowMs: number, hours: number): string {
  return new Date(nowMs - hours * 3_600_000).toISOString();
}
