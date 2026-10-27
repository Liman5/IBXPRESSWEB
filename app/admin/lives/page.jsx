"use client";

/**
 * IBXpress – Page dédiée à la gestion des lives.
 *
 * Le panneau est le MÊME que la section « Lives en direct » de `/admin`
 * (`AdminLivesPanel`) : une seule logique, deux points d'entrée. La page reste
 * protégée par `app/admin/lives/layout.jsx` (404 si `LIVE_ENABLED` est faux).
 */

import Link from "next/link";

import AdminLivesPanel from "../../components/admin/AdminLivesPanel";

export default function AdminLivesPage() {
  return (
    <div className="min-h-screen bg-zinc-50">
      <header className="border-b border-zinc-200 bg-white">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-2 px-4 py-3">
          <div>
            <h1 className="flex items-center gap-2 text-lg font-extrabold text-zinc-900">
              <span className="material-icons text-red-600">sensors</span>
              Lives en direct
            </h1>
            <p className="text-xs text-zinc-500">
              Surveillance et coupure d&apos;urgence — IBXpress administration
            </p>
          </div>
          <Link
            href="/admin"
            className="rounded-xl bg-zinc-900 px-3 py-2 text-xs font-bold text-white hover:bg-zinc-800"
          >
            Administration
          </Link>
        </div>
      </header>

      <main className="mx-auto max-w-6xl px-4 py-5">
        <AdminLivesPanel showDedicatedLink={false} />
      </main>
    </div>
  );
}
