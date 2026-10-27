"use client";

/**
 * IBXpress – Bouton « Live » réutilisable.
 *
 * - `variant="start"`  → « Démarrer un live » vers `/live/start` (vendeur) ;
 * - `variant="watch"`  → « Lives en direct » vers `/live` (acheteur) ;
 * - `compact`          → icône seule pour la barre du haut (mobile compris).
 *
 * IMPORTANT : le bouton n'existe QUE si `LIVE_ENABLED` est actif. Le drapeau
 * vient du serveur (voir app/layout.jsx) : il ne peut pas être forcé depuis le
 * navigateur, et aucun code LiveKit n'est chargé quand le live est fermé.
 */

import Link from "next/link";

import { useLiveEnabled } from "../../lib/live/featureFlag";

export default function LiveButton({ variant = "start", compact = false, className = "" }) {
  const liveEnabled = useLiveEnabled();
  if (!liveEnabled) return null;

  const isStart = variant === "start";
  const href = isStart ? "/live/start" : "/live";
  const label = isStart ? "Démarrer un live" : "Lives en direct";
  const icon = isStart ? "videocam" : "live_tv";

  if (compact) {
    return (
      <Link
        href={href}
        prefetch={false}
        aria-label={label}
        title={label}
        className={`relative p-2 rounded-xl hover:bg-red-50 transition-colors group ${className}`}
      >
        <span className="material-icons text-2xl text-red-600 group-hover:text-red-700">
          {icon}
        </span>
        {/* Point rouge : signale que le direct est une fonctionnalité active. */}
        <span className="absolute top-1 right-1 h-1.5 w-1.5 rounded-full bg-red-500 animate-pulse" />
      </Link>
    );
  }

  return (
    <Link
      href={href}
      prefetch={false}
      className={`flex items-center gap-2 px-5 py-2.5 text-sm font-bold rounded-xl text-white shadow-sm transition-colors ${
        isStart
          ? "bg-gradient-to-r from-red-600 to-red-500 hover:from-red-700 hover:to-red-600"
          : "bg-orange-500 hover:bg-orange-600"
      } ${className}`}
    >
      <span className="material-icons text-base" aria-hidden="true">
        {icon}
      </span>
      {label}
    </Link>
  );
}
