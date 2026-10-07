/**
 * IBXpress – Livraison : délai de reprise d'une mission (§6, §12, §20.5).
 *
 * RÈGLE MÉTIER : le livreur qui a libéré une mission (« je ne peux plus
 * récupérer le colis ») ou qui l'a refusée ne peut pas la reprendre avant 24 h.
 * La mission reste VISIBLE dans son espace ; c'est l'ACCEPTATION qui est
 * refusée, avec la date de reprise.
 *
 * Ce module ne décide RIEN : la décision est prise en BASE par
 * `public.delivery_driver_retake_blocked_until` (migration
 * `prisma/sql/49_driver_retake_cooldown.sql`), qui renvoie la date limite
 * exacte. Ici on ne fait que la présenter (date et phrase lisibles) : c'est du
 * texte, jamais une seconde implémentation de la règle. Si la base dit
 * « pas bloqué », rien n'est bloqué côté interface.
 */

/**
 * Durée du délai de reprise, en heures. À maintenir alignée sur l'intervalle
 * utilisé par la migration 49 (`INTERVAL '24 hours'`) : cette valeur ne sert
 * qu'à rédiger le message affiché, jamais à calculer un blocage.
 */
export const DRIVER_MISSION_RETAKE_COOLDOWN_HOURS = 24;

/**
 * Code machine renvoyé par la base dans l'erreur d'acceptation :
 * `CONFLIT_LIVRAISON: RETAKE_TOO_SOON|<epoch>` (`epoch` = secondes UTC).
 * Le format est volontairement stable et sans texte : le message affiché au
 * livreur est rédigé ici, en français.
 */
export const RETAKE_TOO_SOON_CODE = "RETAKE_TOO_SOON";

/** Séparateur entre le code et sa valeur. */
const CODE_SEPARATOR = "|";

type DateLike = string | number | Date | null | undefined;

/** Convertit une valeur de la base (ISO 8601 ou epoch en secondes) en Date. */
function toDate(value: DateLike): Date | null {
  if (value === null || value === undefined) return null;

  if (value instanceof Date) {
    return Number.isNaN(value.getTime()) ? null : value;
  }

  if (typeof value === "number") {
    const fromEpoch = new Date(value * 1000);
    return Number.isNaN(fromEpoch.getTime()) ? null : fromEpoch;
  }

  const text = value.trim();
  if (text.length === 0) return null;

  // Epoch en secondes (ex. « 1790000000 ») ou date ISO (« 2026-09-26T14:30:00+00:00 »).
  const date = /^\d+$/.test(text) ? new Date(Number(text) * 1000) : new Date(text);
  return Number.isNaN(date.getTime()) ? null : date;
}

/**
 * Le livreur est-il encore bloqué sur CETTE mission ?
 * `blockedUntil` est la date renvoyée par la base : `null` = reprise libre.
 */
export function isMissionRetakeBlocked(blockedUntil: DateLike, now: Date = new Date()): boolean {
  const limit = toDate(blockedUntil);
  if (!limit) return false;
  return limit.getTime() > now.getTime();
}

/** « 26/09/2026 à 14:30 » (heure locale) ; `null` si la date est illisible. */
export function formatRetakeBlockedUntil(blockedUntil: DateLike): string | null {
  const limit = toDate(blockedUntil);
  if (!limit) return null;

  const day = limit.toLocaleDateString("fr-FR");
  const time = limit.toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" });
  return `${day} à ${time}`;
}

function cooldownLabel(): string {
  return `${DRIVER_MISSION_RETAKE_COOLDOWN_HOURS} heures`;
}

/**
 * Mention affichée dans la liste des missions disponibles pour une mission que
 * le livreur a libérée ou refusée. `null` = aucune mention (reprise libre).
 */
export function retakeBlockedNotice(blockedUntil: DateLike, now: Date = new Date()): string | null {
  if (!isMissionRetakeBlocked(blockedUntil, now)) return null;

  const label = formatRetakeBlockedUntil(blockedUntil);
  return label
    ? `Vous avez libéré ou refusé cette mission il y a moins de ${cooldownLabel()} : ` +
        `vous pourrez la reprendre à partir du ${label}.`
    : `Vous avez libéré ou refusé cette mission il y a moins de ${cooldownLabel()} : ` +
        `l'acceptation sera refusée jusqu'à la fin de ce délai.`;
}

/**
 * Date limite contenue dans une erreur d'acceptation renvoyée par la base.
 * `null` si le détail ne correspond pas à un blocage de reprise (ou s'il est
 * illisible).
 */
export function parseRetakeTooSoonDetail(detail: string): Date | null {
  const trimmed = detail.trim();
  if (!trimmed.startsWith(RETAKE_TOO_SOON_CODE)) return null;

  const rawValue = trimmed.split(CODE_SEPARATOR)[1] ?? "";
  return toDate(rawValue);
}

/**
 * Message final affiché au livreur quand la base refuse l'acceptation pour
 * délai de reprise (HTTP 409). `null` si le détail n'est pas ce code : dans ce
 * cas l'appelant conserve le message brut de la base.
 */
export function describeRetakeTooSoon(detail: string): string | null {
  const trimmed = detail.trim();
  if (!trimmed.startsWith(RETAKE_TOO_SOON_CODE)) return null;

  const label = formatRetakeBlockedUntil(parseRetakeTooSoonDetail(trimmed));
  return label
    ? `Vous avez libéré ou refusé cette mission il y a moins de ${cooldownLabel()}. ` +
        `Reprise possible à partir du ${label}.`
    : `Vous avez libéré ou refusé cette mission il y a moins de ${cooldownLabel()}. ` +
        `Elle redeviendra accessible après ce délai.`;
}
