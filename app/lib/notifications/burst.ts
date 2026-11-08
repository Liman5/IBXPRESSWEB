/**
 * IBXpress – Notifications : ANTI-RAFALE du chat (module PUR).
 *
 * PHILOSOPHIE (décidée avec le propriétaire) :
 *   - un message NORMAL du chat doit TOUJOURS produire une alerte immédiate ;
 *   - la protection n'existe que pour un débit ANORMAL (flood, script, robot) ;
 *   - elle ne « supprime » jamais l'information : la cloche porte le nombre RÉEL
 *     de messages non lus, et un digest de rattrapage est mis en file.
 *
 * Le seuil ne s'applique donc PAS au 2ᵉ message : les messages 1 à 7 sonnent
 * normalement. Seul un dépassement de `BURST_THRESHOLD` messages du MÊME
 * expéditeur en `BURST_WINDOW_MS` déclenche la consolidation.
 *
 * L'état de rafale est DURABLE : il vit dans `notification_outbox` (une ligne par
 * conversation). Ce module ne décide donc qu'à partir de faits fournis par
 * l'appelant — aucun minuteur, aucune mémoire de processus.
 */

/**
 * Seuil de FLOOD (et non « rythme de conversation »).
 *
 * Exigence produit réaffirmée : un message de chat doit TOUJOURS produire une
 * alerte. La consolidation ne doit exister que pour un comportement
 * mécanique (script, robot, inondation). 20 messages en 60 s depuis le MÊME
 * expéditeur = 1 toutes les 3 s en continu : impossible pour un humain qui
 * écrit, évident pour un automate.
 *
 * (Historique : un seuil à 8 coupait des conversations normales — comportement
 * refusé par le propriétaire du produit.)
 */
export const BURST_THRESHOLD = 20;

/** Fenêtre d'observation de la vélocité. */
export const BURST_WINDOW_MS = 60_000;

/** Calme nécessaire pour considérer la rafale terminée. */
export const BURST_CALM_MS = 60_000;

/**
 * Destinataire considéré présent dans le fil.
 *
 * Réduit à 30 s (au lieu de 2 min) : être passé dans le chat il y a une minute ne
 * signifie pas être en train de lire. Seul un message envoyé pendant que la
 * personne regarde vraiment le fil peut être silencieux.
 */
export const ACTIVE_READ_MS = 30_000;

/** Durée de vie d'un digest en attente (au-delà : annulé, motif conservé). */
export const DIGEST_TTL_MS = 30 * 60_000;

export type ChatAlertAction =
  /** push immédiate (comportement normal) */
  | "send"
  /** le destinataire est dans le fil : aucune alerte */
  | "silent_active"
  /** rafale en cours : cloche mise à jour, pas de push */
  | "consolidate"
  /** rafale terminée : une push de rattrapage (ou rien si déjà lu) */
  | "digest"
  /** rien à alerter (aucun message non lu) */
  | "none";

export type ChatAlertReason =
  | "normal"
  | "recipient_active"
  | "burst"
  | "burst_ended"
  | "nothing_unread";

export interface ChatAlertInput {
  now?: Date;
  /** Dernière lecture du destinataire (ISO) ; null = jamais lu. */
  lastReadAt?: string | null;
  /** Messages du MÊME expéditeur dans la fenêtre, message courant inclus. */
  recentFromSender: number;
  /** Nombre RÉEL de messages non lus pour ce destinataire. */
  unreadForRecipient: number;
  /** Un digest est déjà en file pour ce fil (état durable en base). */
  digestPending: boolean;
  /** Le calme requis est écoulé depuis le dernier message consolidé. */
  calmElapsed: boolean;
}

export interface ChatAlertDecision {
  action: ChatAlertAction;
  reason: ChatAlertReason;
  /** Nombre de messages non lus à afficher (jamais un compteur aveugle). */
  groupCount: number;
}

/** Le destinataire lit-il ce fil en ce moment ? */
export function isRecipientActive(
  lastReadAt: string | null | undefined,
  now: Date = new Date(),
): boolean {
  if (!lastReadAt) return false;
  const read = Date.parse(lastReadAt);
  if (!Number.isFinite(read)) return false;
  return now.getTime() - read < ACTIVE_READ_MS;
}

/**
 * Décide du sort d'UN message de chat pour UN destinataire.
 *
 * Ordre des règles (jamais contournable) :
 *   1. destinataire actif            → silence (il a le fil sous les yeux) ;
 *   2. aucun message non lu          → rien à alerter ;
 *   3. digest en file + calme écoulé → RATTRAPAGE (une seule push) ;
 *   4. digest en file (rafale)       → consolidation, pas de push ;
 *   5. vélocité ≥ seuil              → début de rafale (consolidation) ;
 *   6. sinon                         → PUSH IMMÉDIATE (cas normal, 1→7).
 */
export function decideChatAlert(input: ChatAlertInput): ChatAlertDecision {
  const now = input.now ?? new Date();
  const unread = Math.max(0, Math.trunc(input.unreadForRecipient));
  const recent = Math.max(1, Math.trunc(input.recentFromSender));

  /* 1. La personne est dans le fil : aucune alerte (la cloche est déjà à jour). */
  if (isRecipientActive(input.lastReadAt, now)) {
    return { action: "silent_active", reason: "recipient_active", groupCount: unread };
  }

  /* 2. Rien de non lu : rien à faire, et surtout aucune push vide. */
  if (unread <= 0) {
    return { action: "none", reason: "nothing_unread", groupCount: 0 };
  }

  /* 3. Rafale terminée (calme écoulé, débit revenu à la normale) → rattrapage. */
  if (input.digestPending && input.calmElapsed && recent < BURST_THRESHOLD) {
    return { action: "digest", reason: "burst_ended", groupCount: unread };
  }

  /* 4. Rafale toujours en cours : consolidation, la cloche porte le compte réel. */
  if (input.digestPending) {
    return { action: "consolidate", reason: "burst", groupCount: unread };
  }

  /* 5. Début de rafale : débit anormal détecté (jamais au 2ᵉ message). */
  if (recent >= BURST_THRESHOLD) {
    return { action: "consolidate", reason: "burst", groupCount: unread };
  }

  /* 6. Cas normal : chaque message mérite sa push. */
  return { action: "send", reason: "normal", groupCount: unread };
}

/** Prochaine tentative du digest (dans `BURST_CALM_MS`). */
export function digestNextAttemptAt(now: Date = new Date()): string {
  return new Date(now.getTime() + BURST_CALM_MS).toISOString();
}

/** Expiration du digest (au-delà, il est annulé — jamais envoyé en retard). */
export function digestExpireAt(now: Date = new Date()): string {
  return new Date(now.getTime() + DIGEST_TTL_MS).toISOString();
}
