/**
 * IBXpress – clé d'idempotence du checkout (Web).
 *
 * Une MÊME opération d'achat conserve la même clé (double clic, timeout,
 * réponse perdue) ; la clé est renouvelée après un SUCCÈS confirmé.
 * La garantie réelle est côté serveur (contrainte unique en base).
 *
 * Conservée en `sessionStorage` : un rechargement de page pendant un paiement
 * en cours reprend la MÊME opération au lieu d'en créer une seconde.
 */

const STORAGE_KEY = "ibx_checkout_key";

function newKey(): string {
  const cryptoObject = globalThis.crypto as { randomUUID?: () => string } | undefined;
  if (cryptoObject?.randomUUID) return cryptoObject.randomUUID();
  return `${Date.now()}-${Math.random().toString(36).slice(2, 12)}`;
}

/** Clé stable de l'opération d'achat en cours (créée au premier appel). */
export function currentCheckoutKey(): string {
  try {
    const stored = sessionStorage.getItem(STORAGE_KEY);
    if (stored && stored.length >= 8) return stored;
  } catch {
    /* stockage indisponible : clé en mémoire ci-dessous */
  }

  const key = newKey();
  try {
    sessionStorage.setItem(STORAGE_KEY, key);
  } catch {
    /* stockage indisponible : la clé reste valable pour la session JS */
  }
  return key;
}

/** Après un succès confirmé : le prochain achat aura une clé neuve. */
export function resetCheckoutKey(): void {
  try {
    sessionStorage.removeItem(STORAGE_KEY);
  } catch {
    /* ignoré */
  }
}
