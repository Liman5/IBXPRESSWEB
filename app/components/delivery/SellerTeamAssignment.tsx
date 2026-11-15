"use client";

/**
 * IBXpress – Livraison : confier une expédition à son équipe (§22).
 *
 * Le vendeur assigne (ou réassigne) un livreur de son équipe, puis exécute les
 * étapes de progression POUR LE COMPTE de ce livreur — ce dernier n'a pas de
 * compte. Chaque action est journalisée côté serveur avec l'identité du livreur.
 * Les codes de collecte et de livraison restent obligatoires : IBXpress ne
 * saute aucune vérification.
 */

import { useCallback, useEffect, useState } from "react";

import { deliveryApiFetch, formatApiDetails } from "../../lib/delivery/clientApi";
import type { DeliveryOrder } from "../../lib/delivery/types";
import type { SellerDriversResponse, SellerDriverRecord } from "../../lib/delivery/apiTypes";

const STEPS = [
  { action: "accept", label: "Mon livreur accepte" },
  { action: "en_route", label: "En route" },
  { action: "arrived_pickup", label: "Arrivé au point de collecte" },
  { action: "in_transit", label: "Colis en transit" },
  { action: "arrived_delivery", label: "Arrivé chez le client" },
];

interface Props {
  mission: DeliveryOrder;
  onChanged: () => void;
}

export default function SellerTeamAssignment({ mission, onChanged }: Props) {
  const [drivers, setDrivers] = useState<SellerDriverRecord[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [info, setInfo] = useState("");

  const load = useCallback(async () => {
    const result = await deliveryApiFetch<SellerDriversResponse>("/api/delivery/seller/drivers");
    if (result.ok) setDrivers(result.data.drivers);
  }, []);

  useEffect(() => {
    if (mission.mode === "seller_driver") void load();
  }, [load, mission.mode]);

  if (mission.mode !== "seller_driver") return null;

  async function call(payload: Record<string, unknown>) {
    setBusy(true);
    setError("");
    setInfo("");
    try {
      const result = await deliveryApiFetch<{ mission: DeliveryOrder; step?: string }>(
        `/api/delivery/missions/${mission.id}/assign-driver`,
        { method: "POST", body: JSON.stringify(payload) },
      );

      if (!result.ok) {
        setError(`${result.error} ${formatApiDetails(result.details)}`.trim());
        return;
      }
      setInfo(result.data.step ?? "Assignation enregistrée.");
      onChanged();
    } finally {
      setBusy(false);
    }
  }

  const selfDelivery = mission.sellerSelfDelivery === true;
  /*
   * E5 — deux exécutants possibles : un membre d'équipe assigné, OU le vendeur
   * lui-même. Dans les deux cas les étapes sont les mêmes et les codes restent
   * obligatoires ; seule l'identité de l'exécutant change.
   */
  const assigned = mission.sellerDriverId !== null || selfDelivery;

  return (
    <div className="mt-3 border-t border-gray-100 pt-3">
      <p className="text-[11px] font-bold text-gray-700 mb-2">
        {selfDelivery ? "Vous livrez vous-même" : "Mon équipe de livraison"}
      </p>

      {error && <p className="text-[11px] text-red-600 mb-2">{error}</p>}
      {info && <p className="text-[11px] text-green-700 mb-2">{info}</p>}

      {!assigned && (
        <div className="flex flex-wrap gap-2">
          {drivers.filter((driver) => driver.status === "active").length === 0 && (
            <p className="text-[11px] text-gray-500">
              Ajoutez d&apos;abord un livreur dans « Mon équipe de livraison ».
            </p>
          )}
          {drivers
            .filter((driver) => driver.status === "active")
            .map((driver) => (
              <button
                key={driver.id}
                type="button"
                disabled={busy}
                onClick={() => call({ intent: "assign", sellerDriverId: driver.id })}
                className="text-[11px] font-bold px-3 py-1.5 rounded-lg bg-orange-500 text-white hover:bg-orange-600 disabled:opacity-50"
              >
                Confier à {driver.fullName}
              </button>
            ))}
        </div>
      )}

      {assigned && (
        <>
          <p className="text-[11px] text-gray-600 mb-2">
            {selfDelivery
              ? "Vous êtes l'exécutant de cette livraison. Les codes de collecte et de livraison restent obligatoires."
              : "Expédition confiée à un livreur de votre équipe. Les codes restent obligatoires."}
          </p>
          <div className="flex flex-wrap gap-2">
            {STEPS.map((step) => (
              <button
                key={step.action}
                type="button"
                disabled={busy}
                onClick={() => call({ intent: "operate", action: step.action })}
                className="text-[11px] font-bold px-3 py-1.5 rounded-lg bg-white border border-gray-200 text-gray-700 hover:bg-gray-50 disabled:opacity-50"
              >
                {step.label}
              </button>
            ))}
          </div>
        </>
      )}
    </div>
  );
}
