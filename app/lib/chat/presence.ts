/**
 * IBXpress – Chat : présence de l'interlocuteur (module PUR).
 *
 * DEMANDE PRODUIT : dans l'en-tête du fil, montrer le NOM, puis « En ligne » ou
 * la DERNIÈRE activité (« Vu il y a 5 min », « Vu hier à 21:14 ») — jamais un
 * « En direct » technique qui ne parle pas à l'utilisateur.
 *
 * SOURCE DE VÉRITÉ : `conversations.seller_last_read_at` / `buyer_last_read_at`
 * (la dernière fois que l'interlocuteur a ouvert ce fil). On n'invente pas une
 * présence temps réel que le serveur ne mesure pas.
 */

/** Fenêtre pendant laquelle l'interlocuteur est considéré « en ligne ». */
export const ONLINE_WINDOW_MS = 2 * 60_000;

export interface Presence {
  online: boolean;
  label: string;
}

function two(value: number): string {
  return value < 10 ? `0${value}` : String(value);
}

function clock(date: Date): string {
  return `${two(date.getHours())}:${two(date.getMinutes())}`;
}

function sameDay(a: Date, b: Date): boolean {
  return (
    a.getDate() === b.getDate() &&
    a.getMonth() === b.getMonth() &&
    a.getFullYear() === b.getFullYear()
  );
}

/**
 * Libellé de présence à partir de la dernière activité connue.
 * @param lastSeenAt date ISO (null = jamais vu / inconnu)
 */
export function formatPresence(
  lastSeenAt: string | null | undefined,
  now: Date = new Date(),
): Presence {
  if (!lastSeenAt) return { online: false, label: "Hors ligne" };

  const seen = new Date(lastSeenAt);
  if (Number.isNaN(seen.getTime())) return { online: false, label: "Hors ligne" };

  const elapsed = now.getTime() - seen.getTime();
  if (elapsed < 0) return { online: true, label: "En ligne" };
  if (elapsed < ONLINE_WINDOW_MS) return { online: true, label: "En ligne" };

  const minutes = Math.floor(elapsed / 60_000);
  if (minutes < 60) {
    return { online: false, label: `Vu il y a ${minutes} min` };
  }

  if (sameDay(seen, now)) {
    return { online: false, label: `Vu à ${clock(seen)}` };
  }

  const yesterday = new Date(now);
  yesterday.setDate(now.getDate() - 1);
  if (sameDay(seen, yesterday)) {
    return { online: false, label: `Vu hier à ${clock(seen)}` };
  }

  return {
    online: false,
    label: `Vu le ${two(seen.getDate())}/${two(seen.getMonth() + 1)}/${seen.getFullYear()}`,
  };
}
