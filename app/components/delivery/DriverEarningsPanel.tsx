"use client";

/**
 * IBXpress – Livraison : gains du livreur (§21, §28 « Gains »).
 *
 * Lecture seule : le livreur ne peut ni modifier un état, ni déclencher un
 * versement. Les montants affichés proviennent du serveur, jamais d'un calcul
 * local. Aucun prestataire de paiement n'étant intégré, l'interface le dit.
 */

import { useCallback, useEffect, useState } from "react";

import { deliveryApiFetch, formatApiDetails } from "../../lib/delivery/clientApi";
import type { DriverEarningsResponse } from "../../lib/delivery/apiTypes";

const STATUS_STYLES: Record<string, string> = {
  pending: "bg-amber-100 text-amber-800",
  available: "bg-green-100 text-green-700",
  paid: "bg-blue-100 text-blue-700",
  withheld: "bg-red-100 text-red-700",
  cancelled: "bg-gray-200 text-gray-700",
};

export default function DriverEarningsPanel() {
  const [data, setData] = useState<DriverEarningsResponse | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    setError("");
    const result = await deliveryApiFetch<DriverEarningsResponse>(
      "/api/delivery/drivers/me/earnings",
    );

    if (result.ok) {
      setData(result.data);
    } else if (result.status !== 401 && result.status !== 404) {
      setError(`${result.error} ${formatApiDetails(result.details)}`.trim());
    }

    setLoading(false);
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  if (loading) {
    return (
      <div className="bg-white rounded-2xl border border-gray-100 p-6 text-sm text-gray-500 mb-6">
        Chargement de vos gains…
      </div>
    );
  }

  const summary = data?.summary;

  return (
    <div className="bg-white rounded-2xl border border-gray-100 p-5 mb-6">
      <div className="flex items-start justify-between gap-3 mb-3">
        <h2 className="text-sm font-bold text-gray-900">Mes gains</h2>
        <button
          type="button"
          onClick={load}
          className="text-xs font-bold px-3 py-1.5 rounded-lg bg-gray-100 text-gray-700 hover:bg-gray-200"
        >
          Actualiser
        </button>
      </div>

      {error && (
        <p className="text-xs text-red-600 bg-red-50 border border-red-100 rounded-xl px-3 py-2 mb-3">
          {error}
        </p>
      )}

      <a href="/wallet" className="block py-3 text-teal-800 font-bold">Portefeuille · choisir Livreur pour les retraits →</a>
      {summary && (
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 mb-4">
          <div className="border border-amber-100 bg-amber-50 rounded-xl px-3 py-2">
            <p className="text-[11px] text-amber-800">En attente</p>
            <p className="text-sm font-bold text-amber-900">
              {summary.pending.toLocaleString("fr-FR")} {summary.currency}
            </p>
          </div>
          <div className="border border-green-100 bg-green-50 rounded-xl px-3 py-2">
            <p className="text-[11px] text-green-700">Disponible</p>
            <p className="text-sm font-bold text-green-800">
              {data?.wallet?data.wallet.available.toLocaleString("fr-FR")+" "+data.wallet.currency:"—"}
            </p>
          </div>
          <div className="border border-blue-100 bg-blue-50 rounded-xl px-3 py-2">
            <p className="text-[11px] text-blue-700">Versé</p>
            <p className="text-sm font-bold text-blue-800">
              {summary.paid.toLocaleString("fr-FR")} {summary.currency}
            </p>
          </div>
          <div className="border border-red-100 bg-red-50 rounded-xl px-3 py-2">
            <p className="text-[11px] text-red-700">Retenu</p>
            <p className="text-sm font-bold text-red-800">
              {summary.withheld.toLocaleString("fr-FR")} {summary.currency}
            </p>
          </div>
        </div>
      )}

      <p className="text-[11px] text-gray-500 mb-3">
        Les gains ne deviennent « disponibles » qu&apos;après la livraison effective et un délai de
        sécurité de {data?.holdHours ?? 24} h. Le versement dépend du prestataire de paiement
        IBXpress : aucun paiement automatique n&apos;est déclenché par cette plateforme.
      </p>

      {data && data.payouts.length === 0 && (
        <p className="text-sm text-gray-500">Aucun gain enregistré pour le moment.</p>
      )}

      {data && data.payouts.length > 0 && (
        <div className="flex flex-col gap-2">
          {data.payouts.map((payout) => (
            <div
              key={payout.id}
              className="border border-gray-100 rounded-xl px-3 py-2 flex items-start justify-between gap-3"
            >
              <div className="min-w-0">
                <p className="text-xs font-bold text-gray-900">
                  Commande #{payout.deliveryId.slice(0, 8)}
                  <span
                    className={`ml-2 text-[10px] font-bold px-2 py-0.5 rounded-full ${
                      STATUS_STYLES[payout.status] ?? "bg-gray-100 text-gray-700"
                    }`}
                  >
                    {({pending:"En attente",available:"Disponible",paid:"Versé",withheld:"Retenu",cancelled:"Annulé"} as Record<string,string>)[payout.status]??"À vérifier"}
                  </span>
                </p>
                <p className="text-[11px] text-gray-500 mt-1">{payout.explanation ?? ""}</p>
                {payout.paymentReference && (
                  <p className="text-[11px] text-gray-400 mt-0.5">
                    Réf. versement : {payout.paymentReference}
                  </p>
                )}
              </div>
              <p className="shrink-0 text-sm font-bold text-gray-900">
                {payout.amount.toLocaleString("fr-FR")} {payout.currency}
              </p>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
