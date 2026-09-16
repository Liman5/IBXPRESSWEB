"use client";

/**
 * IBXpress – Avis d'un produit : liste + dépôt d'avis.
 *
 * Les avis sont lus dans `public.reviews` (API `/api/reviews`) : ils sont donc
 * les mêmes sur le site et dans l'application mobile. Un acheteur ne peut
 * déposer qu'un avis par produit : un nouvel envoi met à jour le précédent.
 */

import { useCallback, useEffect, useState } from "react";

import StarRating from "./StarRating";
import { getAccessToken } from "../../lib/delivery/clientApi";
import { useAuth } from "../../lib/AuthContext";

export default function ProductReviews({ productId }) {
  const { user } = useAuth() || {};
  const [reviews, setReviews] = useState([]);
  const [summary, setSummary] = useState({ average: null, count: 0 });
  const [loading, setLoading] = useState(true);
  const [rating, setRating] = useState(5);
  const [comment, setComment] = useState("");
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const response = await fetch(`/api/reviews?productId=${productId}`);
      const payload = await response.json().catch(() => null);
      if (payload?.ok) {
        setReviews(payload.data?.reviews ?? []);
        setSummary({ average: payload.data?.average ?? null, count: payload.data?.count ?? 0 });
      }
    } catch {
      // Un échec de lecture ne doit pas casser la fiche produit.
    } finally {
      setLoading(false);
    }
  }, [productId]);

  useEffect(() => {
    void load();
  }, [load]);

  async function submit() {
    setNotice("");
    const token = await getAccessToken();
    if (!token) {
      setNotice("Connectez-vous pour laisser un avis.");
      return;
    }

    setBusy(true);
    try {
      const response = await fetch("/api/reviews", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify({ productId, rating, comment }),
      });
      const payload = await response.json().catch(() => null);
      if (!response.ok || !payload?.ok) {
        setNotice(payload?.error || "Avis non enregistré.");
        return;
      }
      setComment("");
      setNotice("Merci, votre avis a été enregistré.");
      await load();
    } catch {
      setNotice("Serveur injoignable.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex flex-col gap-4">
      <div className="flex items-center gap-3 flex-wrap">
        <h2 className="text-sm font-bold text-gray-500 uppercase tracking-wider">
          Avis des acheteurs
        </h2>
        {summary.count > 0 && summary.average !== null && (
          <span className="flex items-center gap-2">
            <StarRating rating={summary.average} size="xs" />
            <span className="text-xs text-gray-500">
              {summary.average.toFixed(1)}/5 · {summary.count} avis
            </span>
          </span>
        )}
      </div>

      {/* Dépôt d'avis */}
      <div className="bg-gray-50 rounded-xl p-4 flex flex-col gap-3">
        <span className="text-xs font-semibold text-gray-600">Donner mon avis</span>
        <div className="flex items-center gap-1">
          {[1, 2, 3, 4, 5].map((value) => (
            <button
              key={value}
              type="button"
              onClick={() => setRating(value)}
              className={`material-icons text-2xl transition-colors ${
                value <= rating ? "text-amber-400" : "text-gray-300"
              }`}
              aria-label={`${value} étoile${value > 1 ? "s" : ""}`}
            >
              star
            </button>
          ))}
        </div>
        <textarea
          rows={2}
          value={comment}
          onChange={(event) => setComment(event.target.value)}
          placeholder="Votre expérience avec ce produit (facultatif)…"
          className="w-full border border-gray-200 rounded-xl px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-orange-400 resize-none"
        />
        <div className="flex items-center gap-3">
          <button
            type="button"
            disabled={busy}
            onClick={() => void submit()}
            className="px-4 py-2 bg-orange-500 text-white text-xs font-bold rounded-xl hover:bg-orange-600 disabled:opacity-50"
          >
            {busy ? "Envoi…" : user ? "Publier mon avis" : "Se connecter pour noter"}
          </button>
          {notice && <span className="text-xs font-semibold text-orange-700">{notice}</span>}
        </div>
      </div>

      {/* Liste */}
      {loading ? (
        <p className="text-sm text-gray-400">Chargement des avis…</p>
      ) : reviews.length === 0 ? (
        <p className="text-sm text-gray-400">
          Aucun avis pour le moment : soyez le premier à donner votre avis.
        </p>
      ) : (
        <div className="flex flex-col gap-3">
          {reviews.map((review) => (
            <div key={review.id} className="border border-gray-100 rounded-xl p-3">
              <StarRating rating={review.rating} size="xs" />
              {review.comment && <p className="text-sm text-gray-700 mt-1">{review.comment}</p>}
              <span className="text-[11px] text-gray-400">
                {review.createdAt ? new Date(review.createdAt).toLocaleDateString("fr-FR") : ""}
              </span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
