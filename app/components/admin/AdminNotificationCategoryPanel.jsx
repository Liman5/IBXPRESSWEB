"use client";

import {notifyAdminResult} from "./AdminSaveFeedback";
/**
 * IBXpress – Administration : notifications PAR CATÉGORIE × CANAL (E11).
 *
 * Les préférences PERSONNELLES existaient déjà ; l'administration n'avait aucun
 * contrôle global. Ce panneau permet de décider, pour TOUT LE MONDE, qu'une
 * catégorie envoie ou non : cloche, push, e-mail.
 *
 * GARDE-FOUS (appliqués côté serveur, pas seulement ici) :
 *   * `Paiements` et `Sécurité` : cloche + push **toujours** actives ;
 *   * une catégorie non marketing doit garder au moins un canal ;
 *   * l'administration ne peut que RESTREINDRE : elle ne réactive jamais un canal
 *     qu'un utilisateur a coupé.
 */

import { useCallback, useEffect, useState } from "react";

import { deliveryApiFetch, formatApiDetails } from "../../lib/delivery/clientApi";

const CHANNELS = [
  { key: "in_app", label: "Cloche" },
  { key: "push", label: "Push" },
  { key: "email", label: "E-mail" },
];

export default function AdminNotificationCategoryPanel() {
  const [rows, setRows] = useState([]);
  const [available, setAvailable] = useState(true);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busyKey, setBusyKey] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    const result = await deliveryApiFetch("/api/admin/notifications/categories");
    setLoading(false);

    if (!result.ok) {
      setError(`${result.error} ${formatApiDetails(result.details)}`.trim());
      setRows([]);
      return;
    }

    setError("");
    setAvailable(result.data?.available !== false);
    setRows(result.data?.categories || []);
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  async function toggle(row, channel) {
    const key = `${row.category}:${channel}`;
    setBusyKey(key);
    setError("");
    setNotice("");

    const next = !row.setting[channel];
    const result = await deliveryApiFetch("/api/admin/notifications/categories", {
      method: "PATCH",
      body: JSON.stringify({ category: row.category, [channel]: next }),
    });
    setBusyKey("");

    if (!result.ok) {
      setError(`${result.error} ${formatApiDetails(result.details)}`.trim());
      return;
    }

    setNotice(`« ${row.label} » : ${channel} ${next ? "activé" : "coupé"}.`);notifyAdminResult("Paramètre de notification enregistré.");
    await load();
  }

  return (
    <div className="bg-white rounded-2xl border border-gray-100 p-6">
      <div className="flex items-start justify-between gap-3 flex-wrap mb-4">
        <div>
          <h2 className="font-bold text-gray-900 flex items-center gap-2">
            <span className="material-icons text-orange-500" aria-hidden="true">tune</span>
            Notifications par catégorie
          </h2>
          <p className="text-xs text-gray-500 mt-1">
            Réglage GLOBAL, distinct des préférences personnelles. L&apos;administration ne peut que
            restreindre : elle ne réactive jamais un canal coupé par un utilisateur.
          </p>
        </div>
        <button
          type="button"
          onClick={() => void load()}
          className="flex items-center gap-1.5 px-3 py-2 rounded-xl bg-gray-100 text-gray-700 text-xs font-bold hover:bg-gray-200"
        >
          <span className="material-icons text-base" aria-hidden="true">refresh</span>
          Actualiser
        </button>
      </div>

      {!available && (
        <p className="mb-3 text-xs font-semibold text-amber-800 bg-amber-50 border border-amber-200 rounded-xl p-2">
          Table des réglages absente : exécutez
          <code className="mx-1 px-1 bg-white rounded">
            prisma/sql/106_notification_category_settings.sql
          </code>
          — les valeurs par défaut du code s&apos;appliquent en attendant.
        </p>
      )}
      {error.length > 0 && (
        <p className="mb-3 text-xs font-semibold text-red-700 bg-red-50 border border-red-200 rounded-xl p-2 whitespace-pre-line">
          {error}
        </p>
      )}
      {notice.length > 0 && (
        <p className="mb-3 text-xs font-semibold text-emerald-700 bg-emerald-50 border border-emerald-200 rounded-xl p-2">
          {notice}
        </p>
      )}

      {loading ? (
        <p className="text-sm text-gray-500">Chargement des réglages…</p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[620px]">
            <thead>
              <tr className="text-left text-[11px] uppercase tracking-wide text-gray-400 border-b border-gray-100">
                <th className="pb-2 pr-3">Catégorie</th>
                {CHANNELS.map((channel) => (
                  <th key={channel.key} className="pb-2 pr-3 text-center">
                    {channel.label}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>

              {rows.map((row) => (
                <tr key={row.category} className="border-b border-gray-50 last:border-0">
                  <td className="py-2.5 pr-3">
                    <p className="text-sm font-semibold text-gray-800">{row.label}</p>
                    <p className="text-[11px] text-gray-400 font-mono">{row.category}</p>
                  </td>
                  {CHANNELS.map((channel) => {
                    const forced = row.protected && channel.key !== "email";
                    const active = Boolean(row.setting[channel.key]);
                    const busy = busyKey === `${row.category}:${channel.key}`;

                    return (
                      <td key={channel.key} className="py-2.5 pr-3 text-center">
                        <button
                          type="button"
                          onClick={() => void toggle(row, channel.key)}
                          disabled={forced || busy}
                          aria-label={`${row.label} — ${channel.label}`}
                          title={
                            forced
                              ? "Obligatoire : un paiement ou une alerte de sécurité ne peut pas être masqué"
                              : active
                                ? "Couper ce canal pour tout le monde"
                                : "Activer ce canal pour tout le monde"
                          }
                          className={`w-11 h-6 rounded-full transition-colors relative ${
                            active ? "bg-emerald-500" : "bg-gray-300"
                          } ${forced ? "opacity-50 cursor-not-allowed" : ""}`}
                        >
                          <span
                            className={`absolute top-0.5 w-5 h-5 rounded-full bg-white shadow transition-all ${
                              active ? "left-[22px]" : "left-0.5"
                            }`}
                          />
                        </button>
                        {forced && <p className="text-[9px] text-gray-400 mt-1">obligatoire</p>}
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <p className="text-[11px] text-gray-400 mt-4">
        Les règles par ÉVÉNEMENT (panneau ci-dessous) restent disponibles pour un réglage plus fin.
        Une catégorie coupée ici n&apos;est plus envoyée, quel que soit le réglage de l&apos;événement.
      </p>
    </div>
  );
}

