/**
 * IBXpress – identifiant d'invité pour le chat du live (côté navigateur).
 *
 * Écrire un commentaire ne doit PAS exiger un compte. On conserve donc un UUID
 * local, utilisé uniquement pour appliquer la cadence anti-spam côté serveur.
 * Il n'est jamais affiché comme nom (le serveur affiche « Invité 3F2A »).
 */
const GUEST_STORAGE_KEY = "ibx-live-guest";

const UUID_PATTERN =
  /^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$/;

/** Renvoie l'identifiant d'invité, en le créant au premier passage. */
export function getLiveGuestId(): string {
  if (typeof window === "undefined") return "";

  try {
    const existing = window.localStorage.getItem(GUEST_STORAGE_KEY);
    if (existing && UUID_PATTERN.test(existing)) return existing;

    const created =
      typeof window.crypto?.randomUUID === "function"
        ? window.crypto.randomUUID()
        : // Repli : identifiant conforme au motif UUID (jamais utilisé ailleurs).
          "00000000-0000-4000-8000-" +
          Math.floor(Math.random() * 1e12)
            .toString(16)
            .padStart(12, "0")
            .slice(0, 12);

    window.localStorage.setItem(GUEST_STORAGE_KEY, created);
    return created;
  } catch {
    // Navigation privée ou stockage bloqué : identifiant de session seulement.
    return "00000000-0000-4000-8000-" + String(Date.now()).slice(-12);
  }
}
