"use client";

/**
 * IBXpress – Notifications : cloche avec compteur réel (§35).
 *
 * Le compteur provient du serveur (aucune donnée inventée côté client) et la
 * page /notifications affiche le détail + le consentement par canal.
 *
 * CONSOMMATION MAÎTRISÉE (chantier « requêtes DB »)
 *   La cloche est présente sur TOUTES les pages : c'est donc le plus gros
 *   générateur de requêtes passives de la plateforme. Elle utilise le sondage
 *   sobre (`startPolling`) :
 *     * aucune requête quand l'onglet est masqué ;
 *     * rattrapage immédiat au retour sur l'onglet ;
 *     * 120 s au lieu de 60 s entre deux appels (une pastille n'a pas besoin
 *       d'être à la seconde) ;
 *     * ralentissement automatique si la route échoue.
 */

import Link from "next/link";
import { useEffect, useState } from "react";

import { startPolling } from "../../lib/client/polling";
import { deliveryApiFetch } from "../../lib/delivery/clientApi";
import type { NotificationsResponse } from "../../lib/delivery/apiTypes";

/** Cadence de la pastille : volontairement lente (elle n'est pas urgente). */
const NOTIFICATIONS_POLL_INTERVAL_MS = 120_000;

export default function NotificationsBell() {
  const [unread, setUnread] = useState(0);

  useEffect(() => {
    const handle = startPolling(
      async () => {
        const result = await deliveryApiFetch<NotificationsResponse>("/api/notifications");
        if (result.ok) setUnread(result.data.unread);
      },
      { intervalMs: NOTIFICATIONS_POLL_INTERVAL_MS },
    );

    return () => handle.stop();
  }, []);

  return (
    <Link
      href="/notifications"
      className="relative p-2 rounded-xl hover:bg-gray-100 transition-colors group"
      aria-label={
        unread > 0 ? `Notifications : ${unread} non lue(s)` : "Notifications : aucune non lue"
      }
    >
      <span className="material-icons text-2xl text-gray-600 group-hover:text-orange-500 transition-colors">
        notifications
      </span>
      {unread > 0 && (
        <span className="absolute -top-0.5 -right-0.5 min-w-[18px] h-[18px] px-1 rounded-full bg-orange-500 text-white text-[10px] font-bold flex items-center justify-center">
          {unread > 99 ? "99+" : unread}
        </span>
      )}
    </Link>
  );
}
