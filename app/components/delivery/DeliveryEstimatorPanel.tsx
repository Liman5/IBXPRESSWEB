"use client";

import { useMemo, useState } from "react";

import {
  buildDeliveryOption,
  describeDeliveryPrice,
  summarizeDeliveryOptions,
} from "../../lib/delivery/deliveryOptions";
import { DELIVERY_MODE_LABELS, type DeliveryMode } from "../../lib/delivery/constants";
import type { DeliveryRate } from "../../lib/delivery/types";

/**
 * Calculateur IBXpress, côté vendeur.
 *
 * PRINCIPE (à ne jamais inverser) : **IBXpress suggère, le vendeur décide.**
 * Le montant proposé ici est calculé à partir des tarifs que le vendeur a
 * lui-même configurés (base + prix/km + prix/kg, forfait, zone…). Rien n'est
 * enregistré : c'est un outil de décision, pas un barème imposé.
 *
 * Le vendeur peut :
 *   * voir ce que le client paiera pour une distance et un poids donnés ;
 *   * comparer avec le prix qu'il compte proposer ;
 *   * ajuster ses tarifs dans l'éditeur juste au-dessus.
 */

interface Props {
  rates: DeliveryRate[];
  modes: readonly DeliveryMode[];
  currency: string;
  countryCode: string;
}

function toNumber(value: string): number {
  const parsed = Number(value.replace(",", "."));
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : 0;
}

