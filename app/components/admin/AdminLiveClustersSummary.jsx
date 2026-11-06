"use client";

/**
 * IBXpress – Admin : RÉSUMÉ DES INFRASTRUCTURES LIVE (vue d'ensemble).
 *
 * Version compacte du panneau de gestion : elle répond à une seule question —
 * « quelles sont mes infrastructures et dans quel état sont-elles ? » — sans
 * quitter la page d'accueil de l'administration.
 *
 * Lecture seule ici : la modification se fait sur `/admin/live-clusters`.
 */

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";

import { loadAdminLiveClusters } from "../../lib/live/client";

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

export default function AdminLiveClustersSummary() {
  const [clusters, setClusters] = useState([]);
  const [available, setAvailable] = useState(true);
  const [loading, setLoading] = useState(true);

  const refresh = useCallback(async () => {
    const result = await loadAdminLiveClusters();
    if (result.ok) {
      setClusters(result.data?.clusters ?? []);
      setAvailable(result.data?.available !== false);
    }
    setLoading(false);
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  if (loading) {
    return <div className="h-24 animate-pulse rounded-2xl bg-zinc-100" />;
  }

  if (!available) {
    return (
      <section className="rounded-2xl border border-dashed border-amber-300 bg-amber-50 p-4">
        <h2 className="flex items-center gap-2 font-bold text-amber-900">
          <span className="material-icons text-amber-600">dns</span>
          Infrastructures live
        </h2>
        <p className="mt-1 text-xs text-amber-800">
          Migration <code>98_live_clusters.sql</code> non appliquée. Le live fonctionne avec la
          configuration d&apos;environnement (LiveKit Cloud).
        </p>
      </section>
    );
  }

  const active = clusters.filter((cluster) => cluster.status === "ACTIVE" && cluster.isEnabled);

  return (
    <section className="rounded-2xl border border-gray-100 bg-white p-4">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <h2 className="flex items-center gap-2 font-bold text-gray-900">
          <span className="material-icons text-red-600">dns</span>
          Infrastructures live
        </h2>
        <div className="flex items-center gap-2">
          <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-[10px] font-bold text-emerald-700">
            {active.length} active(s)
          </span>
          <Link
            href="/admin/live-clusters"
            className="rounded-xl border border-zinc-200 px-3 py-1.5 text-[11px] font-bold text-zinc-700 hover:bg-zinc-50"
          >
            Gérer les clusters
          </Link>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
        {clusters.map((cluster) => (
          <article key={cluster.id} className="rounded-xl border border-zinc-100 p-3">
            <div className="flex items-center gap-2">
              <span
                className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${STATUS_STYLES[cluster.status]}`}
              >
                {STATUS_LABELS[cluster.status]}
              </span>
              {cluster.isDefault ? (
                <span className="rounded-full bg-orange-100 px-2 py-0.5 text-[10px] font-bold text-orange-700">
                  PAR DÉFAUT
                </span>
              ) : null}
            </div>
            <p className="mt-1.5 truncate text-sm font-bold text-zinc-900">{cluster.name}</p>
            <p className="truncate text-[10px] text-zinc-500">
              {cluster.provider}
              {cluster.region ? ` · ${cluster.region}` : ""} · {cluster.activeLives} live(s)
            </p>
            <p className="mt-1 truncate text-[10px] text-zinc-400">
              {cluster.livekitUrl ?? "URL d'environnement (LIVEKIT_URL)"}
            </p>
          </article>
        ))}
      </div>

      {clusters.length === 0 ? (
        <p className="rounded-xl border border-dashed border-zinc-300 px-3 py-4 text-center text-xs text-zinc-500">
          Aucun cluster enregistré. Ouvrez « Gérer les clusters » pour en créer un.
        </p>
      ) : null}
    </section>
  );
}
