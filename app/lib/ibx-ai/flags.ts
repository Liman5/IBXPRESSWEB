/**
 * IBXpress – IBX AI : drapeau d'activation de l'atelier (SERVEUR uniquement).
 *
 * Ce module est VOLONTAIREMENT isolé : il ne lit ni ne modifie
 * `app/lib/ai/**` (IBX AI Core existant) et n'ajoute aucune dépendance.
 *
 * MÉCANISME RETENU (phase 0)
 *   Variable d'environnement `IBX_AI_WORKSPACE_ENABLED`, lue À CHAQUE REQUÊTE
 *   (la page est en rendu dynamique). Compatible avec la convention déjà
 *   utilisée par le live (`LIVE_ENABLED` dans `app/lib/live/config.ts`).
 *
 * DIFFÉRENCE ASSUMÉE AVEC LE LIVE
 *   - `LIVE_ENABLED` : DÉSACTIVÉ par défaut (fonctionnalité sensible).
 *   - `IBX_AI_WORKSPACE_ENABLED` : ACTIVÉ par défaut, car en phase 0 il ne
 *     s'agit que d'une coquille visuelle SANS aucun appel IA. Pour couper
 *     l'accès, il suffit de la définir à `0`, `false`, `no` ou `off`.
 *
 * LIMITES DOCUMENTÉES (à lire avant de promettre une « coupure instantanée »)
 *   1. Ce drapeau n'est PAS dynamique : il vit dans l'environnement du serveur.
 *      Changer la valeur sur l'hébergeur (Vercel) impose un NOUVEAU DÉPLOIEMENT
 *      pour être pris en compte. Ce n'est donc pas un interrupteur sans
 *      redéploiement.
 *   2. Un interrupteur dynamique (base de données) arrivera en phase 8 avec la
 *      table `ibx_ai_feature_flags` et le centre de contrôle IBX AI.
 *   3. Aucune table n'est créée ici : pas de migration pour une coquille.
 *
 * BARRIÈRE SERVEUR
 *   `assertIbxAiEnabled()` est prévue pour TOUTES les futures routes
 *   `/api/ibx-ai/**` : une route ajoutée demain qui oublierait le drapeau
 *   échouera de toute façon avec un 503 explicite.
 */

import { HttpError } from "../http";

/** Route publique de l'atelier (une seule source de vérité). */
export const IBX_AI_WORKSPACE_PATH = "/ai";

/** Nom de la variable d'environnement (aucune valeur n'est écrite dans le code). */
export const IBX_AI_WORKSPACE_ENV = "IBX_AI_WORKSPACE_ENABLED";

/**
 * L'atelier IBX AI est-il ouvert ?
 *
 * Défaut : OUVERT (coquille de la phase 0, sans aucun appel IA).
 * Seule une valeur explicite de désactivation ferme l'accès.
 */
export function isIbxAiWorkspaceEnabled(): boolean {
  const raw = (process.env.IBX_AI_WORKSPACE_ENABLED ?? "").trim().toLowerCase();
  if (raw === "0" || raw === "false" || raw === "no" || raw === "off") return false;
  return true;
}

/** Message unique affiché (page) et renvoyé (API) quand l'atelier est fermé. */
export const IBX_AI_DISABLED_MESSAGE =
  "IBX AI n'est pas disponible pour le moment. Cette fonctionnalité sera ouverte prochainement.";

/**
 * Barrière serveur : à appeler au début de chaque route `/api/ibx-ai/**`.
 * Répond 503 avec un code stable (`ibx_ai_disabled`) plutôt que de laisser
 * passer une requête sans contrôle.
 */
export function assertIbxAiEnabled(): void {
  if (!isIbxAiWorkspaceEnabled()) {
    throw new HttpError(503, IBX_AI_DISABLED_MESSAGE, { code: "ibx_ai_disabled" });
  }
}
