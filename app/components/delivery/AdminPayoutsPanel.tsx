"use client";

/**
 * IBXpress – Livraison : rémunérations vues par l'administration (§21, §30).
 *
 * L'administration peut : mettre à disposition (délai de sécurité, ou
 * dérogation MOTIVÉE), enregistrer un versement RÉEL (référence du prestataire
 * obligatoire — aucun paiement n'est simulé), ou retenir avec un motif.
 */

import { useCallback, useEffect, useState } from "react";

import { deliveryApiFetch, formatApiDetails } from "../../lib/delivery/clientApi";
import type { AdminPayoutsResponse, PayoutPayload } from "../../lib/delivery/apiTypes";

const FILTERS = [
  { value: "", label: "Toutes" },
  { value: "pending", label: "En attente" },
  { value: "available", label: "Disponibles" },
  { value: "paid", label: "Versées" },
  { value: "withheld", label: "Retenues" },
];

const STATUS_STYLES: Record<string, string> = {
  pending: "bg-amber-100 text-amber-800",
  available: "bg-green-100 text-green-700",
  paid: "bg-blue-100 text-blue-700",
  withheld: "bg-red-100 text-red-700",
  cancelled: "bg-gray-200 text-gray-700",
};

export default function AdminPayoutsPanel() {
  const [payouts, setPayouts] = useState<PayoutPayload[]>([]);
  const [providerConfigured, setProviderConfigured] = useState(false);
  const [filter, setFilter] = useState("");
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState("");
  const [error, setError] = useState("");
  const [info, setInfo] = useState("");
  const [notes, setNotes] = useState<Record<string, string>>({});
  const [references, setReferences] = useState<Record<string, string>>({});

  const load = useCallback(async () => {
    setError("");
    const query = filter ? `?status=${filter}` : "";
    const result = await deliveryApiFetch<AdminPayoutsResponse>(
      `/api/delivery/admin/payouts${query}`,
    );

    if (result.ok) {
      setPayouts(result.data.payouts);
      setProviderConfigured(result.data.payoutProviderConfigured);
    } else {
      setError(`${result.error} ${formatApiDetails(result.details)}`.trim());
    }

    setLoading(false);
  }, [filter]);

  useEffect(() => {
    void load();
  }, [load]);

  async function act(deliveryId: string, payload: Record<string, unknown>) {
    setBusyId(deliveryId);
    setError("");
    setInfo("");
    try {
      const result = await deliveryApiFetch<{ payout: PayoutPayload }>(
        "/api/delivery/admin/payouts",
        { method: "POST", body: JSON.stringify({ deliveryId, ...payload }) },
      );

      if (!result.ok) {
        setError(`${result.error} ${formatApiDetails(result.details)}`.trim());
        return;
      }
      setInfo(`Rémunération mise à jour : ${result.data.payout.status}.`);
      await load();
    } finally {
      setBusyId("");
    }
  }

  return (
    <div className="bg-white rounded-2xl border border-gray-100 p-5">
      <div className="flex items-center justify-between gap-3 mb-3">
        <h2 className="text-sm font-bold text-gray-900">Rémunérations des livreurs</h2>
        <button
          type="button"
          onClick={load}
          className="text-xs font-bold px-3 py-1.5 rounded-lg bg-gray-100 text-gray-700 hover:bg-gray-200"
        >
          Actualiser
        </button>
      </div>

      <div className="flex flex-wrap gap-2 mb-4">
        {FILTERS.map((option) => (
          <button
            key={option.value}
            type="button"
            onClick={() => setFilter(option.value)}
            className={`text-xs font-bold px-3 py-1.5 rounded-lg border ${
              filter === option.value
                ? "bg-orange-500 text-white border-orange-500"
                : "bg-white text-gray-700 border-gray-200 hover:bg-gray-50"
            }`}
          >
            {option.label}
          </button>
        ))}
      </div>

      {!providerConfigured && (
        <p className="text-[11px] text-amber-800 bg-amber-50 border border-amber-200 rounded-xl px-3 py-2 mb-3">
          Aucun prestataire de paiement n&apos;est intégré : « Enregistrer un versement » sert
          uniquement à consigner un versement RÉELLEMENT effectué par ailleurs (référence
          obligatoire). Aucun paiement n&apos;est déclenché par la plateforme.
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

      {!loading && payouts.length === 0 && (
        <p className="text-sm text-gray-500">Aucune rémunération dans ce filtre.</p>
      )}

      <div className="flex flex-col gap-3">
        {payouts.map((payout) => (
          <div key={payout.id} className="border border-gray-100 rounded-xl px-4 py-3">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div>
                <p className="text-xs font-bold text-gray-900">
                  Mission {payout.deliveryId.slice(0, 8)}
                  <span
                    className={`ml-2 text-[10px] font-bold px-2 py-0.5 rounded-full ${
                      STATUS_STYLES[payout.status] ?? "bg-gray-100 text-gray-700"
                    }`}
                  >
                    {payout.status}
                  </span>
                </p>
                <p className="text-[11px] text-gray-500 mt-1">{payout.explanation ?? ""}</p>
                {payout.paymentReference && (
                  <p className="text-[11px] text-gray-400">
                    Versement : {payout.paymentProvider} · {payout.paymentReference}
                  </p>
                )}
              </div>
              <p className="text-sm font-bold text-gray-900">
                {payout.amount.toLocaleString("fr-FR")} {payout.currency}
              </p>
            </div>

            <div className="mt-3 flex flex-col sm:flex-row gap-2">
              <input
                value={notes[payout.deliveryId] ?? ""}
                onChange={(event) =>
                  setNotes((current) => ({ ...current, [payout.deliveryId]: event.target.value }))
                }
                placeholder="Motif (dérogation, retenue…)"
                className="flex-1 border border-gray-200 rounded-lg px-3 py-2 text-xs"
              />
              <input
                value={references[payout.deliveryId] ?? ""}
                onChange={(event) =>
                  setReferences((current) => ({
                    ...current,
                    [payout.deliveryId]: event.target.value,
                  }))
                }
                placeholder="Référence du versement réel"
                className="flex-1 border border-gray-200 rounded-lg px-3 py-2 text-xs"
              />
            </div>

            <div className="mt-2 flex flex-wrap gap-2">
              <button
                type="button"
                disabled={busyId === payout.deliveryId}
                onClick={() => act(payout.deliveryId, { action: "release" })}
                className="text-xs font-bold px-3 py-1.5 rounded-lg bg-green-50 text-green-700 hover:bg-green-100 disabled:opacity-50"
              >
                Mettre à disposition
              </button>
              <button
                type="button"
                disabled={busyId === payout.deliveryId}
                onClick={() =>
                  act(payout.deliveryId, {
                    action: "release",
                    force: true,
                    note: notes[payout.deliveryId] ?? "",
                  })
                }
                className="text-xs font-bold px-3 py-1.5 rounded-lg bg-white border border-green-200 text-green-700 hover:bg-green-50 disabled:opacity-50"
              >
                Dérogation motivée
              </button>
              <button
                type="button"
                disabled={busyId === payout.deliveryId}
                onClick={() =>
                  act(payout.deliveryId, {
                    action: "mark_paid",
                    provider: "manual",
                    reference: references[payout.deliveryId] ?? "",
                    note: notes[payout.deliveryId] ?? "",
                  })
                }
                className="text-xs font-bold px-3 py-1.5 rounded-lg bg-blue-50 text-blue-700 hover:bg-blue-100 disabled:opacity-50"
              >
                Enregistrer un versement
              </button>
              <button
                type="button"
                disabled={busyId === payout.deliveryId}
                onClick={() =>
                  act(payout.deliveryId, {
                    action: "withhold",
                    reason: notes[payout.deliveryId] ?? "",
                  })
                }
                className="text-xs font-bold px-3 py-1.5 rounded-lg bg-red-50 text-red-700 hover:bg-red-100 disabled:opacity-50"
              >
                Retenir (motif obligatoire)
              </button>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
