"use client";

/**
 * IBXpress – Session : obtenir un jeton VALIDE (et non « un jeton qui existe »).
 *
 * LE PROBLÈME RÉELLEMENT OBSERVÉ
 *   La connexion semblait perdue alors que l'utilisateur était bien connecté. Cause :
 *   `supabase.auth.getSession()` renvoie la session STOCKÉE — y compris avec un
 *   jeton DÉJÀ EXPIRÉ. Le rafraîchissement automatique de supabase-js repose sur un
 *   minuteur : sur un onglet mis en veille (téléphone, ordinateur portable refermé,
 *   onglet en arrière-plan longtemps), ce minuteur ne se déclenche pas à temps.
 *   L'application envoyait donc un jeton périmé à ses propres routes, qui
 *   répondaient 401 « Connectez-vous » — alors que l'interface, elle, se souvenait
 *   du compte connecté. D'où l'impression d'un bug aléatoire.
 *
 * CE MODULE CORRIGE CELA
 *   * il rafraîchit le jeton AVANT son expiration (marge de sécurité) ;
 *   * il ne rafraîchit jamais pour rien (le rafraîchissement est un appel réseau) ;
 *   * et il fournit `refreshAccessToken()` pour REJOUER une requête refusée en 401.
 */

import { supabase } from "../supabaseClient";

/** Marge de sécurité : on renouvelle 60 s avant l'expiration réelle. */
export const TOKEN_REFRESH_MARGIN_SECONDS = 60;

/**
 * Le jeton doit-il être renouvelé ? (PUR, testable.)
 *
 * Une échéance INCONNUE (`null`) ne force rien : on ne déclenche pas un appel
 * réseau sur une information absente.
 */
export function tokenNeedsRefresh(
  expiresAtSeconds: number | null | undefined,
  nowSeconds: number,
): boolean {
  if (typeof expiresAtSeconds !== "number" || !Number.isFinite(expiresAtSeconds)) return false;
  if (!Number.isFinite(nowSeconds)) return false;
  return expiresAtSeconds - nowSeconds <= TOKEN_REFRESH_MARGIN_SECONDS;
}

/** Force un renouvellement (appel réseau). `null` si impossible. */
export async function refreshAccessToken(): Promise<string | null> {
  if (!supabase) return null;
  try {
    const { data } = await supabase.auth.refreshSession();
    return data?.session?.access_token ?? null;
  } catch {
    return null;
  }
}

/**
 * Jeton d'accès utilisable MAINTENANT : renouvelé s'il est sur le point d'expirer
 * (ou déjà expiré). `null` seulement s'il n'y a réellement aucune session.
 */
export async function getFreshAccessToken(): Promise<string | null> {
  if (!supabase) return null;

  try {
    const { data } = await supabase.auth.getSession();
    const session = data?.session ?? null;
    if (!session) return null;

    const nowSeconds = Math.floor(Date.now() / 1000);
    if (tokenNeedsRefresh(session.expires_at, nowSeconds)) {
      const refreshed = await refreshAccessToken();
      // Si le renouvellement échoue (réseau coupé), on rend l'ancien jeton : la
      // route répondra 401 et l'appelant pourra réessayer — jamais d'échec muet.
      return refreshed ?? session.access_token ?? null;
    }

    return session.access_token ?? null;
  } catch {
    return null;
  }
}
