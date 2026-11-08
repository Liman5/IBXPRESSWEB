"use client";

/**
 * IBXpress – Cloche de l'en-tête : compteur RÉEL, et surtout RÉACTIF.
 *
 * Ce qui a changé (vécu : « le compteur reste à 1 pendant 3 minutes ») :
 *   1. la source est l'endpoint LÉGER de la cloche (`limit=1` → compteur exact,
 *      une seule ligne) au lieu de `/api/notifications` (qui matérialisait les
 *      notifications de livraison à chaque appel) ;
 *   2. le sondage passe de 120 s à 30 s, et s'arrête quand l'onglet est masqué ;
 *   3. rafraîchissement IMMÉDIAT au retour sur l'onglet et dès que la page
 *      /notifications signale une lecture ou une suppression (bus d'événements).
 *
 * Aucune valeur inventée : le compteur vient toujours du serveur.
 */

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";

import { startPolling } from "../../lib/client/polling";
import { deliveryApiFetch } from "../../lib/delivery/clientApi";
import { subscribeBellChanged } from "../../lib/notifications/bellBus";

/** Cadence de fond : une pastille peut attendre 30 s, jamais 3 minutes. */
const NOTIFICATIONS_POLL_INTERVAL_MS = 30_000;

/** Réponse de `GET /api/notifications/cloche?limit=1`. */
interface ClocheCount {
  unread: number;
}

export default function NotificationsBell() {
  const [unread, setUnread] = useState(0);

  const refresh = useCallback(async (): Promise<void> => {
    const result = await deliveryApiFetch<ClocheCount>("/api/notifications/cloche?limit=1");
    if (result.ok && result.data) setUnread(Number(result.data.unread ?? 0));
  }, []);

  useEffect(() => {
    const handle = startPolling(refresh, { intervalMs: NOTIFICATIONS_POLL_INTERVAL_MS });
    const unsubscribe = subscribeBellChanged(() => void refresh());

    /* Retour sur l'onglet : on rattrape tout de suite, sans attendre le cycle. */
    const onVisibility = (): void => {
      if (document.visibilityState === "visible") void refresh();
    };
    document.addEventListener("visibilitychange", onVisibility);

    /* Premier affichage : compteur juste dès l'ouverture. */
    void refresh();

    return () => {
      handle.stop();
      unsubscribe();
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [refresh]);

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
