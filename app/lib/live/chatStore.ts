/**
 * IBXpress – Live shopping : chat ÉPHÉMÈRE.
 *
 * DÉCISION PRODUIT : les messages d'un live ne sont PAS enregistrés en base.
 * Un live est un moment : le chat disparaît avec lui. Cela évite d'écrire des
 * centaines de lignes par session, supprime toute fuite de données personnelles
 * côté base, et rend le chat insensible à une indisponibilité de `live_messages`.
 *
 * Stockage : mémoire du processus serveur, par live, avec
 *   - la limite « 1 message par seconde » par auteur ;
 *   - un plafond de `CHAT_MAX_MESSAGES` (les plus anciens sont oubliés) ;
 *   - une durée de vie de `CHAT_ROOM_TTL_MS` sans activité (purge) ;
 *   - un message ÉPINGLÉ (un seul par live).
 *
 * LIMITE ASSUMÉE : en hébergement multi-instances (Vercel), chaque instance a
 * sa mémoire. Les messages en direct arrivent de toute façon par le canal de
 * données LiveKit ; le repli HTTP peut donc manquer les plus anciens. C'est le
 * comportement voulu pour un chat temporaire (voir README_LIVE.md).
 */

import { randomUUID } from "node:crypto";

import {
  CHAT_MAX_LENGTH,
  CHAT_MIN_INTERVAL_MS,
  CHAT_PAGE_SIZE,
  canPostMessage,
  sanitizeAuthorName,
  validateChatBody,
  type LiveChatMessage,
} from "./policy";

/** Durée de vie d'un salon sans activité. */
export const CHAT_ROOM_TTL_MS = 2 * 60 * 60 * 1000;
/** Nombre maximal de messages conservés par live. */
export const CHAT_MAX_MESSAGES = 200;

interface ChatRoom {
  messages: LiveChatMessage[];
  lastPostByUser: Map<string, number>;
  pinnedId: string | null;
  touchedAt: number;
}

const rooms = new Map<string, ChatRoom>();

function openRoom(liveId: string, now: number): ChatRoom {
  const existing = rooms.get(liveId);
  if (existing) {
    existing.touchedAt = now;
    return existing;
  }
  const created: ChatRoom = {
    messages: [],
    lastPostByUser: new Map(),
    pinnedId: null,
    touchedAt: now,
  };
  rooms.set(liveId, created);
  return created;
}

export type AppendChatResult =
  | { ok: true; message: LiveChatMessage }
  | { ok: false; reason: string };

/**
 * Ajoute un message. Toutes les règles sont ici : contenu (longueur, mots
 * interdits, spam), cadence par auteur, plafond de conservation.
 */
export function appendChatMessage(params: {
  liveId: string;
  authorId: string;
  authorName: string;
  isSeller: boolean;
  body: unknown;
  now?: number;
  /** Cadence imposée (par défaut 1 s ; 5 s pour un invité). */
  minIntervalMs?: number;
  /** Longueur maximale conservée (140 pour un invité, 300 sinon). */
  maxLength?: number;
}): AppendChatResult {
  const now = params.now ?? Date.now();

  const validation = validateChatBody(params.body);
  if (!validation.ok || !validation.value) {
    return { ok: false, reason: validation.errors[0] ?? "Message invalide." };
  }

  const room = openRoom(params.liveId, now);
  if (!canPostMessage(room.lastPostByUser.get(params.authorId), now, params.minIntervalMs)) {
    return {
      ok: false,
      reason:
        (params.minIntervalMs ?? 0) > CHAT_MIN_INTERVAL_MS
          ? "Doucement : attendez quelques secondes entre deux messages."
          : "Doucement : un seul message par seconde.",
    };
  }

  const message: LiveChatMessage = {
    id: randomUUID(),
    liveId: params.liveId,
    authorId: params.authorId,
    authorName: sanitizeAuthorName(
      params.authorName,
      params.isSeller ? "Vendeur IBXpress" : "Spectateur",
    ),
    isSeller: params.isSeller,
    body: validation.value.slice(0, params.maxLength ?? CHAT_MAX_LENGTH),
    createdAt: new Date(now).toISOString(),
  };

  room.lastPostByUser.set(params.authorId, now);
  room.messages.push(message);
  if (room.messages.length > CHAT_MAX_MESSAGES) {
    room.messages.splice(0, room.messages.length - CHAT_MAX_MESSAGES);
  }

  return { ok: true, message };
}

/** Messages récents (du plus ancien au plus récent). */
export function listChatMessages(
  liveId: string,
  options: { after?: string | null; limit?: number } = {},
): LiveChatMessage[] {
  const room = rooms.get(liveId);
  if (!room) return [];

  const limit = Math.min(Math.max(1, options.limit ?? CHAT_PAGE_SIZE), CHAT_PAGE_SIZE);
  let messages = room.messages;

  if (options.after) {
    const after = new Date(options.after);
    if (!Number.isNaN(after.getTime())) {
      messages = messages.filter((message) => Date.parse(message.createdAt) > after.getTime());
    }
  }

  return messages.slice(-limit);
}

/** Retire un message (modération). L'épinglage tombe avec lui. */
export function removeChatMessage(
  liveId: string,
  messageId: string,
): { found: boolean; authorId: string } {
  const room = rooms.get(liveId);
  if (!room) return { found: false, authorId: "" };

  const index = room.messages.findIndex((message) => message.id === messageId);
  if (index < 0) return { found: false, authorId: "" };

  const [removed] = room.messages.splice(index, 1);
  if (room.pinnedId === messageId) room.pinnedId = null;
  return { found: true, authorId: removed.authorId };
}

/** Épingle un message (`null` retire l'épinglage). */
export function pinChatMessage(
  liveId: string,
  messageId: string | null,
): { found: boolean; pinned: LiveChatMessage | null } {
  const room = rooms.get(liveId);
  if (!room) return { found: messageId === null, pinned: null };

  if (messageId === null) {
    room.pinnedId = null;
    return { found: true, pinned: null };
  }

  const message = room.messages.find((item) => item.id === messageId) ?? null;
  if (!message) return { found: false, pinned: null };

  room.pinnedId = message.id;
  return { found: true, pinned: message };
}

export function getPinnedChatMessage(liveId: string): LiveChatMessage | null {
  const room = rooms.get(liveId);
  if (!room?.pinnedId) return null;
  return room.messages.find((message) => message.id === room.pinnedId) ?? null;
}

/** Oublie les salons inactifs. Renvoie le nombre de salons supprimés. */
export function pruneChatRooms(now = Date.now()): number {
  let removed = 0;
  for (const [liveId, room] of rooms) {
    if (now - room.touchedAt < CHAT_ROOM_TTL_MS) continue;
    rooms.delete(liveId);
    removed += 1;
  }
  return removed;
}

/** Nombre de salons en mémoire (diagnostic). */
export function chatStoreSize(): number {
  return rooms.size;
}

/** Vide la mémoire (tests uniquement). */
export function clearChatStore(): void {
  rooms.clear();
}
