"use client";

/**
 * IBXpress – Livraison : points de collecte du vendeur (§6).
 *
 * Le vendeur doit disposer d'au moins un point de collecte pour les modes
 * nécessitant une mission (livreur IBXpress, son équipe, transporteur).
 */

import { useState } from "react";

import { deliveryApiFetch, formatApiDetails } from "../../lib/delivery/clientApi";
import type { PickupPointMutationResponse } from "../../lib/delivery/apiTypes";
import type { SellerPickupPoint } from "../../lib/delivery/types";

interface Props {
  pickupPoints: SellerPickupPoint[];
  countryCode: string;
  disabled: boolean;
  onChanged: () => void | Promise<void>;
}

const EMPTY_POINT = {
  label: "",
  addressLine: "",
  city: "",
  contactName: "",
  contactPhone: "",
  lat: "",
  lng: "",
  instructions: "",
  isDefault: false,
};

export default function PickupPointsEditor({
  pickupPoints,
  countryCode,
  disabled,
  onChanged,
}: Props) {
  const [form, setForm] = useState({ ...EMPTY_POINT });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [gpsLoading, setGpsLoading] = useState(false);

  function requestPosition() {
    if (typeof navigator === "undefined" || !navigator.geolocation) {
      setError("La géolocalisation n'est pas disponible sur cet appareil.");
      return;
    }
    setGpsLoading(true);
    navigator.geolocation.getCurrentPosition(
      (position) => {
        setForm((current) => ({
          ...current,
          lat: position.coords.latitude.toFixed(6),
          lng: position.coords.longitude.toFixed(6),
        }));
        setGpsLoading(false);
      },
      () => {
        setError(
          "Localisation refusée ou indisponible. Vous pouvez saisir les coordonnées manuellement.",
        );
        setGpsLoading(false);
      },
      { timeout: 10_000 },
    );
  }

  async function addPoint() {
    if (disabled) return;
    setBusy(true);
    setError("");

    const result = await deliveryApiFetch<PickupPointMutationResponse>(
      "/api/delivery/pickup-points",
      {
        method: "POST",
        body: JSON.stringify({
          label: form.label,
          addressLine: form.addressLine,
          city: form.city || null,
          contactName: form.contactName || null,
          contactPhone: form.contactPhone || null,
          countryCode,
          lat: form.lat === "" ? null : Number(form.lat),
          lng: form.lng === "" ? null : Number(form.lng),
          instructions: form.instructions || null,
          isDefault: form.isDefault,
        }),
      },
    );

    setBusy(false);

    if (!result.ok) {
      setError(`${result.error} ${formatApiDetails(result.details)}`.trim());
      return;
    }

    setForm({ ...EMPTY_POINT });
    await onChanged();
  }

  async function removePoint(point: SellerPickupPoint) {
    if (disabled || !point.id) return;
    setBusy(true);
    setError("");
    const result = await deliveryApiFetch<{ deleted: boolean }>(
      `/api/delivery/pickup-points?id=${encodeURIComponent(point.id)}`,
      { method: "DELETE" },
    );
    setBusy(false);
    if (!result.ok) {
      setError(result.error);
      return;
    }
    await onChanged();
  }

  return (
    <div className="bg-white rounded-2xl border border-gray-100 p-6">
      <h2 className="font-bold text-gray-900 mb-1 flex items-center gap-2">
        <span className="material-icons text-orange-500 text-xl" aria-hidden="true">
          storefront
        </span>
        Point de collecte
      </h2>
      <p className="text-xs text-gray-400 mb-5">
        Adresse où le livreur récupère les colis. Ces coordonnées ne sont jamais publiques : elles
        ne sont transmises qu&apos;au livreur assigné, pendant la mission.
      </p>

      {error && (
        <div className="mb-4 text-sm text-red-600 bg-red-50 border border-red-100 rounded-xl px-4 py-2.5">
          {error}
        </div>
      )}

      {pickupPoints.length === 0 ? (
        <p className="text-sm text-gray-500 mb-5">Aucun point de collecte enregistré.</p>
      ) : (
        <div className="flex flex-col gap-2 mb-5">
          {pickupPoints.map((point) => (
            <div
              key={point.id}
              className="flex items-center justify-between gap-3 border border-gray-100 rounded-xl px-4 py-3"
            >
              <div>
                <p className="text-sm font-semibold text-gray-800">
                  {point.label}
                  {point.isDefault && (
                    <span className="ml-2 text-[10px] font-bold bg-orange-500 text-white px-2 py-0.5 rounded-full">
                      Par défaut
                    </span>
                  )}
                </p>
                <p className="text-xs text-gray-400">
                  {point.addressLine}
                  {point.city ? ` · ${point.city}` : ""}
                  {point.lat !== null && point.lng !== null ? " · GPS enregistré" : ""}
                </p>
              </div>
              <button
                type="button"
                onClick={() => removePoint(point)}
                disabled={disabled || busy}
                className="text-xs font-bold px-3 py-1.5 rounded-lg bg-red-50 text-red-600 hover:bg-red-100 disabled:opacity-50"
              >
                Supprimer
              </button>
            </div>
          ))}
        </div>
      )}

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <input
          value={form.label}
          onChange={(event) => setForm({ ...form, label: event.target.value })}
          placeholder="Libellé (ex : Dépôt principal)"
          className="w-full border border-gray-200 rounded-xl px-3 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-orange-400"
        />
        <input
          value={form.addressLine}
          onChange={(event) => setForm({ ...form, addressLine: event.target.value })}
          placeholder="Adresse (rue, quartier)"
          className="w-full border border-gray-200 rounded-xl px-3 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-orange-400"
        />
        <input
          value={form.city}
          onChange={(event) => setForm({ ...form, city: event.target.value })}
          placeholder="Ville"
          className="w-full border border-gray-200 rounded-xl px-3 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-orange-400"
        />
        <input
          value={form.contactName}
          onChange={(event) => setForm({ ...form, contactName: event.target.value })}
          placeholder="Personne à contacter"
          className="w-full border border-gray-200 rounded-xl px-3 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-orange-400"
        />
        <input
          value={form.contactPhone}
          onChange={(event) => setForm({ ...form, contactPhone: event.target.value })}
          placeholder="Téléphone de collecte"
          className="w-full border border-gray-200 rounded-xl px-3 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-orange-400"
        />
        <div className="flex gap-2">
          <input
            value={form.lat}
            onChange={(event) => setForm({ ...form, lat: event.target.value })}
            placeholder="Latitude"
            className="w-full min-w-0 border border-gray-200 rounded-xl px-3 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-orange-400"
          />
          <input
            value={form.lng}
            onChange={(event) => setForm({ ...form, lng: event.target.value })}
            placeholder="Longitude"
            className="w-full min-w-0 border border-gray-200 rounded-xl px-3 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-orange-400"
          />
          <button
            type="button"
            onClick={requestPosition}
            disabled={gpsLoading}
            title="Utiliser ma position"
            className="shrink-0 px-3 py-2.5 bg-blue-50 text-blue-600 font-semibold text-sm rounded-xl hover:bg-blue-100 disabled:opacity-60"
          >
            <span className="material-icons text-base" aria-hidden="true">
              {gpsLoading ? "hourglass_empty" : "my_location"}
            </span>
          </button>
        </div>
        <input
          value={form.instructions}
          onChange={(event) => setForm({ ...form, instructions: event.target.value })}
          placeholder="Instructions (ex : portail bleu, demander Ali)"
          className="sm:col-span-2 w-full border border-gray-200 rounded-xl px-3 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-orange-400"
        />
      </div>

      <label className="flex items-center gap-2 mt-4 select-none cursor-pointer">
        <input
          type="checkbox"
          checked={form.isDefault}
          onChange={(event) => setForm({ ...form, isDefault: event.target.checked })}
          className="w-4 h-4 accent-orange-500"
        />
        <span className="text-sm text-gray-700">Point de collecte par défaut</span>
      </label>

      <button
        type="button"
        onClick={addPoint}
        disabled={
          disabled ||
          busy ||
          form.label.trim().length === 0 ||
          form.addressLine.trim().length === 0
        }
        className="mt-4 px-5 py-2.5 bg-orange-500 text-white font-bold rounded-xl hover:bg-orange-600 transition-colors text-sm disabled:opacity-50"
      >
        Ajouter le point de collecte
      </button>
    </div>
  );
}
