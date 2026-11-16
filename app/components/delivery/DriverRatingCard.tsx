"use client";

/**
 * IBXpress – « Notez votre livreur » (web).
 *
 * S'affiche UNIQUEMENT quand la livraison est terminée et pas encore notée.
 * Le serveur reste seul juge : il refuse une note sur une mission non livrée,
 * d'un autre acheteur, ou en double. Ici on ne fait qu'envoyer.
 */

import { useCallback, useEffect, useState } from "react";

interface RatingState {
  rated: boolean;
  rating: number | null;
  comment: string | null;
  driverName: string | null;
  driverRatingAvg: number | null;
  driverRatingCount: number;
}

const LABELS: Record<number, string> = {
  1: "Très mauvais",
  2: "Mauvais",
  3: "Correct",
  4: "Bien",
  5: "Excellent",
};

export default function DriverRatingCard({ missionId }: { missionId: string }) {
  const [state, setState] = useState<RatingState | null>(null);
  const [stars, setStars] = useState(0);
  const [comment, setComment] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [unavailable, setUnavailable] = useState(false);

  const load = useCallback(async () => {
    try {
      const res = await fetch(`/api/delivery/missions/${missionId}/rating`, { cache: "no-store" });
      if (!res.ok) {
        setUnavailable(true);
        return;
      }
      setState((await res.json()) as RatingState);
    } catch {
      setUnavailable(true);
    }
  }, [missionId]);

  useEffect(() => {
    void load();
  }, [load]);

  async function submit() {
    if (stars < 1 || busy) return;
    setBusy(true);
    setError("");
    try {
      const res = await fetch(`/api/delivery/missions/${missionId}/rating`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ rating: stars, comment: comment.trim() || null }),
      });
      if (!res.ok) {
        const body = (await res.json().catch(() => ({}))) as { error?: string };
        setError(body.error ?? "Note non enregistrée.");
        return;
      }
      setState((await res.json()) as RatingState);
    } catch {
      setError("Réseau indisponible : réessayez.");
    } finally {
      setBusy(false);
    }
  }

  if (unavailable || !state) return null;

  /* Déjà noté : on remercie et on montre la note laissée. */
  if (state.rated) {
    return (
      <div className="rounded-2xl border border-green-100 bg-green-50 p-4">
        <p className="text-sm font-bold text-green-800">
          Merci ! Vous avez noté {state.driverName ?? "le livreur"} {state.rating}/5 ★
        </p>
        {state.comment && <p className="mt-1 text-xs text-green-700">« {state.comment} »</p>}
      </div>
    );
  }

  /* Pas de livreur (retrait, mission annulée…) : rien à noter. */
  if (!state.driverName) return null;

  return (
    <div className="rounded-2xl border border-orange-100 bg-orange-50 p-4">
      <p className="text-sm font-bold text-gray-900">
        Notez votre livreur {state.driverName}
      </p>
      <p className="mt-0.5 text-xs text-gray-600">
        Votre note aide les autres clients et permet au livreur de progresser.
      </p>

      <div className="mt-2 flex items-center gap-1">
        {[1, 2, 3, 4, 5].map((value) => (
          <button
            key={value}
            type="button"
            onClick={() => setStars(value)}
            aria-label={`${value} étoile${value > 1 ? "s" : ""} — ${LABELS[value]}`}
            className={`text-2xl leading-none transition ${
              value <= stars ? "text-orange-500" : "text-gray-300 hover:text-orange-300"
            }`}
          >
            ★
          </button>
        ))}
        {stars > 0 && <span className="ml-2 text-xs font-semibold text-gray-700">{LABELS[stars]}</span>}
      </div>

      <textarea
        value={comment}
        onChange={(event) => setComment(event.target.value.slice(0, 500))}
        placeholder="Un mot sur la livraison (facultatif)"
        rows={2}
        className="mt-2 w-full rounded-xl border border-orange-200 bg-white px-3 py-2 text-xs text-gray-800"
      />

      {error && <p className="mt-1 text-xs font-semibold text-red-700">{error}</p>}

      <button
        type="button"
        onClick={() => void submit()}
        disabled={stars < 1 || busy}
        className="mt-2 rounded-xl bg-orange-500 px-4 py-2 text-xs font-bold text-white disabled:opacity-50"
      >
        {busy ? "Envoi…" : "Envoyer ma note"}
      </button>

      {state.driverRatingCount > 0 && (
        <p className="mt-2 text-[11px] text-gray-500">
          Note actuelle du livreur : {state.driverRatingAvg?.toFixed(1)}/5 sur {state.driverRatingCount} avis
        </p>
      )}
    </div>
  );
}
