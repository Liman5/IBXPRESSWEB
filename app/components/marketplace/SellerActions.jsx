"use client";

/**
 * IBXpress – Actions sur le vendeur depuis une fiche produit :
 *   * S'ABONNER / se désabonner (table `seller_follows`, migration 41) ;
 *   * NOTER le vendeur (table `seller_ratings`) ;
 *   * voir la note réelle et le nombre d'abonnés.
 *
 * Sans les tables de la migration 41, l'interface l'indique clairement au lieu
 * de faire croire que l'action a réussi.
 */

import { useCallback, useEffect, useState } from "react";

import StarRating from "./StarRating";
import { getAccessToken } from "../../lib/delivery/clientApi";
import { useAuth } from "../../lib/AuthContext";

export default function SellerActions({ sellerId }) {
  const { user } = useAuth() || {};
  const [state, setState] = useState({ following: false, followers: 0 });
  const [rating, setRating] = useState({ average: null, count: 0 });
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");

  const load = useCallback(async () => {
    try {
      const [followRes, ratingRes] = await Promise.all([
        fetch(`/api/sellers/${sellerId}/follow`),
        fetch(`/api/reviews?sellerId=${sellerId}`),
      ]);
      const followPayload = await followRes.json().catch(() => null);
      const ratingPayload = await ratingRes.json().catch(() => null);

      if (followPayload?.ok) {
        setState({
          following: followPayload.data?.following === true,
          followers: followPayload.data?.followers ?? 0,
        });
      }
      if (ratingPayload?.ok) {
        setRating({
          average: ratingPayload.data?.average ?? null,
          count: ratingPayload.data?.count ?? 0,
        });
      }
    } catch {
      // Silencieux : la fiche produit reste utilisable.
    }
  }, [sellerId]);

  useEffect(() => {
    void load();
  }, [load]);

  async function toggleFollow() {
    setNotice("");
    const token = await getAccessToken();
    if (!token) {
      setNotice("Connectez-vous pour suivre ce vendeur.");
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
        followers: payload.data?.followers ?? state.followers,
      });
    } catch {
      setNotice("Serveur injoignable.");
    } finally {
      setBusy(false);
    }
  }

  async function rate(value) {
    setNotice("");
    const token = await getAccessToken();
    if (!token) {
      setNotice("Connectez-vous pour noter ce vendeur.");
      return;
    }
    setBusy(true);
    try {
      const response = await fetch("/api/reviews", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify({ sellerId, rating: value }),
      });
      const payload = await response.json().catch(() => null);
      if (!response.ok || !payload?.ok) {
        setNotice(payload?.error || "Note non enregistrée.");
        return;
      }
      setNotice("Merci, votre note a été enregistrée.");
      await load();
    } catch {
      setNotice("Serveur injoignable.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex flex-col gap-2 w-full">
      <div className="flex items-center gap-2 flex-wrap">
        <button
          type="button"
          disabled={busy}
          onClick={() => void toggleFollow()}
          className={`text-xs font-bold px-3 py-1.5 rounded-xl transition-colors disabled:opacity-50 ${
            state.following
              ? "bg-gray-100 text-gray-700 hover:bg-gray-200"
              : "bg-orange-500 text-white hover:bg-orange-600"
          }`}
        >
          {state.following ? "Abonné ✓" : "S'abonner"}
        </button>
        <span className="text-[11px] text-gray-500">
          {state.followers} abonné{state.followers > 1 ? "s" : ""}
        </span>
      </div>

      <div className="flex items-center gap-2 flex-wrap">
        <span className="text-[11px] font-semibold text-gray-600">Noter le vendeur :</span>
        <span className="flex items-center gap-0.5">
          {[1, 2, 3, 4, 5].map((value) => (
            <button
              key={value}
              type="button"
              disabled={busy}
              onClick={() => void rate(value)}
              className="material-icons text-lg text-amber-400 hover:scale-110 transition-transform disabled:opacity-50"
              aria-label={`Noter ${value} sur 5`}
            >
              star
            </button>
          ))}
        </span>
        {rating.count > 0 && rating.average !== null && (
          <span className="flex items-center gap-1">
            <StarRating rating={rating.average} size="xs" />
            <span className="text-[11px] text-gray-500">
              {rating.average.toFixed(1)}/5 ({rating.count})
            </span>
          </span>
        )}
      </div>

      {notice && <span className="text-[11px] font-semibold text-orange-700">{notice}</span>}
      {!user && <span className="text-[11px] text-gray-400">Connectez-vous pour participer.</span>}
    </div>
  );
}
