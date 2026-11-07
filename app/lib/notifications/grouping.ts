/**
 * IBXpress – Notifications : REGROUPEMENT (module PUR).
 *
 * Sans regroupement, suivre 100 vendeurs = 300 push. Ici on décide :
 *   - quelle clé de groupe utiliser (ex. `product-follow`) ;
 *   - à partir de combien d'occurrences on regroupe ;
 *   - quel texte afficher pour un groupe.
 */

import { findNotificationEvent } from "./catalog";

/** Seuil de regroupement (occurrences dans la fenêtre). */
export const GROUP_THRESHOLD = 3;

/** Fenêtre de regroupement par défaut, en minutes. */
export const GROUP_WINDOW_MINUTES = 30;

/** Clé de groupe d'un événement + paramètres (null = pas de regroupement). */
export function groupingKey(
  eventKey: string,
  params: Record<string, unknown> = {},
): string | null {
  const spec = findNotificationEvent(eventKey);
  if (!spec?.groupKey) return null;

  /* Certains groupes sont plus fins : un chat par conversation, une promo par
     campagne. Le paramètre `groupSuffix` reste optionnel. */
  const suffix = typeof params.groupSuffix === "string" ? params.groupSuffix.trim() : "";
  return suffix.length > 0 ? `${spec.groupKey}:${suffix}` : spec.groupKey;
}

/** Faut-il regrouper au lieu d'envoyer individuellement ? */
export function shouldGroup(occurrences: number): boolean {
  return occurrences >= GROUP_THRESHOLD;
}

/**
 * Texte d'un groupe. Toujours AU MOINS un titre et un corps : jamais de
 * notification vide si le libellé est inconnu.
 */
export function buildGroupedCopy(
  eventKey: string,
  count: number,
): { title: string; body: string } {
  const total = Math.max(1, Math.trunc(count));

  switch (eventKey) {
    case "product.new_from_followed_seller":
      return {
        title: "Nouveautés de vos vendeurs",
        body: `${total} nouveaux produits sont disponibles chez les vendeurs que vous suivez.`,
      };
    case "product.back_in_stock":
      return {
        title: "De retour en stock",
        body: `${total} produits que vous suiviez sont de nouveau disponibles.`,
      };
    case "product.price_dropped":
      return {
        title: "Baisse de prix",
        body: `${total} produits que vous suivez ont baissé de prix.`,
      };
    case "chat.message_received":
    case "chat.order_message":
      return {
        title: "Nouveaux messages",
        /* Jamais le CONTENU du message : seulement le nombre. */
        body: `${total} nouveaux messages vous attendent.`,
      };
    case "promo.started":
    case "campaign.offer":
      return {
        title: "Promotions du jour",
        body: `${total} promotions sont en cours sur IBXpress.`,
      };
    case "live.started":
      return {
        title: "Vos vendeurs sont en direct",
        body: `${total} vendeurs que vous suivez sont en direct.`,
      };
    case "recommendation.digest":
      return {
        title: "Sélection du jour",
        body: `${total} produits choisis pour vous.`,
      };
    case "system.announcement":
      return {
        title: "Annonces IBXpress",
        body: `${total} nouvelles annonces.`,
      };
    default:
      return {
        title: "Nouvelles notifications",
        body: `${total} événements vous concernant.`,
      };
  }
}
