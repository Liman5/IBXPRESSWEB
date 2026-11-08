/**
 * IBXpress – Notifications : « NE PAS DÉRANGER » (module PUR, P8).
 *
 * Plage horaire silencieuse (par défaut 21 h → 8 h, décision §16-7 de
 * docs/NOTIFICATIONS_ARCHITECTURE.md). Règles NON négociables :
 *   - le CRITIQUE (paiement, sécurité) passe TOUJOURS, même en pleine plage ;
 *   - seule la push est reportée : la CLOCHE garde tout (rien n'est perdu) ;
 *   - la plage est calculée en heure LOCALE de l'utilisateur (décalage stocké),
 *     et peut traverser minuit (`start > end`).
 *
 * Aucune dépendance à Next, Supabase ou au réseau : ce fichier est testable.
 */

import type { NotificationChannel, NotificationRuleLevel } from "./catalog";

export interface QuietHoursSettings {
  /** false = l'utilisateur refuse le silence (les push passent la nuit). */
  enabled: boolean;
  /** Heure locale de début du silence (0–23). */
  startHour: number;
  /** Heure locale de fin du silence (0–23, exclue). */
  endHour: number;
  /** Décalage local en minutes (UTC+1 → 60, UTC−2 → −120). */
  offsetMinutes: number;
}

/** Valeur par défaut décidée dans le cahier des charges (21 h – 8 h). */
export const DEFAULT_QUIET_HOURS: QuietHoursSettings = {
  enabled: true,
  startHour: 21,
  endHour: 8,
  offsetMinutes: 0,
};

/** Bornes acceptées pour le décalage horaire (± 14 h). */
export const MIN_OFFSET_MINUTES = -720;
export const MAX_OFFSET_MINUTES = 840;

/** Heure ramenée dans l'intervalle 0–23 (valeur finale sûre). */
export function normalizeHour(value: unknown, fallback = 0): number {
  const hour = Math.trunc(Number(value));
  if (!Number.isFinite(hour)) return fallback;
  return Math.min(Math.max(hour, 0), 23);
}

/** Décalage borné à ± 14 h, arrondi à la minute. */
export function normalizeOffset(value: unknown): number {
  const offset = Math.trunc(Number(value));
  if (!Number.isFinite(offset)) return 0;
  return Math.min(Math.max(offset, MIN_OFFSET_MINUTES), MAX_OFFSET_MINUTES);
}

/** Date « décalée » dont les getters UTC donnent l'heure locale de l'utilisateur. */
function localClock(now: Date, offsetMinutes: number): Date {
  return new Date(now.getTime() + normalizeOffset(offsetMinutes) * 60_000);
}

/** Heure locale (0–23) à un instant donné. */
export function localHour(now: Date, offsetMinutes = 0): number {
  return localClock(now, offsetMinutes).getUTCHours();
}

/**
 * L'instant tombe-t-il dans la plage silencieuse ?
 * `start === end` = plage vide (aucun silence) ; `start > end` traverse minuit.
 */
export function isQuietHours(now: Date, settings: QuietHoursSettings | null | undefined): boolean {
  if (!settings || settings.enabled !== true) return false;

  const start = normalizeHour(settings.startHour, DEFAULT_QUIET_HOURS.startHour);
  const end = normalizeHour(settings.endHour, DEFAULT_QUIET_HOURS.endHour);
  if (start === end) return false;

  const hour = localHour(now, settings.offsetMinutes);
  return start < end ? hour >= start && hour < end : hour >= start || hour < end;
}

/**
 * Prochain instant où la push peut repartir (fin de plage), ou `null` si l'on
 * n'est pas dans la plage. Utilisé pour journaliser « reporté jusqu'à … ».
 */
export function quietHoursResumeAt(
  now: Date,
  settings: QuietHoursSettings | null | undefined,
): Date | null {
  if (!isQuietHours(now, settings)) return null;

  const offset = normalizeOffset(settings?.offsetMinutes);
  const end = normalizeHour(settings?.endHour, DEFAULT_QUIET_HOURS.endHour);
  const local = localClock(now, offset);

  const candidate = new Date(
    Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), local.getUTCDate(), end, 0, 0, 0),
  );
  /* Fin déjà passée dans la journée locale ⇒ la plage se termine demain. */
  if (candidate.getTime() <= local.getTime()) {
    candidate.setUTCDate(candidate.getUTCDate() + 1);
  }

  return new Date(candidate.getTime() - offset * 60_000);
}

