/**
 * IBXpress – Chat : pagination et archivage (module PUR, P4).
 *
 * Règles (voir docs/NOTIFICATIONS_ARCHITECTURE.md §10) :
 *   - liste des conversations : 20 par page, curseur `last_message_at|id` ;
 *   - messages : 50 par page, chargement progressif vers le HAUT (`before`) ;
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
