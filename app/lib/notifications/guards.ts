/**
 * IBXpress – Notifications : GARDE-FOUS (module PUR).
 *
 * Ces fonctions empêchent une mauvaise manipulation — par l'administration
 * comme par l'utilisateur — de casser un événement critique. Elles sont
 * appelées par l'API (et non par l'interface) : impossible de les contourner.
 */

import {
  findNotificationEvent,
  isCriticalLevel,
  type NotificationChannel,
  type NotificationRuleLevel,
} from "./catalog";

/** Erreur métier : l'appelant la transforme en 409 / 400 côté HTTP. */
export class NotificationRuleError extends Error {
  readonly code: string;
  constructor(code: string, message: string) {
    super(message);
    this.code = code;
    this.name = "NotificationRuleError";
  }
}

/**
 * Refuse toute modification d'un événement critique.
 * @throws NotificationRuleError (code `critical_locked`)
 */
export function assertRuleModifiable(eventKey: string): void {
  const spec = findNotificationEvent(eventKey);

  if (!spec) {
    throw new NotificationRuleError("unknown_event", "Événement de notification inconnu.");
  }
  if (isCriticalLevel(spec.level)) {
    throw new NotificationRuleError(
      "critical_locked",
      "Cet événement est critique (paiement/sécurité) : il ne peut pas être modifié.",
    );
  }
}

/**
 * Ce que l'utilisateur peut couper.
 * - critique : rien (il peut seulement marquer comme lu) ;
 * - transactionnel : push/email, jamais la cloche ;
 * - marketing : tout.
 */
export function canUserDisableChannel(
  level: NotificationRuleLevel,
  channel: NotificationChannel,
): boolean {
  if (level === "critical") return false;
  if (level === "transactional") return channel !== "in_app";
  return true;
}

/**
 * Filtre les canaux demandés par l'utilisateur en respectant le niveau.
 * Garantit qu'un événement critique conserve TOUJOURS `in_app` + `push`.
 */
export function applyUserChannelPreferences(
  level: NotificationRuleLevel,
  channels: readonly NotificationChannel[],
  preferences: { push?: boolean; email?: boolean; in_app?: boolean } = {},
): NotificationChannel[] {
  const kept = channels.filter((channel) => {
    if (channel === "in_app") return level === "critical" ? true : preferences.in_app !== false;
    if (channel === "push") return level === "critical" ? true : preferences.push !== false;
    if (channel === "email") return level === "critical" ? true : preferences.email === true;
    /* SMS : jamais en v1 (coût, aucun fournisseur configuré). */
    return false;
  });

  if (level === "critical") {
    for (const forced of ["in_app", "push"] as const) {
      if (!kept.includes(forced)) kept.push(forced);
    }
  }
  return kept;
}

/** Un canal est-il utilisable aujourd'hui ? (SMS volontairement désactivé.) */
export function isChannelSupported(channel: NotificationChannel): boolean {
  return channel === "in_app" || channel === "push" || channel === "email";
}
