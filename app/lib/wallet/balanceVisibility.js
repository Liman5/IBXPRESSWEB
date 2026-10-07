/**
 * IBXpress – MASQUE DU SOLDE (préférence LOCALE, comme le panier).
 *
 * « Masquer mon solde » est un confort personnel : on ne l'enregistre PAS sur le
 * compte (le serveur n'a rien à en faire), mais dans le stockage du navigateur /
 * du téléphone. La préférence survit donc au rechargement, et reste à chacun.
 *
 * ATTENTION : ce masque protège des regards, pas des requêtes. Le solde reste
 * chargé et le montant réel est toujours côté serveur.
 */

export const BALANCE_HIDDEN_STORAGE_KEY = "ibx_wallet_balance_hidden";

/** Le solde est-il masqué ? Lit le stockage local, jamais le réseau. */
export function readBalanceHidden(storage) {
  const store = storage !== undefined ? storage : getStorage();
  if (!store) return false;
  try {
    return store.getItem(BALANCE_HIDDEN_STORAGE_KEY) === "1";
  } catch {
    return false;
  }
}

/** Mémorise le choix. Un stockage indisponible (mode privé) n'est pas une erreur. */
export function writeBalanceHidden(hidden, storage) {
  const store = storage !== undefined ? storage : getStorage();
  if (!store) return;
  try {
    store.setItem(BALANCE_HIDDEN_STORAGE_KEY, hidden ? "1" : "0");
  } catch {
    // Préférence d'affichage uniquement : on continue sans la mémoriser.
  }
}

/**
 * Texte affiché à la place du montant.
 * On garde le nombre de chiffres (impression de continuité) sans révéler le solde.
 */
export function maskAmount(formatted) {
  const digits = String(formatted ?? "").replace(/\D/g, "").length;
  return "•".repeat(Math.max(4, Math.min(digits, 10)));
}

function getStorage() {
  try {
    if (typeof window === "undefined" || !window.localStorage) return null;
    return window.localStorage;
  } catch {
    return null;
  }
}
