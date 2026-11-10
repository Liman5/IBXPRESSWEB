"use client";

/**
 * IBXpress – Administration : KPI de la vue d'ensemble (données réelles).
 *
 * Remplace `MOCK_STATS` (« 12 430 utilisateurs », « 1.2M $ ») par un appel à
 * `/api/admin/overview`. Un comptage impossible s'affiche « — » plutôt qu'un
 * chiffre inventé : mieux vaut une absence visible qu'un faux indicateur.
 */

import { useCallback, useEffect, useState } from "react";

import { deliveryApiFetch } from "../../lib/delivery/clientApi";

/** Formatage lisible d'un montant (FCFA par défaut). */
function formatAmount(revenue) {
  if (!revenue) return "—";
  const amount = Number(revenue.amount);
  if (!Number.isFinite(amount)) return "—";
  const formatted = new Intl.NumberFormat("fr-FR", { maximumFractionDigits: 0 }).format(amount);
  return `${formatted} ${revenue.currency ?? ""}`.trim();
}

function formatCount(value) {
  const number = Number(value);
  if (!Number.isFinite(number)) return "—";
  return new Intl.NumberFormat("fr-FR").format(number);
}

export default function AdminOverviewStats() {
  const [stats, setStats] = useState(null);
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    const result = await deliveryApiFetch("/api/admin/overview");
    if (!result.ok) {
      setError(result.error ?? "Indicateurs indisponibles.");
      return;
    }
    setError("");
    setStats(result.data);
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const cards = [
    { icon: "people", label: "Utilisateurs", value: stats ? formatCount(stats.users) : "…" },
    { icon: "store", label: "Vendeurs approuvés", value: stats ? formatCount(stats.sellers) : "…" },
    { icon: "inventory_2", label: "Produits", value: stats ? formatCount(stats.products) : "…" },
    { icon: "shopping_bag", label: "Commandes", value: stats ? formatCount(stats.orders) : "…" },
    { icon: "payments", label: "Revenu (non annulé)", value: stats ? formatAmount(stats.revenue) : "…" },
    { icon: "rate_review", label: "Avis", value: stats ? formatCount(stats.reviews) : "…" },
  ];

  return (
    <div className="flex flex-col gap-3">
      {error && (
        <p className="text-sm text-red-600 bg-red-50 rounded-xl px-3 py-2" role="alert">
          {error}
        </p>
      )}

      <div className="grid grid-cols-2 lg:grid-cols-3 gap-4">
        {cards.map((card) => (
          <div key={card.label} className="bg-white rounded-2xl border border-gray-100 p-5">
            <div className="flex items-center gap-3 mb-3">
              <div className="w-10 h-10 bg-red-50 rounded-xl flex items-center justify-center">
                <span className="material-icons text-red-500 text-xl" aria-hidden="true">
                  {card.icon}
                </span>
              </div>
              <span className="text-sm text-gray-500">{card.label}</span>
            </div>
            <div className="text-2xl font-extrabold text-gray-900">{card.value}</div>
          </div>
        ))}
      </div>

      {stats && stats.pendingSellers > 0 && (
        <p className="text-xs text-orange-700 bg-orange-50 rounded-xl px-3 py-2">
          {stats.pendingSellers} candidature(s) vendeur en attente de décision — section
          « Vendeurs ».
        </p>
      )}
    </div>
  );
}
