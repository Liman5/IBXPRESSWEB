"use client";

import {notifyAdminResult} from "../admin/AdminSaveFeedback";
/**
 * IBXpress – Livraison : transporteurs et partenaires (administration, §31).
 *
 * AUCUNE API partenaire n'est intégrée : chaque partenaire est affiché avec son
 * état réel (`implemented: false` tant qu'aucun adapter n'est déployé). Un
 * transporteur inactif ne peut plus recevoir d'expédition.
 */

import { useCallback, useEffect, useState } from "react";

import { deliveryApiFetch, formatApiDetails } from "../../lib/delivery/clientApi";
import type { ProvidersResponse } from "../../lib/delivery/apiTypes";

export default function AdminPartnersPanel() {
  const [providers, setProviders] = useState<ProvidersResponse["providers"]>([]);
  const [apiImplemented, setApiImplemented] = useState(false);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [info, setInfo] = useState("");

  const load = useCallback(async () => {
    setError("");
    const result = await deliveryApiFetch<ProvidersResponse>("/api/delivery/partners");
    if (result.ok) {
      setProviders(result.data.providers);
      setApiImplemented(result.data.apiPartnersImplemented);
    } else {
      setError(`${result.error} ${formatApiDetails(result.details)}`.trim());
    }
    setLoading(false);
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  async function toggle(code: string, isActive: boolean) {
    setBusy(code);
    setError("");
    setInfo("");
    try {
      const result = await deliveryApiFetch<{ provider: { code: string } }>("/api/delivery/partners", {
        method: "POST",
        body: JSON.stringify({ code, isActive }),
      });

      if (!result.ok) {
        setError(`${result.error} ${formatApiDetails(result.details)}`.trim());
        return;
      }
      setInfo(isActive ? "Transporteur activé." : "Transporteur désactivé.");notifyAdminResult(isActive?"Transporteur activé.":"Transporteur désactivé.");
      await load();
    } finally {
      setBusy("");
    }
  }

  return (
    <div className="bg-white rounded-2xl border border-gray-100 p-5">
      <h2 className="text-sm font-bold text-gray-900 mb-1">Transporteurs et partenaires</h2>

      {!apiImplemented && (
        <p className="text-[11px] text-amber-800 bg-amber-50 border border-amber-200 rounded-xl px-3 py-2 mb-4">
          Aucune API de partenaire n&apos;est intégrée à ce jour. Le mode « manuel » permet de
          consigner une expédition réellement confiée à un transporteur (devis, référence, statut),
          sans qu&apos;IBXpress ne simule jamais de tarif ni de suivi automatique.
        </p>
      )}

      {error && (
        <p className="text-xs text-red-600 bg-red-50 border border-red-100 rounded-xl px-3 py-2 mb-3">
          {error}
        </p>
      )}
      {info && (
        <p className="text-xs text-green-700 bg-green-50 border border-green-100 rounded-xl px-3 py-2 mb-3">
          {info}
        </p>
      )}

      {loading && <p className="text-sm text-gray-500">Chargement…</p>}

      <div className="flex flex-col gap-2">
        {providers.map((provider) => (
          <div
            key={provider.code}
            className="border border-gray-100 rounded-xl px-3 py-2 flex flex-wrap items-center justify-between gap-2"
          >
            <div className="min-w-0">
              <p className="text-xs font-bold text-gray-900">
                {provider.name}
                <span className="ml-2 text-[10px] text-gray-500">{provider.code}</span>
                <span
                  className={`ml-2 text-[10px] font-bold px-2 py-0.5 rounded-full ${
                    provider.isActive
                      ? "bg-green-100 text-green-700"
                      : "bg-gray-200 text-gray-700"
                  }`}
                >
                  {provider.isActive ? "actif" : "inactif"}
                </span>
                <span
                  className={`ml-1 text-[10px] font-bold px-2 py-0.5 rounded-full ${
                    provider.implemented
                      ? "bg-blue-100 text-blue-700"
                      : "bg-amber-100 text-amber-800"
                  }`}
                >
                  {provider.implemented ? "adapter déployé" : "adapter absent"}
                </span>
              </p>
              <p className="text-[11px] text-gray-500">
                {provider.kind}
                {provider.countryCode ? ` · ${provider.countryCode}` : ""} · API{" "}
                {provider.supportsApi ? "oui" : "non"}
                {provider.notes ? ` · ${provider.notes}` : ""}
              </p>
            </div>

            <button
              type="button"
              disabled={busy === provider.code}
              onClick={() => toggle(provider.code, !provider.isActive)}
              className="text-[11px] font-bold px-3 py-1.5 rounded-lg bg-white border border-gray-200 text-gray-700 hover:bg-gray-50 disabled:opacity-50"
            >
              {provider.isActive ? "Désactiver" : "Activer"}
            </button>
          </div>
        ))}
      </div>
    </div>
  );
}
