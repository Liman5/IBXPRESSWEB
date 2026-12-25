"use client";

import {notifyAdminResult} from "./AdminSaveFeedback";
/**
 * IBXpress – Admin : CLUSTERS LIVE.
 *
 * Permet à l'administration de voir l'état des infrastructures média, de les
 * activer/désactiver, de les passer en maintenance ou en DRAINING, et d'ajuster
 * priorité et poids de capacité.
 *
 * Important : aucun secret LiveKit n'apparaît ici — seulement l'URL publique.
 */

import { useCallback, useEffect, useState } from "react";

import { loadAdminLiveClusters, updateAdminLiveCluster } from "../../lib/live/client";

const STATUS_LABELS = {
  ACTIVE: "Actif",
  DRAINING: "Draining",
  MAINTENANCE: "Maintenance",
  UNAVAILABLE: "Indisponible",
  DISABLED: "Désactivé",
};

const STATUS_STYLES = {
  ACTIVE: "bg-emerald-100 text-emerald-700",
  DRAINING: "bg-amber-100 text-amber-700",
  MAINTENANCE: "bg-sky-100 text-sky-700",
  UNAVAILABLE: "bg-rose-100 text-rose-700",
  DISABLED: "bg-zinc-100 text-zinc-500",
};

export default function AdminLiveClustersPanel() {
  const [clusters, setClusters] = useState([]);
  const [available, setAvailable] = useState(true);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState("");

  const refresh = useCallback(async () => {
    const result = await loadAdminLiveClusters();
    if (!result.ok) {
      setError(result.reason || "Impossible de charger les clusters.");
      setLoading(false);
      return;
    }
    setClusters(result.data?.clusters ?? []);
    setAvailable(result.data?.available !== false);
    setError("");
    setLoading(false);
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const patch = async (clusterId, body) => {
    setBusy(clusterId);
    const result = await updateAdminLiveCluster(clusterId, body);
    setBusy("");
    if (!result.ok) {
      setError(result.reason || "Modification impossible.");
      return;
    }
    notifyAdminResult("Cluster média mis à jour.");
    await refresh();
  };

  if (loading) {
    return <div className="h-24 animate-pulse rounded-2xl bg-zinc-100" />;
  }

  if (!available) {
    return (
      <div className="rounded-2xl border border-dashed border-amber-300 bg-amber-50 px-4 py-6 text-center">
        <p className="text-sm font-semibold text-amber-800">Infrastructure non initialisée</p>
        <p className="mt-1 text-xs text-amber-700">
          Exécutez la migration <code>98_live_clusters.sql</code> dans Supabase, puis rechargez.
          En attendant, le live continue de fonctionner avec LiveKit Cloud (configuration
          d&apos;environnement).
        </p>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-4">
      <div className="rounded-2xl border border-gray-100 bg-white p-5">
        <h2 className="flex items-center gap-2 font-bold text-gray-900">
          <span className="material-icons text-red-600">dns</span>
          Clusters média
        </h2>
        <p className="mt-1 text-xs text-gray-500">
          Chaque live est rattaché à UN cluster jusqu&apos;à sa fin. Seuls les clusters
          <strong> actifs et activés</strong> reçoivent de nouveaux lives.
        </p>
      </div>

      {error ? (
        <p className="rounded-xl bg-red-50 px-3 py-2 text-sm font-semibold text-red-600">{error}</p>
      ) : null}

      <div className="flex flex-col gap-3">
        {clusters.map((cluster) => (
          <article key={cluster.id} className="rounded-2xl border border-gray-100 bg-white p-4">
            <div className="flex flex-wrap items-center gap-2">
              <span
                className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${STATUS_STYLES[cluster.status]}`}
              >
                {STATUS_LABELS[cluster.status]}
              </span>
              <p className="min-w-0 flex-1 truncate text-sm font-bold text-zinc-900">
                {cluster.name}
              </p>
              {cluster.isDefault ? (
                <span className="rounded-full bg-orange-100 px-2 py-0.5 text-[10px] font-bold text-orange-700">
                  PAR DÉFAUT
                </span>
              ) : null}
              <span className="text-[10px] font-semibold text-zinc-500">
                {cluster.activeLives} live(s) actif(s)
              </span>
            </div>

            <p className="mt-1 truncate text-[11px] text-zinc-500">
              {cluster.provider}
              {cluster.region ? ` · ${cluster.region}` : ""} ·{" "}
              {cluster.livekitUrl ?? "URL d'environnement (LIVEKIT_URL)"}
            </p>

            <div className="mt-3 flex flex-wrap items-center gap-2">
              <label className="flex items-center gap-1 text-[11px] font-semibold text-zinc-600">
                Statut
                <select
                  value={cluster.status}
                  disabled={busy === cluster.id}
                  onChange={(event) => void patch(cluster.id, { status: event.target.value })}
                  className="rounded-lg border border-zinc-200 px-2 py-1 text-[11px]"
                >
                  {Object.entries(STATUS_LABELS).map(([value, label]) => (
                    <option key={value} value={value}>
                      {label}
                    </option>
                  ))}
                </select>
              </label>

              <button
                type="button"
                disabled={busy === cluster.id}
                onClick={() => void patch(cluster.id, { isEnabled: !cluster.isEnabled })}
                className={`rounded-lg px-2 py-1 text-[11px] font-bold ${
                  cluster.isEnabled
                    ? "bg-emerald-50 text-emerald-700"
                    : "bg-zinc-100 text-zinc-500"
                }`}
              >
                {cluster.isEnabled ? "Activé" : "Désactivé"}
              </button>

              <button
                type="button"
                disabled={busy === cluster.id || cluster.isDefault}
                onClick={() => void patch(cluster.id, { isDefault: true })}
                className="rounded-lg bg-zinc-100 px-2 py-1 text-[11px] font-bold text-zinc-600 disabled:opacity-50"
              >
                Définir par défaut
              </button>

              <label className="flex items-center gap-1 text-[11px] font-semibold text-zinc-600">
                Priorité
                <input
                  type="number"
                  min="0"
                  max="10000"
                  defaultValue={cluster.priority}
                  disabled={busy === cluster.id}
                  onBlur={(event) => {
                    const priority = Number(event.target.value);
                    if (Number.isFinite(priority) && priority !== cluster.priority) {
                      void patch(cluster.id, { priority });
                    }
                  }}
                  className="w-16 rounded-lg border border-zinc-200 px-1.5 py-1 text-[11px]"
                />
              </label>

              <label className="flex items-center gap-1 text-[11px] font-semibold text-zinc-600">
                Poids
                <input
                  type="number"
                  min="0"
                  max="10000"
                  defaultValue={cluster.capacityWeight}
                  disabled={busy === cluster.id}
                  onBlur={(event) => {
                    const capacityWeight = Number(event.target.value);
                    if (Number.isFinite(capacityWeight) && capacityWeight !== cluster.capacityWeight) {
                      void patch(cluster.id, { capacityWeight });
                    }
                  }}
                  className="w-16 rounded-lg border border-zinc-200 px-1.5 py-1 text-[11px]"
                />
              </label>
            </div>
          </article>
        ))}
      </div>

      <p className="text-[11px] text-zinc-400">
        Un cluster en <strong>DRAINING</strong> garde ses lives en cours mais n&apos;en reçoit plus
        de nouveaux. Les clés API ne sont jamais stockées en base : elles restent dans les
        variables d&apos;environnement du serveur.
      </p>
    </div>
  );
}
