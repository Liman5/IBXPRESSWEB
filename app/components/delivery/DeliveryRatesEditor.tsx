"use client";

/**
 * IBXpress – Livraison : tarifs du vendeur (§3).
 *
 * Les 5 modèles du cahier des charges sont supportés. Aucun montant n'est
 * calculé ici : le composant ne fait que déclarer la grille tarifaire, le
 * calcul réel est fait côté serveur (app/lib/delivery/pricing.ts).
 */

import { useState } from "react";

import { deliveryApiFetch, formatApiDetails } from "../../lib/delivery/clientApi";
import {
  DELIVERY_MODES,
  DELIVERY_MODE_LABELS,
  DELIVERY_RATE_MODELS,
  DELIVERY_RATE_MODEL_LABELS,
} from "../../lib/delivery/constants";
import type { DeliveryMode, DeliveryRateModel } from "../../lib/delivery/constants";
import type { RateMutationResponse } from "../../lib/delivery/apiTypes";
import type { DeliveryRate, DeliveryZone } from "../../lib/delivery/types";

interface Props {
  rates: DeliveryRate[];
  zones: DeliveryZone[];
  disabled: boolean;
  onChanged: () => void | Promise<void>;
}

const EMPTY_RATE = {
  zoneId: "",
  mode: "ibxpress_driver" as DeliveryMode,
  rateModel: "seller_flat" as DeliveryRateModel,
  flatAmount: "",
  baseAmount: "",
  pricePerKm: "",
  pricePerKg: "",
  maxWeightKg: "",
  maxParcelValue: "",
};

