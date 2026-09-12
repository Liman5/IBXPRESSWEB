"use client";

/**
 * IBXpress – Livraison : expédition confiée à un transporteur (§31).
 *
 * Mode MANUEL uniquement : le vendeur saisit le devis réel, la référence du
 * transporteur et le statut réel. Aucune API partenaire n'étant intégrée,
 * IBXpress n'invente ni tarif ni suivi automatique.
 */

import { useCallback, useEffect, useState } from "react";

import { deliveryApiFetch, formatApiDetails } from "../../lib/delivery/clientApi";
import type { DeliveryOrder } from "../../lib/delivery/types";
import type { ProviderShipmentsResponse, ProvidersResponse } from "../../lib/delivery/apiTypes";

const STATUS_OPTIONS = [
  { value: "quoted", label: "Devis reçu" },
  { value: "submitted", label: "Confiée au transporteur" },
  { value: "in_transit", label: "En transit" },
  { value: "delivered", label: "Livrée" },
  { value: "failed", label: "Échec" },
  { value: "cancelled", label: "Annulée" },
];

interface Props {
  mission: DeliveryOrder;
  onChanged: () => void;
}

export default function SellerCarrierPanel({ mission, onChanged }: Props) {
  const [providers, setProviders] = useState<ProvidersResponse["providers"]>([]);
  const [shipment, setShipment] = useState<ProviderShipmentsResponse["shipments"][number] | null>(
    null,
  );
  const [externalRef, setExternalRef] = useState("");
  const [amount, setAmount] = useState("");
  const [trackingUrl, setTrackingUrl] = useState("");
  const [status, setStatus] = useState("submitted");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [info, setInfo] = useState("");

  const load = useCallback(async () => {
    const [catalog, existing] = await Promise.all([
      deliveryApiFetch<ProvidersResponse>("/api/delivery/partners"),
      deliveryApiFetch<ProviderShipmentsResponse>(
        `/api/delivery/missions/${mission.id}/provider-shipment`,
      ),
    ]);

    if (catalog.ok) setProviders(catalog.data.providers.filter((provider) => provider.isActive));
    if (existing.ok && existing.data.shipments.length > 0) {
      const current = existing.data.shipments[0];
      setShipment(current);
      setExternalRef(current.externalRef ?? "");
      setAmount(current.quotedAmount === null ? "" : String(current.quotedAmount));
      setTrackingUrl(current.trackingUrl ?? "");
      setStatus(current.status);
    }
  }, [mission.id]);

  useEffect(() => {
    void load();
  }, [load]);

  const provider = providers[0] ?? null;

  async function save() {
    if (!provider) return;
    setBusy(true);
    setError("");
    setInfo("");
    try {
      const result = await deliveryApiFetch<{ shipment: unknown }>(
        `/api/delivery/missions/${mission.id}/provider-shipment`,
        {
          method: "POST",
          body: JSON.stringify({
            providerCode: provider.code,
            externalRef,
            quotedAmount: amount === "" ? null : Number(amount),
            trackingUrl,
            status,
          }),
        },
      );

      if (!result.ok) {
        setError(`${result.error} ${formatApiDetails(result.details)}`.trim());
        return;
      }
      setInfo("Expédition externe enregistrée.");
      await load();
      onChanged();
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="mt-3 border-t border-gray-100 pt-3">
      <p className="text-[11px] font-bold text-gray-700 mb-2">Transporteur externe</p>

      <p className="text-[11px] text-amber-800 bg-amber-50 border border-amber-200 rounded-lg px-3 py-2 mb-2">
        Aucune API partenaire n&apos;est branchée : saisissez le devis et la référence réellement
        fournis par votre transporteur. IBXpress ne fabrique aucun tarif ni suivi.
      </p>

      {error && <p className="text-[11px] text-red-600 mb-2">{error}</p>}
      {info && <p className="text-[11px] text-green-700 mb-2">{info}</p>}

      {!provider && (
        <p className="text-[11px] text-gray-500">
          Aucun transporteur actif dans le catalogue : demandez à IBXpress de l&apos;activer.
        </p>
      )}

      {provider && (
        <div className="flex flex-col gap-2">
          <p className="text-[11px] text-gray-600">
            Transporteur : <span className="font-bold">{provider.name}</span>
            {shipment ? ` · enregistrée (${shipment.status})` : ""}
          </p>
          <div className="flex flex-col sm:flex-row gap-2">
            <input
              value={externalRef}
              onChange={(event) => setExternalRef(event.target.value)}
              placeholder="Référence du transporteur (bordereau, suivi…)"
              className="flex-1 border border-gray-200 rounded-lg px-3 py-2 text-xs"
            />
            <input
              value={amount}
              onChange={(event) => setAmount(event.target.value.replace(/[^0-9.]/g, ""))}
              placeholder="Montant du devis (FCFA)"
              className="w-40 border border-gray-200 rounded-lg px-3 py-2 text-xs"
            />
            <select
              value={status}
              onChange={(event) => setStatus(event.target.value)}
              className="border border-gray-200 rounded-lg px-2 py-2 text-xs"
            >
              {STATUS_OPTIONS.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </select>
          </div>
          <input
            value={trackingUrl}
            onChange={(event) => setTrackingUrl(event.target.value)}
            placeholder="Lien de suivi du transporteur (optionnel)"
            className="border border-gray-200 rounded-lg px-3 py-2 text-xs"
          />
          <button
            type="button"
            disabled={busy}
            onClick={save}
            className="self-start text-[11px] font-bold px-4 py-2 rounded-lg bg-orange-500 text-white hover:bg-orange-600 disabled:opacity-50"
          >
            {busy ? "Enregistrement…" : "Enregistrer l'expédition externe"}
          </button>
        </div>
      )}
    </div>
  );
}
