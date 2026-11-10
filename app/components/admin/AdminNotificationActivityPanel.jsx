"use client";

/**
 * IBXpress – Administration : ACTIVITÉ DES NOTIFICATIONS (réelle).
 *
 * L'onglet « Notifications » ne montrait que les RÈGLES. Ce panneau montre ce
 * qui s'est passé : envois de cloche, push acceptées/refusées (avec le motif
 * exact renvoyé par Expo/FCM), appareils enregistrés et file de rattrapage.
 *
 * Rien n'est simulé : tout vient de `public.notifications`, `push_tokens` et
 * `notification_outbox` via `/api/admin/notifications/activity`.
 */

import { useCallback, useEffect, useState } from "react";

import { deliveryApiFetch } from "../../lib/delivery/clientApi";

function formatDate(value) {
  if (!value) return "—";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "—";
  return date.toLocaleString("fr-FR", {
    day: "2-digit",
    month: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function statusStyle(status) {
  if (status === "sent") return "bg-green-100 text-green-700";
  if (status === "failed") return "bg-red-100 text-red-700";
  return "bg-amber-100 text-amber-700";
}

function Chip({ label, value }) {
  return (
    <div className="rounded-xl border border-gray-100 bg-white px-3 py-2">
      <p className="text-[11px] text-gray-500">{label}</p>
      <p className="text-lg font-extrabold text-gray-900">{value}</p>
    </div>
  );
}

export default function AdminNotificationActivityPanel() {
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    const result = await deliveryApiFetch("/api/admin/notifications/activity?limit=40");
    setLoading(false);

    if (!result.ok) {
      setError(result.error ?? "Activité indisponible.");
      return;
    }
    setError("");
    setData(result.data);
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const summary = data?.summary ?? null;
  const recent = data?.recent ?? [];
  const outbox = data?.outbox ?? [];

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-lg font-semibold text-gray-900">Activité des envois</h2>
          <p className="text-xs text-gray-500">
            Dernières 24 heures · cloche, push et accusés de remise.
          </p>
        </div>
        <button
          type="button"
          onClick={() => void load()}
          className="rounded-lg border border-gray-200 px-3 py-1.5 text-xs font-semibold text-gray-700 hover:bg-gray-50"
        >
          Actualiser
        </button>
      </div>

      {error && (
        <p className="rounded-xl bg-red-50 px-3 py-2 text-xs text-red-700" role="alert">
          {error}
        </p>
      )}
      {data?.available === false && (
        <p className="rounded-xl bg-amber-50 px-3 py-2 text-xs text-amber-700">{data.message}</p>
      )}

      {summary && (
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-6">
          <Chip label="Push 24 h" value={summary.push24h} />
          <Chip label="Push acceptées" value={summary.pushSent24h} />
          <Chip label="Push en échec" value={summary.pushFailed24h} />
          <Chip label="Cloche 24 h" value={summary.inApp24h} />
          <Chip label="Appareils Android" value={summary.androidTokens} />
          <Chip label="Appareils iOS" value={summary.iosTokens} />
        </div>
      )}

      {loading && <p className="text-sm text-gray-500">Chargement de l&apos;activité…</p>}

      {!loading && recent.length === 0 && (
        <p className="text-sm text-gray-500">Aucun envoi enregistré pour le moment.</p>
      )}

      {recent.length > 0 && (
        <div className="overflow-x-auto rounded-2xl border border-gray-100 bg-white">
          <table className="w-full min-w-[760px]">
            <thead>
              <tr className="text-left text-xs font-semibold text-gray-500 border-b border-gray-100">
                <th className="px-3 py-2">Date</th>
                <th className="px-3 py-2">Destinataire</th>
                <th className="px-3 py-2">Événement</th>
                <th className="px-3 py-2">Canal</th>
                <th className="px-3 py-2">Statut</th>
                <th className="px-3 py-2">Motif</th>
              </tr>
            </thead>
            <tbody>
              {recent.map((row) => (
                <tr key={row.id} className="border-b border-gray-50 last:border-0">
                  <td className="px-3 py-2 text-xs text-gray-500">{formatDate(row.createdAt)}</td>
                  <td className="px-3 py-2 text-xs font-semibold text-gray-800">
                    {row.userName}
                    {row.celebrate && <span className="ml-1">🎉</span>}
                  </td>
                  <td className="px-3 py-2 font-mono text-[11px] text-gray-700">{row.eventKey}</td>
                  <td className="px-3 py-2 text-xs text-gray-600">{row.channel}</td>
                  <td className="px-3 py-2">
                    <span
                      className={`rounded px-1.5 py-0.5 text-[10px] font-semibold ${statusStyle(row.status)}`}
                    >
                      {row.status}
                    </span>
                  </td>
                  <td className="px-3 py-2 text-[11px] text-red-600">
                    {row.failureReason ?? "—"}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {outbox.length > 0 && (
        <div className="rounded-2xl border border-gray-100 bg-white p-4">
          <h3 className="text-sm font-semibold text-gray-900 mb-2">
            File de rattrapage ({outbox.length})
          </h3>
          <ul className="space-y-1">
            {outbox.map((row) => (
              <li key={row.id} className="text-xs text-gray-600">
                <span className="font-mono">{String(row.id).slice(0, 8)}</span> · {row.status} ·
                tentatives {row.attempts} · {row.last_error ?? "en attente"}
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
