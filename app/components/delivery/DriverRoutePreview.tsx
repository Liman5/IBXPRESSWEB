"use client";

/**
 * IBXpress – Livraison : APERÇU du trajet d'une mission NON acceptée (web).
 *
 * Le livreur voit le trajet et les DISTANCES réelles (lui → vendeur,
 * lui → client, vendeur → client) mais **jamais les coordonnées exactes** :
 * le serveur renvoie des points arrondis (`driverPreview`), et l'écran l'écrit
 * noir sur blanc. Après acceptation, la carte complète (`MissionMapPanel`)
 * prend le relais avec l'itinéraire exact.
 */

import { useCallback, useEffect, useState } from "react";

import { deliveryApiFetch, formatApiDetails } from "../../lib/delivery/clientApi";
import { formatDistance, type DriverMissionPreview } from "../../lib/delivery/driverPreview";
import MapLibreMissionMap from "./MapLibreMissionMap";

const DEFAULT_STYLE_URL = "https://tiles.openfreemap.org/styles/liberty";
const DEFAULT_ATTRIBUTION = "OpenFreeMap © OpenMapTiles · Données © OpenStreetMap";

/** Position du livreur, si le navigateur l'autorise (jamais bloquant). */
function readPosition(): Promise<{ lat: number; lng: number } | null> {
  return new Promise((resolve) => {
    if (typeof navigator === "undefined" || !navigator.geolocation) {
      resolve(null);
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (position) =>
        resolve({ lat: position.coords.latitude, lng: position.coords.longitude }),
      () => resolve(null),
      { enableHighAccuracy: true, timeout: 10000, maximumAge: 30000 },
    );
  });
}

export default function DriverRoutePreview({ missionId }: { missionId: string }) {
  const [preview, setPreview] = useState<DriverMissionPreview | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    setError("");

    const position = await readPosition();
    const result = await deliveryApiFetch<{ preview: DriverMissionPreview }>(
      `/api/delivery/driver/missions/${encodeURIComponent(missionId)}/preview`,
      {
        method: "POST",
        body: JSON.stringify(position ? { lat: position.lat, lng: position.lng } : {}),
      },
    );

    setLoading(false);
    if (!result.ok) {
      setError(`${result.error} ${formatApiDetails(result.details)}`.trim());
      return;
    }
    setPreview(result.data.preview);
  }, [missionId]);

  useEffect(() => {
    void load();
  }, [load]);

  if (loading) {
    return <p className="text-xs text-gray-400">Chargement du trajet…</p>;
  }

  if (error !== "") {
    return (
      <p className="text-xs text-amber-800 bg-amber-50 border border-amber-200 rounded-xl px-3 py-2">
        {error}
      </p>
    );
  }

  if (!preview) return null;

  const path = preview.route.points;

  return (
    <div className="rounded-xl border border-gray-100 overflow-hidden">
      <MapLibreMissionMap
        path={path}
        pathIsEstimate
        pickup={{ lat: preview.pickup.lat, lng: preview.pickup.lng }}
        dropoff={{ lat: preview.dropoff.lat, lng: preview.dropoff.lng }}
        driver={preview.driver ? { lat: preview.driver.lat, lng: preview.driver.lng } : null}
        styleUrl={DEFAULT_STYLE_URL}
        attribution={DEFAULT_ATTRIBUTION}
        className="w-full"
        height={220}
      />

      <div className="px-3 py-2 bg-gray-50/70 flex flex-col gap-1.5">
        <div className="flex flex-wrap gap-2">
          <span className="rounded-full bg-white border border-gray-200 px-2 py-0.5 text-[10px] font-bold text-gray-700">
            Moi → vendeur : {formatDistance(preview.distances.driverToPickupKm)}
          </span>
          <span className="rounded-full bg-white border border-gray-200 px-2 py-0.5 text-[10px] font-bold text-gray-700">
            Moi → client : {formatDistance(preview.distances.driverToDropoffKm)}
          </span>
          <span className="rounded-full bg-white border border-gray-200 px-2 py-0.5 text-[10px] text-gray-600">
            Vendeur → client : {formatDistance(preview.distances.pickupToDropoffKm)}
          </span>
        </div>

        <p className="text-[11px] text-gray-500">
          {preview.pickup.label} → {preview.dropoff.label}
        </p>

        {preview.mapsUrl && (
          <a
            href={preview.mapsUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="text-[11px] font-bold text-orange-700 hover:underline"
          >
            Ouvrir l&apos;itinéraire approximatif dans Google Maps
          </a>
        )}

        <p className="text-[11px] text-gray-400">{preview.notice}</p>

        {preview.warning && (
          <p className="text-[11px] font-semibold text-amber-800 bg-amber-50 border border-amber-200 rounded-lg px-2 py-1.5">
            {preview.warning}
          </p>
        )}

        <button
          type="button"
          onClick={() => void load()}
          className="self-start text-[11px] font-semibold text-gray-600 hover:text-gray-900"
        >
          Actualiser
        </button>
      </div>
    </div>
  );
}
