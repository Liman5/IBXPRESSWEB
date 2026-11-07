/**
 * IBXpress – Notifications : digests quotidiens (module PUR, P7).
 *
 * Un digest regroupe les notifications MARKETING d'une journée en un seul envoi.
 * Objectif : ne jamais dépasser le quota, tout en ne perdant rien.
 *
 * Aucune entrée/sortie ici : la tâche planifiée fournit la date et l'heure.
 */

/** Heure locale à partir de laquelle un digest peut partir. */
export const DIGEST_SEND_HOUR = 18;

export interface DigestCandidate {
  eventKey: string;
  category: string;
  title: string;
  createdAt: string;
}

export interface DigestPlan {
  shouldSend: boolean;
  count: number;
  title: string;
  body: string;
  reason?: string;
}

/** Clé d'anti-doublon d'un digest (une par jour et par catégorie). */
export function digestKeyFor(category: string): string {
  return `digest:${String(category ?? "marketing").trim().toLowerCase()}`;
}

/** Date locale `AAAA-MM-JJ` (fuseau du serveur). */
export function localDay(now: Date = new Date()): string {
  const year = now.getFullYear();
  const month = `${now.getMonth() + 1}`.padStart(2, "0");
  const day = `${now.getDate()}`.padStart(2, "0");
  return `${year}-${month}-${day}`;
}

/**
 * Faut-il envoyer le digest maintenant ?
 * @param lastSentOn dernier jour d'envoi (`AAAA-MM-JJ`) ou null
 */
export function shouldSendDigest(input: {
  lastSentOn: string | null;
  candidates: readonly DigestCandidate[];
  now?: Date;
  sendHour?: number;
}): { send: boolean; reason?: string } {
  const now = input.now ?? new Date();
  const sendHour = input.sendHour ?? DIGEST_SEND_HOUR;
  const day = localDay(now);

  if (input.candidates.length === 0) return { send: false, reason: "empty" };
  if (input.lastSentOn === day) return { send: false, reason: "already_sent" };
  if (now.getHours() < sendHour) return { send: false, reason: "too_early" };

  return { send: true };
}

/** Texte du digest (jamais de contenu de message privé). */
export function buildDigest(plan: readonly DigestCandidate[]): DigestPlan {
  const count = plan.length;
  if (count === 0) {
    return {
      shouldSend: false,
      count: 0,
      title: "Sélection du jour",
      body: "Rien de nouveau aujourd'hui.",
      reason: "empty",
    };
  }

  const categories = new Set(plan.map((item) => item.category));
  const title = categories.has("promotions")
    ? "Promotions du jour"
    : categories.has("followed_sellers")
      ? "Nouveautés de vos vendeurs"
      : "Sélection du jour";

  return {
    shouldSend: true,
    count,
    title,
    body:
      count === 1
        ? plan[0].title
        : `${count} nouveautés vous attendent sur IBXpress.`,
  };
}

/** Regroupe des candidats par catégorie (une entrée de digest par catégorie). */
export function groupByCategory(
  plan: readonly DigestCandidate[],
): Map<string, DigestCandidate[]> {
  const map = new Map<string, DigestCandidate[]>();
  for (const item of plan) {
    const list = map.get(item.category) ?? [];
    list.push(item);
    map.set(item.category, list);
  }
  return map;
}
