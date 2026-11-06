"use client";

/**
 * IBXpress – Page dédiée aux INFRASTRUCTURES LIVE (clusters média).
 *
 * Objectif : que l'administration puisse VOIR et configurer les clusters même
 * quand ils ne diffusent encore rien (clusters 2 et 3 réservés, par exemple).
 *
 * Cette page n'est pas conditionnée par `LIVE_ENABLED` : l'infrastructure existe
 * indépendamment de l'ouverture commerciale du live, et il est utile de la
 * préparer avant l'ouverture.
 */

import Link from "next/link";

import AdminLiveClustersPanel from "../../components/admin/AdminLiveClustersPanel";

export default function AdminLiveClustersPage() {
  return (
    <div className="min-h-screen bg-zinc-50">
      <header className="border-b border-zinc-200 bg-white">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-2 px-4 py-3">
          <div>
            <h1 className="flex items-center gap-2 text-lg font-extrabold text-zinc-900">
              <span className="material-icons text-red-600">dns</span>
              Clusters média
            </h1>
            <p className="text-xs text-zinc-500">
              Infrastructures de diffusion (LiveKit Cloud, OVH, autre) — IBXpress administration
            </p>
          </div>
          <div className="flex items-center gap-2">
            <Link
              href="/admin/lives"
              className="rounded-xl border border-zinc-200 px-3 py-2 text-xs font-bold text-zinc-700 hover:bg-zinc-50"
            >
              Lives en direct
            </Link>
            <Link
              href="/admin"
              className="rounded-xl bg-zinc-900 px-3 py-2 text-xs font-bold text-white hover:bg-zinc-800"
            >
              Administration
            </Link>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-6xl px-4 py-5">
        <AdminLiveClustersPanel />
      </main>
    </div>
  );
}
