/**
 * IBXpress – Chat : pagination et archivage (module PUR, P4).
 *
 * Règles (voir docs/NOTIFICATIONS_ARCHITECTURE.md §10) :
 *   - liste des conversations : 20 par page, curseur `last_message_at|id` ;
 *   - messages : FENÊTRE des dernières 24 h à l'ouverture (borne de 50),
 *     puis chargement vers le HAUT (`before`), UN JOUR à la fois ;
 *   - une conversation liée à une commande est conservée 365 jours ;
 *   - rien n'est supprimé automatiquement : on ARCHIVE.
 */

export const CONVERSATION_PAGE_SIZE = 20;
export const CONVERSATION_MAX_PAGE_SIZE = 40;
export const MESSAGE_PAGE_SIZE = 50;
export const MESSAGE_MAX_PAGE_SIZE = 100;

/** Conservation des conversations liées à une commande (litiges). */
export const ORDER_CONVERSATION_RETENTION_DAYS = 365;

/** Conservation des conversations ordinaires (aucune purge, valeur indicative). */
export const DEFAULT_CONVERSATION_RETENTION_DAYS = 1095;

/** Taille de page des conversations, bornée. */
export function clampConversationLimit(limit: unknown): number {
  const value = Number(limit);
  if (!Number.isFinite(value) || value <= 0) return CONVERSATION_PAGE_SIZE;
  return Math.min(Math.max(Math.trunc(value), 1), CONVERSATION_MAX_PAGE_SIZE);
}

/** Taille de page des messages, bornée. */
export function clampMessageLimit(limit: unknown): number {
  const value = Number(limit);
  if (!Number.isFinite(value) || value <= 0) return MESSAGE_PAGE_SIZE;
  return Math.min(Math.max(Math.trunc(value), 1), MESSAGE_MAX_PAGE_SIZE);
}

/** Curseur de conversation : `last_message_at|id`. */
export function encodeConversationCursor(lastMessageAt: string | null, id: string): string | null {
  if (!lastMessageAt) return null;
  const stamp = Date.parse(lastMessageAt);
  if (!Number.isFinite(stamp)) return null;
  return `${new Date(stamp).toISOString()}|${id}`;
}

/** Curseur de message (chargement vers le haut) : `created_at|id`. */
export function encodeMessageCursor(createdAt: string, id: string): string | null {
  const stamp = Date.parse(createdAt);
  if (!Number.isFinite(stamp)) return null;
  return `${new Date(stamp).toISOString()}|${id}`;
}

export interface ParsedCursor {
  at: string;
  id: string;
}

/** @returns `null` si le curseur est absent ou invalide (jamais d'exception). */
export function parseCursor(cursor: string | null | undefined): ParsedCursor | null {
  if (!cursor) return null;
  const [rawAt, rawId] = cursor.split("|");
  if (!rawAt || !rawId) return null;
  const stamp = Date.parse(rawAt);
  if (!Number.isFinite(stamp)) return null;
  return { at: new Date(stamp).toISOString(), id: rawId };
}

/* ─────────────────────── Fenêtre « 1 jour à la fois » ─────────────────────── */

/**
 * Fenêtre affichée à l'ouverture d'un fil : les DERNIÈRES 24 HEURES.
 *
 * Pourquoi une fenêtre et non un simple nombre : un compteur de messages ne dit
 * rien de l'âge. Un fil très actif chargeait 30 messages d'une heure, un fil
 * calme chargeait 30 messages de trois semaines — et le premier écran d'un fil
 * ancien téléchargeait donc tout l'historique d'un coup.
 *
 * L'historique n'est ni supprimé ni caché : il se demande, **jour par jour**,
 * par `before` (voir `previousDayStartIso`).
 */
export const MESSAGE_WINDOW_DAYS = 1;

/** Garde-fou : une fenêtre ne peut pas dépasser 30 jours (requête bornée). */
export const MESSAGE_MAX_WINDOW_DAYS = 30;

const DAY_MS = 24 * 60 * 60 * 1000;

/** Nombre de jours demandé par le client, borné (jamais d'exception). */
export function clampWindowDays(days: unknown): number {
  const value = Number(days);
  if (!Number.isFinite(value) || value <= 0) return MESSAGE_WINDOW_DAYS;
  return Math.min(Math.max(Math.trunc(value), 1), MESSAGE_MAX_WINDOW_DAYS);
}

/** Borne basse ISO d'une fenêtre glissante de `days` jours. */
export function windowStartIso(days: number = MESSAGE_WINDOW_DAYS, now: Date = new Date()): string {
  return new Date(now.getTime() - clampWindowDays(days) * DAY_MS).toISOString();
}

/** Début (UTC) du jour d'un horodatage ISO — `null` si la date est illisible. */
export function dayStartIso(iso: string): string | null {
  const stamp = Date.parse(iso);
  if (!Number.isFinite(stamp)) return null;
  return new Date(Math.floor(stamp / DAY_MS) * DAY_MS).toISOString();
}

/**
 * Début du jour PRÉCÉDENT celui du curseur.
 *
 * C'est la borne basse du chargement « plus ancien » : on remonte **un jour à la
 * fois**, jamais tout l'historique. Le curseur (`before`) reste l'autorité pour
 * l'ordre et la continuité ; cette borne évite seulement une requête géante sur
 * un fil très ancien.
 */
export function previousDayStartIso(iso: string): string | null {
  const stamp = Date.parse(iso);
  if (!Number.isFinite(stamp)) return null;
  const currentDayStart = Math.floor(stamp / DAY_MS) * DAY_MS;
  return new Date(currentDayStart - DAY_MS).toISOString();
}

/** Fusionne deux pages en supprimant les doublons (ordre conservé). */
export function mergeUnique<T extends { id: string }>(first: readonly T[], second: readonly T[]): T[] {
  const seen = new Set<string>();
  const result: T[] = [];
  for (const item of [...first, ...second]) {
    if (seen.has(item.id)) continue;
    seen.add(item.id);
    result.push(item);
  }
  return result;
}

/** Une conversation liée à une commande ? */
export function isOrderConversation(row: { order_id?: string | null }): boolean {
  return typeof row.order_id === "string" && row.order_id.length > 0;
}

/** Durée de conservation applicable. */
export function conversationRetentionDays(row: { order_id?: string | null }): number {
  return isOrderConversation(row)
    ? ORDER_CONVERSATION_RETENTION_DAYS
    : DEFAULT_CONVERSATION_RETENTION_DAYS;
}

/**
 * Une conversation peut-elle être archivée automatiquement ?
 * Seules les conversations SANS commande, inactives depuis `days`, le peuvent :
 * une conversation de commande reste consultable pour un litige.
 */
export function canAutoArchive(
  row: { order_id?: string | null; last_message_at?: string | null; archived_at?: string | null },
  now: Date = new Date(),
  days = 180,
): boolean {
  if (row.archived_at) return false;
  if (isOrderConversation(row)) return false;
  if (!row.last_message_at) return false;
  const stamp = Date.parse(row.last_message_at);
  if (!Number.isFinite(stamp)) return false;
  return now.getTime() - stamp >= days * 24 * 60 * 60 * 1000;
}
