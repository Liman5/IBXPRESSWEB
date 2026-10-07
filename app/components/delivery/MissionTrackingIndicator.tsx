"use client";

/**
 * IBXpress – Livraison : suivi de position vu par l'acheteur / le vendeur (§16, §35).
 *
 * N'affiche JAMAIS les coordonnées exactes : le serveur renvoie une position
 * arrondie (~550 m) et uniquement pendant une mission active (§5, §34).
 * Rafraîchissement périodique léger, sans dépendance cartographique : la carte
 * réelle arrivera avec l'abstraction MapsProvider (Phase 8).
 */

import { useEffect, useState } from "react";

import { startPolling } from "../../lib/client/polling";
import { fetchMissionTracking } from "../../lib/delivery/clientApi";
import type { MissionTrackingPayload } from "../../lib/delivery/apiTypes";

/** Statuts pendant lesquels un suivi peut exister. */
const TRACKABLE_STATUSES = new Set([
  "driver_assigned",
  "driver_accepted",
  "driver_en_route_to_pickup",
  "driver_arrived_pickup",
  "pickup_verification",
  "picked_up",
  "in_transit",
  "driver_arrived_delivery",
  "delivery_verification",
]);

const REFRESH_MS = 60_000;

interface Props {
  missionId: string;
  status: string;
}

export default function MissionTrackingIndicator({ missionId, status }: Props) {
  const [tracking, setTracking] = useState<MissionTrackingPayload | null>(null);
  const [error, setError] = useState("");

  const trackable = TRACKABLE_STATUSES.has(status);

  useEffect(() => {
    if (!trackable) {
      setTracking(null);
      return;
    }

    let cancelled = false;

    const load = async () => {
      const result = await fetchMissionTracking(missionId);
      if (cancelled) return;
      if (result.ok) {
        setTracking(result.data.tracking);
        setError("");
      } else if (result.status === 403) {
        setTracking(null);
      } else {
        setError(result.error);
      }
    };

    // Sondage SOBRE : aucune requête quand l'onglet est masqué, rattrapage
    // immédiat au retour, ralentissement si la route échoue.
    const polling = startPolling(load, { intervalMs: REFRESH_MS });

    return () => {
      cancelled = true;
      polling.stop();
    };
  }, [missionId, trackable]);

  if (!trackable) return null;

  const shared = tracking?.shared ?? null;

  return (
    <div className="mb-3 text-xs text-gray-600 bg-gray-50 border border-gray-100 rounded-xl px-3 py-2.5">
      <p className="font-semibold text-gray-800">
        {error && !tracking ? error : tracking?.label ?? "Suivi de position en attente…"}
      </p>

      {tracking?.lost && (
        <p className="mt-1 text-amber-700">
          Aucune position récente du livreur : l&apos;équipe IBXpress est informée.
        </p>
      )}

      {shared && (
        <p className="mt-1 text-[11px] text-gray-500">
          Position approximative (arrondie) :{" "}
          <a
            href={`https://www.google.com/maps?q=${shared.lat},${shared.lng}`}
            target="_blank"
            rel="noopener noreferrer"
            className="underline"
          >
            voir la zone
          </a>{" "}
          — la position exacte du livreur n&apos;est jamais communiquée.
        </p>
      )}
    </div>
  );
}
