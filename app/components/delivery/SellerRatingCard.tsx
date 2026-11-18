"use client";

/**
 * IBXpress – Noter le VENDEUR après une livraison réussie (web).
 *
 * Réutilise l'API existante `/api/reviews` (un avis par acheteur et par vendeur,
 * mis à jour si rejoué). Le client peut noter ET laisser un commentaire : c'est
 * la contrepartie du fait que sa commande a bien été livrée.
 */

import { useCallback, useEffect, useState } from "react";

import { deliveryApiFetch, formatApiDetails } from "../../lib/delivery/clientApi";

const STARS = [1, 2, 3, 4, 5];

export default function SellerRatingCard({ sellerId }: { sellerId: string }) {
  const [rating, setRating] = useState(0);
  const [comment, setComment] = useState("");
  const [average, setAverage] = useState<number | null>(null);
  const [count, setCount] = useState(0);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    const result = await deliveryApiFetch<{ average: number | null; count: number }>(
      `/api/reviews?sellerId=${encodeURIComponent(sellerId)}`,
    );
    if (!result.ok) return;
    setAverage(result.data.average ?? null);
    setCount(result.data.count ?? 0);
  }, [sellerId]);

  useEffect(() => {
    void load();
  }, [load]);

  async function submit() {
    if (rating < 1) {
      setError("Choisissez une note de 1 à 5 étoiles.");
      return;
    }
    setBusy(true);
    setError("");
    setMessage("");

    const result = await deliveryApiFetch<{ review: unknown }>("/api/reviews", {
      method: "POST",
      body: JSON.stringify({
        sellerId,
        rating,
        comment: comment.trim().length > 0 ? comment.trim() : null,
      }),
    });

    setBusy(false);
    if (!result.ok) {
      setError(`${result.error} ${formatApiDetails(result.details)}`.trim());
      return;
    }
    setMessage("Merci ! Votre note et votre avis ont été enregistrés.");
    setComment("");
    await load();
  }

  return (
    <div className="rounded-xl border border-gray-100 bg-white p-4">
      <p className="text-sm font-bold text-gray-900">Noter le vendeur</p>
      <p className="mt-0.5 text-[11px] text-gray-500">
        Votre commande a été livrée : dites ce que vous avez pensé du vendeur.
        {average !== null ? ` Note actuelle : ${average.toFixed(1)}/5 (${count} avis).` : ""}
      </p>

      <div className="mt-2 flex items-center gap-1">
        {STARS.map((star) => (
          <button
            key={star}
            type="button"
            onClick={() => setRating(star)}
            aria-label={`${star} étoile${star > 1 ? "s" : ""}`}
            className={`material-icons text-2xl ${
              star <= rating ? "text-amber-500" : "text-gray-300"
            } hover:text-amber-500`}
          >
            {star <= rating ? "star" : "star_border"}
          </button>
        ))}
      </div>

      <textarea
        value={comment}
        onChange={(event) => setComment(event.target.value)}
        maxLength={400}
        rows={2}
        placeholder="Votre avis (facultatif)"
        className="mt-2 w-full border border-gray-200 rounded-xl px-3 py-2 text-xs focus:outline-none focus:ring-2 focus:ring-orange-400"
      />

      {error && <p className="mt-1 text-[11px] text-red-600">{error}</p>}
      {message && <p className="mt-1 text-[11px] text-green-700">{message}</p>}

      <button
        type="button"
        disabled={busy}
        onClick={() => void submit()}
        className="mt-2 px-4 py-2 rounded-xl bg-orange-500 text-white text-xs font-bold hover:bg-orange-600 disabled:opacity-50"
      >
        {busy ? "Envoi…" : "Envoyer ma note"}
      </button>
    </div>
  );
}
