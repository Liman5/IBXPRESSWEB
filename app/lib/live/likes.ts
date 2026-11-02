/**
 * IBXpress – Live shopping : compteur de « J'aime » par live.
 *
 * DÉCISION : le compteur vit en mémoire (comme le chat), pas en base. Un live
 * est un moment ; on évite d'écrire une ligne par « j'aime ».
 *
 * Anti-spam : une même clé (compte, invité ou IP) ne peut ajouter qu'un « j'aime »
 * toutes les `LIKE_MIN_INTERVAL_MS`. Le total est diffusé à toute la salle pour
 * que tous les spectateurs voient le même chiffre.
 */

export const LIKE_MIN_INTERVAL_MS = 1200;
/** Plafond défensif (un compteur ne doit pas devenir un vecteur d'abus). */
export const LIKE_MAX_TOTAL = 1_000_000;
/** Un salon sans activité est oublié (mémoire). */
const LIKE_ROOM_TTL_MS = 2 * 60 * 60 * 1000;

interface LikeRoom {
  total: number;
  lastByKey: Map<string, number>;
  /** Clés ayant DÉJÀ aimé : un seul « j'aime » par personne et par live. */
  likedKeys: Set<string>;
  touchedAt: number;
}

const rooms = new Map<string, LikeRoom>();

function openRoom(liveId: string, now: number): LikeRoom {
  const existing = rooms.get(liveId);
  if (existing) {
    existing.touchedAt = now;
    return existing;
  }
  const created: LikeRoom = {
    total: 0,
    lastByKey: new Map(),
    likedKeys: new Set(),
    touchedAt: now,
  };
  rooms.set(liveId, created);
  return created;
}

/** Purge paresseuse : évite que la mémoire grossisse indéfiniment. */
function purge(now: number): void {
  for (const [liveId, room] of rooms) {
    if (now - room.touchedAt > LIKE_ROOM_TTL_MS) rooms.delete(liveId);
  }
}

export function getLikes(liveId: string): number {
  return rooms.get(liveId)?.total ?? 0;
}

/**
 * Ajoute un « j'aime ». **UNE SEULE FOIS par personne et par live.**
 * Retours : `ok: false, reason: "already"` si la clé a déjà aimé,
 * `reason: "rate"` si l'appel arrive trop vite (double-clic).
 */
export function addLike(
  liveId: string,
  key: string,
  now = Date.now(),
): { ok: boolean; total: number; reason?: "already" | "rate" } {
  purge(now);

  const room = openRoom(liveId, now);

  if (room.likedKeys.has(key)) {
    return { ok: false, total: room.total, reason: "already" };
  }

  const last = room.lastByKey.get(key);
  if (typeof last === "number" && now - last < LIKE_MIN_INTERVAL_MS) {
    return { ok: false, total: room.total, reason: "rate" };
  }

  room.lastByKey.set(key, now);
  room.likedKeys.add(key);
  if (room.total < LIKE_MAX_TOTAL) room.total += 1;

  return { ok: true, total: room.total };
}
