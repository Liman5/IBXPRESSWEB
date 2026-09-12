"use client";

/**
 * IBXpress – Livraison : équipe de livraison du vendeur (§22, §29).
 *
 * Le vendeur ajoute ses propres livreurs et peut les suspendre. Ces personnes
 * ne sont PAS des livreurs IBXpress : elles ne reçoivent aucune mission
 * IBXpress et leur rémunération reste à la charge du vendeur.
 */

import { useCallback, useEffect, useState } from "react";

import { deliveryApiFetch, formatApiDetails } from "../../lib/delivery/clientApi";
import type { SellerDriversResponse, SellerDriverRecord } from "../../lib/delivery/apiTypes";

const STATUS_LABELS: Record<string, string> = {
  active: "Actif",
  suspended: "Suspendu",
  removed: "Retiré",
};

const STATUS_STYLES: Record<string, string> = {
  active: "bg-green-100 text-green-700",
  suspended: "bg-amber-100 text-amber-800",
  removed: "bg-gray-200 text-gray-700",
};

export default function SellerDeliveryTeamPanel() {
  const [drivers, setDrivers] = useState<SellerDriverRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [info, setInfo] = useState("");
  const [form, setForm] = useState({ fullName: "", phone: "", internalRef: "" });

  const load = useCallback(async () => {
    setError("");
    const result = await deliveryApiFetch<SellerDriversResponse>("/api/delivery/seller/drivers");

    if (result.ok) {
      setDrivers(result.data.drivers);
    } else if (result.status === 403) {
      setError("Un compte vendeur est requis pour gérer une équipe de livraison.");
    } else if (result.status !== 401) {
      setError(`${result.error} ${formatApiDetails(result.details)}`.trim());
    }

    setLoading(false);
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  async function addDriver() {
    setBusy(true);
    setError("");
    setInfo("");
    try {
      const result = await deliveryApiFetch<{ driver: SellerDriverRecord }>(
        "/api/delivery/seller/drivers",
        { method: "POST", body: JSON.stringify(form) },
      );

      if (!result.ok) {
        setError(`${result.error} ${formatApiDetails(result.details)}`.trim());
        return;
      }
      setForm({ fullName: "", phone: "", internalRef: "" });
      setInfo("Livreur ajouté à votre équipe.");
      await load();
    } finally {
      setBusy(false);
    }
  }

  async function setStatus(driverId: string, status: string) {
    setBusy(true);
    setError("");
    try {
      const result = await deliveryApiFetch<{ driver: SellerDriverRecord }>(
        "/api/delivery/seller/drivers",
        { method: "PATCH", body: JSON.stringify({ driverId, status }) },
      );

      if (!result.ok) {
        setError(`${result.error} ${formatApiDetails(result.details)}`.trim());
        return;
      }
      await load();
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="bg-white rounded-2xl border border-gray-100 p-5">
      <h2 className="text-sm font-bold text-gray-900 mb-1">Mon équipe de livraison</h2>
      <p className="text-xs text-gray-500 mb-4">
        Ces livreurs sont les vôtres : IBXpress ne les rémunère pas et ne leur confie aucune
        mission IBXpress. IBXpress conserve le suivi, les codes et les preuves de chaque livraison.
      </p>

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

      <div className="flex flex-col sm:flex-row gap-2 mb-4">
        <input
          value={form.fullName}
          onChange={(event) => setForm({ ...form, fullName: event.target.value })}
          placeholder="Nom du livreur"
          className="flex-1 border border-gray-200 rounded-lg px-3 py-2 text-xs"
        />
        <input
          value={form.phone}
          onChange={(event) => setForm({ ...form, phone: event.target.value })}
          placeholder="Téléphone"
          className="flex-1 border border-gray-200 rounded-lg px-3 py-2 text-xs"
        />
        <input
          value={form.internalRef}
          onChange={(event) => setForm({ ...form, internalRef: event.target.value })}
          placeholder="Identifiant interne (optionnel)"
          className="flex-1 border border-gray-200 rounded-lg px-3 py-2 text-xs"
        />
        <button
          type="button"
          disabled={busy || form.fullName.trim().length < 2 || form.phone.trim().length < 8}
          onClick={addDriver}
          className="shrink-0 text-xs font-bold px-4 py-2 rounded-lg bg-orange-500 text-white hover:bg-orange-600 disabled:opacity-50"
        >
          Ajouter
        </button>
      </div>

      {loading && <p className="text-sm text-gray-500">Chargement de votre équipe…</p>}

      {!loading && drivers.length === 0 && (
        <p className="text-sm text-gray-500">Aucun livreur dans votre équipe pour le moment.</p>
      )}

      <div className="flex flex-col gap-2">
        {drivers.map((driver) => (
          <div
            key={driver.id}
            className="border border-gray-100 rounded-xl px-3 py-2 flex flex-wrap items-center justify-between gap-2"
          >
            <div className="min-w-0">
              <p className="text-xs font-bold text-gray-900">
                {driver.fullName}
                <span
                  className={`ml-2 text-[10px] font-bold px-2 py-0.5 rounded-full ${
                    STATUS_STYLES[driver.status] ?? "bg-gray-100 text-gray-700"
                  }`}
                >
                  {STATUS_LABELS[driver.status] ?? driver.status}
                </span>
              </p>
              <p className="text-[11px] text-gray-500">
                {driver.phone}
                {driver.internalRef ? ` · réf. ${driver.internalRef}` : ""}
              </p>
              {driver.status === "suspended" && (
                <p className="text-[11px] text-amber-700">
                  Suspendu : aucune nouvelle expédition ne peut lui être confiée.
                </p>
              )}
            </div>

            <div className="flex gap-2">
              <button
                type="button"
                disabled={busy}
                onClick={() =>
                  setStatus(driver.id, driver.status === "active" ? "suspended" : "active")
                }
                className="text-[11px] font-bold px-3 py-1.5 rounded-lg bg-white border border-gray-200 text-gray-700 hover:bg-gray-50 disabled:opacity-50"
              >
                {driver.status === "active" ? "Suspendre" : "Réactiver"}
              </button>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