function toNumberOrNull(value: string): number | null {
  if (value.trim().length === 0) return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

/** Résumé lisible d'une ligne tarifaire. */
function describeRate(rate: DeliveryRate): string {
  const parts: string[] = [DELIVERY_RATE_MODEL_LABELS[rate.rateModel]];
  if (rate.flatAmount !== null) parts.push(`${rate.flatAmount} ${rate.currency}`);
  if (rate.baseAmount !== null) parts.push(`base ${rate.baseAmount}`);
  if (rate.pricePerKm !== null) parts.push(`${rate.pricePerKm}/km`);
  if (rate.pricePerKg !== null) parts.push(`${rate.pricePerKg}/kg`);
  return parts.join(" · ");
}

export default function DeliveryRatesEditor({ rates, zones, disabled, onChanged }: Props) {
  const [form, setForm] = useState({ ...EMPTY_RATE });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function addRate() {
    if (disabled) return;
    setBusy(true);
    setError("");

    const result = await deliveryApiFetch<RateMutationResponse>("/api/delivery/rates", {
      method: "POST",
      body: JSON.stringify({
        zoneId: form.zoneId || null,
        mode: form.mode,
        rateModel: form.rateModel,
        flatAmount: toNumberOrNull(form.flatAmount),
        baseAmount: toNumberOrNull(form.baseAmount),
        pricePerKm: toNumberOrNull(form.pricePerKm),
        pricePerKg: toNumberOrNull(form.pricePerKg),
        maxWeightKg: toNumberOrNull(form.maxWeightKg),
        maxParcelValue: toNumberOrNull(form.maxParcelValue),
      }),
    });

    setBusy(false);

    if (!result.ok) {
      setError(`${result.error} ${formatApiDetails(result.details)}`.trim());
      return;
    }

    setForm({ ...EMPTY_RATE });
    await onChanged();
  }

  async function removeRate(rate: DeliveryRate) {
    if (disabled || !rate.id) return;
    setBusy(true);
    setError("");
    const result = await deliveryApiFetch<{ deleted: boolean }>(
      `/api/delivery/rates?id=${encodeURIComponent(rate.id)}`,
      { method: "DELETE" },
    );
    setBusy(false);
    if (!result.ok) {
      setError(result.error);
      return;
    }
    await onChanged();
  }

  const zoneName = (zoneId: string | null) =>
    zoneId ? zones.find((zone) => zone.id === zoneId)?.name ?? "Zone inconnue" : "Tarif général";

  return (
    <div className="bg-white rounded-2xl border border-gray-100 p-6">
      <h2 className="font-bold text-gray-900 mb-1 flex items-center gap-2">
        <span className="material-icons text-orange-500 text-xl" aria-hidden="true">payments</span>
        Tarifs de livraison
      </h2>
      <p className="text-xs text-gray-400 mb-5">
        Cinq modèles possibles : tarif du partenaire, forfait vendeur, tarif par zone, tarif à la
        distance, ou livraison sur devis. Sans tarif calculable, aucune expédition automatique
        n&apos;est possible.
      </p>

      {error && (
        <div className="mb-4 text-sm text-red-600 bg-red-50 border border-red-100 rounded-xl px-4 py-2.5">
          {error}
        </div>
      )}

      {rates.length === 0 ? (
        <p className="text-sm text-gray-500 mb-5">Aucun tarif enregistré.</p>
      ) : (
        <div className="flex flex-col gap-2 mb-5">
          {rates.map((rate) => (
            <div
              key={rate.id}
              className="flex items-center justify-between gap-3 border border-gray-100 rounded-xl px-4 py-3"
            >
              <div>
                <p className="text-sm font-semibold text-gray-800">
                  {zoneName(rate.zoneId)} — {DELIVERY_MODE_LABELS[rate.mode]}
                </p>
                <p className="text-xs text-gray-400">{describeRate(rate)}</p>
              </div>
              <button
                type="button"
                onClick={() => removeRate(rate)}
                disabled={disabled || busy}
                className="text-xs font-bold px-3 py-1.5 rounded-lg bg-red-50 text-red-600 hover:bg-red-100 disabled:opacity-50"
              >
                Supprimer
              </button>
            </div>
          ))}
        </div>
      )}

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <select
          value={form.zoneId}
          onChange={(event) => setForm({ ...form, zoneId: event.target.value })}
          className="w-full border border-gray-200 rounded-xl px-3 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-orange-400"
        >
          <option value="">Tarif général</option>
          {zones.map((zone) => (
            <option key={zone.id} value={zone.id}>
              {zone.name}
            </option>
          ))}
        </select>

        <select
          value={form.mode}
          onChange={(event) => setForm({ ...form, mode: event.target.value as DeliveryMode })}
          className="w-full border border-gray-200 rounded-xl px-3 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-orange-400"
        >
          {Object.values(DELIVERY_MODES).map((mode) => (
            <option key={mode} value={mode}>
              {DELIVERY_MODE_LABELS[mode]}
            </option>
          ))}
        </select>

        <select
          value={form.rateModel}
          onChange={(event) =>
            setForm({ ...form, rateModel: event.target.value as DeliveryRateModel })
          }
          className="w-full border border-gray-200 rounded-xl px-3 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-orange-400"
        >
          {Object.values(DELIVERY_RATE_MODELS).map((model) => (
            <option key={model} value={model}>
              {DELIVERY_RATE_MODEL_LABELS[model]}
            </option>
          ))}
        </select>

        {(form.rateModel === "seller_flat" || form.rateModel === "zone") && (
          <input
            value={form.flatAmount}
            onChange={(event) => setForm({ ...form, flatAmount: event.target.value })}
            placeholder="Montant (FCFA)"
            inputMode="numeric"
            className="w-full border border-gray-200 rounded-xl px-3 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-orange-400"
          />
        )}

        {form.rateModel === "distance" && (
          <>
            <input
              value={form.baseAmount}
              onChange={(event) => setForm({ ...form, baseAmount: event.target.value })}
              placeholder="Prix de base (FCFA)"
              inputMode="numeric"
              className="w-full border border-gray-200 rounded-xl px-3 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-orange-400"
            />
            <input
              value={form.pricePerKm}
              onChange={(event) => setForm({ ...form, pricePerKm: event.target.value })}
              placeholder="Prix / km (FCFA)"
              inputMode="numeric"
              className="w-full border border-gray-200 rounded-xl px-3 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-orange-400"
            />
            <input
              value={form.pricePerKg}
              onChange={(event) => setForm({ ...form, pricePerKg: event.target.value })}
              placeholder="Supplément / kg (optionnel)"
              inputMode="numeric"
              className="w-full border border-gray-200 rounded-xl px-3 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-orange-400"
            />
          </>
        )}

        {form.rateModel === "provider" && (
          <p className="sm:col-span-3 text-xs text-blue-600 bg-blue-50 border border-blue-100 rounded-xl px-4 py-2.5">
            Aucun partenaire de livraison n&apos;est configuré pour l&apos;instant. Le tarif sera
            demandé au partenaire lorsque son intégration sera activée ; en attendant, la livraison
            passe en devis.
          </p>
        )}

        {form.rateModel === "quote" && (
          <p className="sm:col-span-3 text-xs text-amber-700 bg-amber-50 border border-amber-100 rounded-xl px-4 py-2.5">
            Livraison sur devis : la commande ne sera pas expédiable tant que vous n&apos;avez pas
            validé un tarif.
          </p>
        )}

        <input
          value={form.maxWeightKg}
          onChange={(event) => setForm({ ...form, maxWeightKg: event.target.value })}
          placeholder="Poids max (kg)"
          inputMode="numeric"
          className="w-full border border-gray-200 rounded-xl px-3 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-orange-400"
        />
        <input
          value={form.maxParcelValue}
          onChange={(event) => setForm({ ...form, maxParcelValue: event.target.value })}
          placeholder="Valeur max du colis (FCFA)"
          inputMode="numeric"
          className="w-full border border-gray-200 rounded-xl px-3 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-orange-400"
        />
      </div>

      <button
        type="button"
        onClick={addRate}
        disabled={disabled || busy}
        className="mt-4 px-5 py-2.5 bg-orange-500 text-white font-bold rounded-xl hover:bg-orange-600 transition-colors text-sm disabled:opacity-50"
      >
        Ajouter le tarif
      </button>
    </div>
  );
}