/** Libellé lisible (« Silence de 21 h à 8 h »). */
export function describeQuietHours(settings: QuietHoursSettings | null | undefined): string {
  if (!settings || settings.enabled !== true) return "Aucune plage de silence";
  const start = normalizeHour(settings.startHour, DEFAULT_QUIET_HOURS.startHour);
  const end = normalizeHour(settings.endHour, DEFAULT_QUIET_HOURS.endHour);
  if (start === end) return "Aucune plage de silence";
  return `Silence de ${start} h à ${end} h`;
}

/* ─────────────────────────── Application au plan ─────────────────────────── */

export interface QuietHoursOutcome {
  /** Canaux conservés (la cloche n'est jamais retirée). */
  channels: NotificationChannel[];
  /** true = la push a été reportée à la fin de la plage. */
  pushDeferred: boolean;
  /** Fin de plage (ISO) quand la push est reportée. */
  resumeAt: string | null;
}

/**
 * Retire la push d'un envoi pendant la plage silencieuse.
 *
 * RÈGLE PRODUIT (corrigée) : seules les notifications **MARKETING** sont mises en
 * silence la nuit. Une commande, une livraison, un paiement, une alerte de
 * sécurité ou **un message de chat** sont des informations importantes : les
 * taire la nuit revenait à faire croire que le service ne fonctionnait plus
 * (11 heures de silence constatées en production).
 *
 * Le critique est, comme avant, intégralement épargné.
 */
export function applyQuietHours(input: {
  channels: readonly NotificationChannel[];
  level: NotificationRuleLevel;
  settings: QuietHoursSettings | null | undefined;
  now?: Date;
}): QuietHoursOutcome {
  const unchanged: QuietHoursOutcome = {
    channels: [...input.channels],
    pushDeferred: false,
    resumeAt: null,
  };

  /* Critique : jamais de silence (paiement, sécurité). */
  if (input.level === "critical") return unchanged;
  /* Transactionnel et conversationnel : toujours alertés, même la nuit. */
  if (input.level !== "marketing") return unchanged;
  if (!input.channels.includes("push")) return unchanged;

  const now = input.now ?? new Date();
  if (!isQuietHours(now, input.settings)) return unchanged;

  const resumeAt = quietHoursResumeAt(now, input.settings);
  return {
    channels: input.channels.filter((channel) => channel !== "push"),
    pushDeferred: true,
    resumeAt: resumeAt ? resumeAt.toISOString() : null,
  };
}

/* ─────────────────────────── Validation (API) ────────────────────────────── */

export interface QuietHoursParseResult {
  ok: boolean;
  value: QuietHoursSettings;
  reason?: string;
}

/**
 * Valide et normalise un réglage reçu du client.
 * Refus explicite si les heures sont invalides ou identiques (plage vide) :
 * mieux vaut refuser que d'appliquer un silence inattendu.
 */
export function parseQuietHoursSettings(raw: unknown): QuietHoursParseResult {
  const fallback: QuietHoursSettings = { ...DEFAULT_QUIET_HOURS };
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) {
    return { ok: false, value: fallback, reason: "Réglage « Ne pas déranger » invalide." };
  }

  const input = raw as Record<string, unknown>;
  const enabled = typeof input.enabled === "boolean" ? input.enabled : true;

  const start = Math.trunc(Number(input.startHour ?? DEFAULT_QUIET_HOURS.startHour));
  const end = Math.trunc(Number(input.endHour ?? DEFAULT_QUIET_HOURS.endHour));

  if (!Number.isInteger(start) || start < 0 || start > 23) {
    return { ok: false, value: fallback, reason: "L'heure de début doit être entre 0 et 23." };
  }
  if (!Number.isInteger(end) || end < 0 || end > 23) {
    return { ok: false, value: fallback, reason: "L'heure de fin doit être entre 0 et 23." };
  }
  if (start === end) {
    return {
      ok: false,
      value: fallback,
      reason: "Les heures de début et de fin doivent être différentes.",
    };
  }

  return {
    ok: true,
    value: {
      enabled,
      startHour: start,
      endHour: end,
      offsetMinutes: normalizeOffset(input.offsetMinutes),
    },
  };
}
