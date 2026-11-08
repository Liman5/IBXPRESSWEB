/**
 * IBXpress – Notifications : QUOTAS ET ANTI-SPAM (module PUR).
 *
 * Entrée : la catégorie/niveau de l'événement + les compteurs de la fenêtre
 * (fournis par l'appelant, lus en base). Sortie : « envoyer » ou « différer ».
 *
 * Les événements CRITIQUES ne sont JAMAIS limités.
 */

import type { NotificationCategory, NotificationRuleLevel } from "./catalog";

export interface QuotaPolicy {
  /** Nombre maximum par heure glissante (null = illimité). */
  perHour: number | null;
  /** Nombre maximum par jour (null = illimité). */
  perDay: number | null;
  /** Espacement minimum entre deux envois de la même catégorie, en minutes. */
  minGapMinutes: number;
}

/**
 * Politique par catégorie. Volontairement conservatrice : mieux vaut différer
 * que faire désinstaller l'application.
 */
export const QUOTA_POLICY: Record<NotificationCategory, QuotaPolicy> = {
  payment: { perHour: null, perDay: null, minGapMinutes: 0 },
  security: { perHour: null, perDay: null, minGapMinutes: 0 },
  commerce: { perHour: 20, perDay: 60, minGapMinutes: 0 },
  delivery: { perHour: 20, perDay: 60, minGapMinutes: 0 },
  account_kyc: { perHour: 5, perDay: 10, minGapMinutes: 0 },
  /*
   * CHAT : conversation engagée par deux personnes, jamais du démarchage.
   * Un plafond trop bas coupait la conversation en pleine discussion : au 11ᵉ
   * message de l'heure, l'alerte était DIFFÉRÉE (donc silencieuse) alors que la
   * personne attendait une réponse. 30/h et 100/jour restent une protection
   * anti-rafale tout en laissant une vraie conversation vivante.
   */
  communication: { perHour: 30, perDay: 100, minGapMinutes: 0 },
  support: { perHour: 10, perDay: 30, minGapMinutes: 0 },
  followed_sellers: { perHour: 4, perDay: 3, minGapMinutes: 120 },
  product_alerts: { perHour: 4, perDay: 3, minGapMinutes: 120 },
  recommendations: { perHour: 1, perDay: 1, minGapMinutes: 600 },
  promotions: { perHour: 1, perDay: 2, minGapMinutes: 360 },
  system: { perHour: 2, perDay: 4, minGapMinutes: 60 },
};

export interface QuotaState {
  /** Notifications déjà envoyées à cet utilisateur dans la dernière heure. */
  countLastHour: number;
  /** … dans les dernières 24 h. */
  countLastDay: number;
  /** Date ISO du dernier envoi de cette catégorie (null = jamais). */
  lastSentAt?: string | null;
}

export interface QuotaDecision {
  allowed: boolean;
  /** true = reporter au prochain digest plutôt que jeter. */
  defer: boolean;
  reason?: "hour" | "day" | "gap";
}

function minutesSince(iso: string | null | undefined, now: Date): number | null {
  if (!iso) return null;
  const time = Date.parse(iso);
  if (!Number.isFinite(time)) return null;
  return (now.getTime() - time) / 60_000;
}

/**
 * Décide si l'on peut envoyer maintenant.
 *
 * @param level niveau de règle : `critical` court-circuite toute limite
 */
export function evaluateQuota(input: {
  category: NotificationCategory;
  level: NotificationRuleLevel;
  state: QuotaState;
  now?: Date;
}): QuotaDecision {
  if (input.level === "critical") {
    return { allowed: true, defer: false };
  }

  const policy = QUOTA_POLICY[input.category] ?? { perHour: null, perDay: null, minGapMinutes: 0 };
  const now = input.now ?? new Date();

  if (policy.perHour !== null && input.state.countLastHour >= policy.perHour) {
    return { allowed: false, defer: true, reason: "hour" };
  }
  if (policy.perDay !== null && input.state.countLastDay >= policy.perDay) {
    return { allowed: false, defer: true, reason: "day" };
  }
  if (policy.minGapMinutes > 0) {
    const elapsed = minutesSince(input.state.lastSentAt, now);
    if (elapsed !== null && elapsed < policy.minGapMinutes) {
      return { allowed: false, defer: true, reason: "gap" };
    }
  }

  return { allowed: true, defer: false };
}