export default function DeliveryEstimatorPanel({ rates, modes, currency, countryCode }: Props) {
  const [distanceKm, setDistanceKm] = useState("12");
  const [weightKg, setWeightKg] = useState("3");
  const [productAmount, setProductAmount] = useState("20000");
  const [myPrice, setMyPrice] = useState("");

  const activeModes: readonly DeliveryMode[] =
    modes.length > 0 ? modes : [...new Set(rates.map((rate) => rate.mode))];

  /**
   * Options telles que le client les verrait, pour la distance et le poids
   * saisis. Mêmes règles que le calcul réel : le vendeur voit donc exactement
   * ce qui sera affiché, sans surprise.
   */
  const options = useMemo(() => {
    const km = toNumber(distanceKm);
    const weight = toNumber(weightKg);
    const amount = toNumber(productAmount);

    return activeModes.map((mode) => {
      const modeRates = rates.filter((rate) => rate.mode === mode && rate.isActive !== false);
      const rate = modeRates.find((row) => row.zoneId === null) ?? modeRates[0] ?? null;

      return buildDeliveryOption({
        sellerId: "estimateur",
        mode,
        rate,
        distanceKm: km,
        distanceLabel: `≈ ${km} km (saisie)`,
        weightKg: weight > 0 ? weight : null,
        productAmount: amount,
        freeDeliveryAbove: null,
        enabled: true,
      });
    });
  }, [activeModes, rates, distanceKm, weightKg, productAmount]);

  const summary = summarizeDeliveryOptions(options);
  const myPriceValue = toNumber(myPrice);
  const gap =
    myPriceValue > 0 && summary.knownTotal > 0
      ? Math.round(((myPriceValue - summary.knownTotal) / summary.knownTotal) * 100)
      : null;

  return (
    <div className="bg-white rounded-2xl border border-gray-100 p-6">
      <div className="flex items-start gap-3 mb-4">
        <div className="w-10 h-10 bg-orange-50 rounded-xl flex items-center justify-center shrink-0">
          <span className="material-icons text-orange-500" aria-hidden="true">
            calculate
          </span>
        </div>
        <div>
          <h3 className="font-bold text-gray-900">Calculateur de livraison</h3>
          <p className="text-xs text-gray-500">
            IBXpress suggère un montant à partir de vos tarifs.{" "}
            <strong>Vous décidez</strong> du prix que vous proposez au client.
          </p>
        </div>
      </div>

      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 mb-4">
        <label className="text-[11px] text-gray-500">
          Distance (km)
          <input
            type="number"
            min="0"
            step="0.1"
            value={distanceKm}
            onChange={(event) => setDistanceKm(event.target.value)}
            className="w-full mt-1 border border-gray-200 rounded-lg px-2 py-1.5 text-sm focus:outline-none focus:ring-2 focus:ring-orange-400"
          />
        </label>
        <label className="text-[11px] text-gray-500">
          Poids (kg)
          <input
            type="number"
            min="0"
            step="0.1"
            value={weightKg}
            onChange={(event) => setWeightKg(event.target.value)}
            className="w-full mt-1 border border-gray-200 rounded-lg px-2 py-1.5 text-sm focus:outline-none focus:ring-2 focus:ring-orange-400"
          />
        </label>
        <label className="text-[11px] text-gray-500">
          Montant articles
          <input
            type="number"
            min="0"
            value={productAmount}
            onChange={(event) => setProductAmount(event.target.value)}
            className="w-full mt-1 border border-gray-200 rounded-lg px-2 py-1.5 text-sm focus:outline-none focus:ring-2 focus:ring-orange-400"
          />
        </label>
        <label className="text-[11px] text-gray-500">
          Prix que je propose
          <input
            type="number"
            min="0"
            value={myPrice}
            onChange={(event) => setMyPrice(event.target.value)}
            placeholder={`${summary.knownTotal || 0}`}
            className="w-full mt-1 border border-gray-200 rounded-lg px-2 py-1.5 text-sm focus:outline-none focus:ring-2 focus:ring-orange-400"
          />
        </label>
      </div>

      {(rates.length === 0 || options.length === 0) && (
        <p className="text-sm text-gray-500">
          Aucun tarif configuré pour l&apos;instant : ajoutez une ligne de tarif ci-dessus pour voir
          une suggestion.
        </p>
      )}

      {options.length > 0 && (
        <div className="space-y-2">
          {options.map((option) => (
            <div
              key={option.mode}
              className="flex items-start justify-between gap-3 border border-gray-100 rounded-xl px-3 py-2.5"
            >
              <div className="min-w-0">
                <p className="text-sm font-semibold text-gray-800">
                  {DELIVERY_MODE_LABELS[option.mode] ?? option.mode}
                </p>
                <p className="text-[11px] text-gray-500">{option.details}</p>
                {option.breakdown.length > 0 && (
                  <p className="text-[10px] text-gray-400 mt-0.5">
                    {option.breakdown
                      .map(
                        (line) =>
                          `${line.label} : ${Math.round(line.amount).toLocaleString("fr-FR")}`,
                      )
                      .join(" · ")}
                  </p>
                )}
              </div>
              <span
                className={`shrink-0 text-sm font-extrabold ${
                  option.amount === null ? "text-gray-400" : "text-orange-500"
                }`}
              >
                {describeDeliveryPrice(option)}
              </span>
            </div>
          ))}

          <div className="text-xs text-gray-600 pt-2 border-t border-gray-100">
            <p>
              Livraison connue :{" "}
              <strong>
                {summary.knownTotal.toLocaleString("fr-FR")} {summary.currency}
              </strong>
              {summary.hasQuote ? " · une option reste sur devis." : "."}
            </p>
            {gap !== null && (
              <p className={gap === 0 ? "text-green-600" : gap > 0 ? "text-orange-600" : "text-gray-600"}>
                Votre prix ({myPriceValue.toLocaleString("fr-FR")} {currency}) est{" "}
                {gap === 0
                  ? "identique à la suggestion."
                  : `${gap > 0 ? "supérieur" : "inférieur"} de ${Math.abs(gap)} % à la suggestion (${summary.knownTotal.toLocaleString("fr-FR")} ${currency}).`}
              </p>
            )}
            <p className="text-[11px] text-gray-400 mt-1">
              Estimation indicative : elle dépend de la distance réelle et du poids du colis. Le
              supplément au kilo est ajouté après pesée. Pays de référence : {countryCode}.
            </p>
          </div>
        </div>
      )}
    </div>
  );
}
