"use client";

/**
 * IBXpress – Live shopping : « S'abonner » au vendeur, depuis le live.
 *
 * Réutilise l'abonnement existant du site (table `seller_follows`, migration
 * 41, route `/api/sellers/{id}/follow`) : un seul abonnement pour toute la
 * plateforme, pas de doublon propre au live.
 *
 * RÈGLES
 *   - un visiteur NON connecté ne peut pas s'abonner : le bouton devient un
 *     lien vers la connexion (l'action est expliquée, pas silencieuse) ;
 *   - le vendeur propriétaire ne voit pas le bouton (on ne s'abonne pas à soi) ;
 *   - le compteur d'abonnés est public ; l'état « abonné » vient du serveur.
 */

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";

import { useAuth } from "../../lib/AuthContext";
import { getAccessToken } from "../../lib/delivery/clientApi";

const BASE_CLASS =
  "flex shrink-0 items-center gap-1 rounded-full px-2 py-1 text-[10px] font-extrabold backdrop-blur transition disabled:opacity-60";

export default function LiveFollowButton({ sellerId, isOwner = false, className = "" }) {
  const { user } = useAuth() || {};
  const [state, setState] = useState({ following: false, followers: 0 });
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");

  useEffect(() => {
    if (!sellerId || isOwner) return;
    let cancelled = false;

    (async () => {
      try {
        const response = await fetch(`/api/sellers/${sellerId}/follow`, { cache: "no-store" });
        const payload = await response.json().catch(() => null);
        if (cancelled || !payload?.ok) return;
        setState({
          following: payload.data?.following === true,
          followers: Number(payload.data?.followers ?? 0),
        });
      } catch {
        /* Silencieux : le live reste entièrement utilisable. */
      }
    })();

    return () => {
      cancelled = true;
    };
    // `user?.id` : après connexion, l'état « abonné » est relu.
  }, [sellerId, isOwner, user?.id]);

  const toggle = useCallback(async () => {
    if (!sellerId || busy) return;
    setNotice("");

    const token = await getAccessToken();
    if (!token) {
      setNotice("Connectez-vous pour vous abonner à ce vendeur.");
      return;
    }

    setBusy(true);
    try {
      const response = await fetch(`/api/sellers/${sellerId}/follow`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify({ following: !state.following }),
      });
      const payload = await response.json().catch(() => null);
      if (!response.ok || !payload?.ok) {
        setNotice(payload?.error || "Abonnement non enregistré.");
        return;
      }
      setState({
        following: payload.data?.following === true,
        followers: Number(payload.data?.followers ?? state.followers),
      });
      setNotice(payload.data?.following === true ? "Vous êtes abonné à ce vendeur." : "Abonnement retiré.");
    } catch {
      setNotice("Serveur injoignable : réessayez dans un instant.");
    } finally {
      setBusy(false);
    }
  }, [sellerId, busy, state.following, state.followers]);

  if (isOwner) return null;

  const title = notice || (state.following ? "Ne plus suivre ce vendeur" : "Être prévenu des prochains lives");

  /* Visiteur non connecté : la connexion est la première étape, dite clairement. */
  if (!user) {
    return (
      <Link
        href="/login"
        title="Connectez-vous pour vous abonner à ce vendeur"
        className={`${BASE_CLASS} bg-orange-500 text-white hover:bg-orange-600 ${className}`}
      >
        <span className="material-icons text-[12px]">person_add</span>
        S&apos;abonner
      </Link>
    );
  }

  return (
    <button
      type="button"
      onClick={() => void toggle()}
      disabled={busy}
      aria-pressed={state.following}
      title={title}
      className={`${BASE_CLASS} ${
        state.following ? "bg-white/20 text-white" : "bg-orange-500 text-white hover:bg-orange-600"
      } ${className}`}
    >
      <span className="material-icons text-[12px]">{state.following ? "check" : "person_add"}</span>
      {state.following ? "Abonné" : "S'abonner"}
    </button>
  );
}
