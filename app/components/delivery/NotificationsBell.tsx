"use client";

/**
 * IBXpress – Notifications : cloche avec compteur réel (§35).
 *
 * Le compteur provient du serveur (aucune donnée inventée côté client) et la
 * page /notifications affiche le détail + le consentement par canal.
 */

import Link from "next/link";
import { useEffect, useState } from "react";

import { deliveryApiFetch } from "../../lib/delivery/clientApi";
import type { NotificationsResponse } from "../../lib/delivery/apiTypes";

export default function NotificationsBell() {
  const [unread, setUnread] = useState(0);

  useEffect(() => {
    let cancelled = false;

    const load = async () => {
      const result = await deliveryApiFetch<NotificationsResponse>("/api/notifications");
      if (cancelled) return;
      if (result.ok) setUnread(result.data.unread);
    };

    void load();
    const interval = setInterval(load, 60_000);

    return () => {
      cancelled = true;
      clearInterval(interval);
    };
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
