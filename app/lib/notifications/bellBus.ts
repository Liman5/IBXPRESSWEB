/**
 * IBXpress – Cloche : bus d'événements navigateur.
 *
 * POURQUOI : la pastille de l'en-tête est présente sur toutes les pages et se
 * contentait d'un sondage lent (120 s). Résultat vécu : « le compteur reste à 1
 * pendant 3 minutes après avoir tout lu ». Ici, la page /notifications signale
 * immédiatement ce qu'elle vient de faire (tout lire, masquer) et la pastille se
 * met à jour sans attendre le prochain sondage.
 */

const EVENT_NAME = "ibx:notifications-changed";

/** Signale un changement (lecture, suppression, nouvelle notification). */
export function notifyBellChanged(): void {
  if (typeof window === "undefined") return;
  window.dispatchEvent(new Event(EVENT_NAME));
}

/** Écoute les changements. Retourne la fonction de désabonnement. */
export function subscribeBellChanged(listener: () => void): () => void {
  if (typeof window === "undefined") return () => undefined;

  const handler = (): void => listener();
  window.addEventListener(EVENT_NAME, handler);
  return () => window.removeEventListener(EVENT_NAME, handler);
}
