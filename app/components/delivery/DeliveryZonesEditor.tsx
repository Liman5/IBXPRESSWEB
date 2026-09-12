"use client";

/**
 * IBXpress – Livraison : zones desservies par le vendeur (§2).
 * Composant client : toutes les écritures passent par l'API serveur.
 */

import { useState } from "react";

import { deliveryApiFetch, formatApiDetails } from "../../lib/delivery/clientApi";
import { COVERAGE_LEVELS, COVERAGE_LEVEL_LABELS } from "../../lib/delivery/constants";
import type { CatalogCity, ZoneMutationResponse } from "../../lib/delivery/apiTypes";
import type { CoverageLevel } from "../../lib/delivery/constants";
import type { DeliveryZone } from "../../lib/delivery/types";

interface Props {
  zones: DeliveryZone[];
  cities: CatalogCity[];
  countryCode: string;
  disabled: boolean;
  onChanged: () => void | Promise<void>;
}

const EMPTY_ZONE = {
  name: "",
  coverageLevel: "local" as CoverageLevel,
  zoneCode: "",
  cityId: "",
  minDays: "",
  maxDays: "",
};

export default function DeliveryZonesEditor({
  zones,
  cities,
  countryCode,
  disabled,
  onChanged,
}: Props) {
  const [form, setForm] = useState({ ...EMPTY_ZONE });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const citiesForCountry = cities.filter((city) => city.countryCode === countryCode);

  async function addZone() {
    if (disabled) return;
    setBusy(true);
    setError("");

    const result = await deliveryApiFetch<ZoneMutationResponse>("/api/delivery/zones", {
      method: "POST",
      body: JSON.stringify({
        name: form.name,
        coverageLevel: form.coverageLevel,
        countryCode,
        zoneCode: form.zoneCode || null,
        cityId: form.cityId || null,
        minDays: form.minDays === "" ? null : Number(form.minDays),
        maxDays: form.maxDays === "" ? null : Number(form.maxDays),
      }),
    });

    setBusy(false);

    if (!result.ok) {
      setError(`${result.error} ${formatApiDetails(result.details)}`.trim());
      return;
    }

    setForm({ ...EMPTY_ZONE });
    await onChanged();
  }

  async function removeZone(zone: DeliveryZone) {
    if (disabled) return;
    setBusy(true);
    setError("");
    const result = await deliveryApiFetch<{ deleted: boolean }>(
      `/api/delivery/zones?id=${encodeURIComponent(zone.id)}`,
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
        <span className="material-icons text-orange-500 text-xl" aria-hidden="true">map</span>
        Zones desservies
      </h2>
      <p className="text-xs text-gray-400 mb-5">
        Locale (Lomé), nationale (Togo) ou régionale/internationale. Une zone internationale
        suppose que le pays soit activé par IBXpress.
      </p>

      {error && (
        <div className="mb-4 text-sm text-red-600 bg-red-50 border border-red-100 rounded-xl px-4 py-2.5">
          {error}
        </div>
      )}

      {zones.length === 0 ? (
        <p className="text-sm text-gray-500 mb-5">Aucune zone configurée pour le moment.</p>
      ) : (
        <div className="flex flex-col gap-2 mb-5">
          {zones.map((zone) => (
            <div
              key={zone.id}
              className="flex items-center justify-between gap-3 border border-gray-100 rounded-xl px-4 py-3"
            >
              <div>
                <p className="text-sm font-semibold text-gray-800">{zone.name}</p>
                <p className="text-xs text-gray-400">
                  {COVERAGE_LEVEL_LABELS[zone.coverageLevel]}
                  {zone.zoneCode ? ` · ${zone.zoneCode}` : ""}
                  {zone.minDays !== null && zone.maxDays !== null
                    ? ` · ${zone.minDays}-${zone.maxDays} j`
                    : ""}
                  {zone.isActive ? "" : " · inactive"}
                </p>
              </div>
              <button
                type="button"
                onClick={() => removeZone(zone)}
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
          value={form.name}
          onChange={(event) => setForm({ ...form, name: event.target.value })}
          placeholder="Nom de la zone (ex : Lomé)"
          className="w-full border border-gray-200 rounded-xl px-3 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-orange-400"
        />
        <select
          value={form.coverageLevel}
          onChange={(event) =>
            setForm({ ...form, coverageLevel: event.target.value as CoverageLevel })
          }
          className="w-full border border-gray-200 rounded-xl px-3 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-orange-400"
        >
          {Object.values(COVERAGE_LEVELS).map((level) => (
            <option key={level} value={level}>
              {COVERAGE_LEVEL_LABELS[level]}
            </option>
          ))}
        </select>

        {citiesForCountry.length > 0 && (
          <select
            value={form.cityId}
            onChange={(event) => {
              const cityId = event.target.value;
              const city = citiesForCountry.find((item) => item.id === cityId);
              setForm({
                ...form,
                cityId,
                zoneCode: city?.zoneCode ?? form.zoneCode,
                name: form.name || city?.name || "",
              });
            }}
            className="w-full border border-gray-200 rounded-xl px-3 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-orange-400"
          >
            <option value="">Ville du catalogue (optionnel)</option>
            {citiesForCountry.map((city) => (
              <option key={city.id} value={city.id}>
                {city.name}
                {city.zoneCode ? ` — ${city.zoneCode}` : ""}
              </option>
            ))}
          </select>
        )}

        <input
          value={form.zoneCode}
          onChange={(event) => setForm({ ...form, zoneCode: event.target.value })}
          placeholder="Code zone (ex : TG-MARITIME)"
          className="w-full border border-gray-200 rounded-xl px-3 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-orange-400"
        />

        <div className="flex gap-3">
          <input
            value={form.minDays}
            onChange={(event) => setForm({ ...form, minDays: event.target.value })}
            placeholder="Délai min (j)"
            inputMode="numeric"
            className="w-full border border-gray-200 rounded-xl px-3 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-orange-400"
          />
          <input
            value={form.maxDays}
            onChange={(event) => setForm({ ...form, maxDays: event.target.value })}
            placeholder="Délai max (j)"
            inputMode="numeric"
            className="w-full border border-gray-200 rounded-xl px-3 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-orange-400"
          />
        </div>
      </div>

      <button
        type="button"
        onClick={addZone}
        disabled={disabled || busy || form.name.trim().length === 0}
        className="mt-4 px-5 py-2.5 bg-orange-500 text-white font-bold rounded-xl hover:bg-orange-600 transition-colors text-sm disabled:opacity-50"
      >
        Ajouter la zone
      </button>
    </div>
  );
}
