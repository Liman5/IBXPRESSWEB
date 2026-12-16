"use client";

/**
 * IBXpress – Livraison : estimation de distance côté vendeur (§4, §7).
 *
 * Affiche l'estimation renvoyée par le serveur SANS jamais la présenter comme un
 * itinéraire réel lorsqu'aucun fournisseur cartographique n'est configuré.
 * Le calcul ne modifie aucun montant déjà confirmé : le serveur refuse toute
 * réestimation une fois l'expédition confirmée.
 */

import { useState } from "react";

import { deliveryApiFetch } from "../../lib/delivery/clientApi";
import type { MissionDistanceResponse } from "../../lib/delivery/apiTypes";

interface Props {
  missionId: string;
  /** Distance déjà mémorisée (affichage seul). */
  storedKm: number | null;
  storedMinutes: number | null;
  /** L'expédition est-elle encore modifiable ? */
  editable: boolean;
  onChanged?: () => void;
}

export default function MissionDistancePanel({
  missionId,
  storedKm,
  storedMinutes,
  editable,
  onChanged,
}: Props) {
  const [distance, setDistance] = useState<MissionDistanceResponse["distance"] | null>(null);
  const [mapsMessage, setMapsMessage] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function estimate() {
    setBusy(true);
    setError("");
    try {
      const result = await deliveryApiFetch<MissionDistanceResponse>(
        `/api/delivery/missions/${missionId}/distance`,
        { method: "POST" },
      );

      if (!result.ok) {
        setError(result.error);
        return;
      }

      setDistance(result.data.distance);
      setMapsMessage(result.data.maps.message);
      onChanged?.();
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="mt-3 border-t border-gray-100 pt-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-[11px] text-gray-500">
          {storedKm !== null && storedKm>=0.05
            ? `Distance mémorisée : ${storedKm} km`
            : "Distance indisponible"}
          {storedKm!=null&&storedKm>=0.05&&storedMinutes !== null ? ` · ~${storedMinutes} min` : ""}
        </p>

        <button
          type="button"
          disabled={busy || !editable}
          onClick={estimate}
          className="text-[11px] font-bold px-3 py-1.5 rounded-lg bg-white border border-gray-200 text-gray-700 hover:bg-gray-50 disabled:opacity-50"
        >
          {busy ? "Calcul…" : "Estimer la distance"}
        </button>
      </div>

      {!editable && (
        <p className="text-[11px] text-gray-400 mt-1">
          Expédition confirmée : la distance et le montant ne sont plus recalculés automatiquement.
        </p>
      )}

      {error && <p className="text-[11px] text-red-600 mt-1">{error}</p>}

      {distance && (
        <p className="text-[11px] text-gray-700 mt-1">
          {distance.label}
          {mapsMessage ? ` — ${mapsMessage}` : ""}
        </p>
      )}
    </div>
  );
}
