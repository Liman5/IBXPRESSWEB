"use client";

/**
 * IBXpress – Régie publicitaire : « Mes campagnes ».
 *
 * Chaque campagne affiche son ÉTAT RÉEL, sa place dans la file d'attente et ses
 * statistiques (impressions, clics, taux de clic) lues à la demande — jamais des
 * chiffres inventés pour remplir l'écran. Le vendeur peut régler une campagne en
 * attente de paiement, la mettre en pause, la reprendre ou l'annuler.
 */

import { useCallback, useState } from "react";

import { getAccessToken } from "../../lib/delivery/clientApi";
import {
  BANNER_CTA_LABELS,
  BANNER_STATUS_LABELS,
  BANNER_STATUS_STYLES,
} from "../../lib/banners/constants";

function money(value) {
  return `${(Number(value) || 0).toLocaleString("fr-FR", { maximumFractionDigits: 0 })} FCFA`;
}

function shortDate(value) {
  if (!value) return "—";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "—";
  return date.toLocaleDateString("fr-FR", {
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  });
}

/** Actions possibles selon l'état — le serveur revalide de toute façon. */
function actionsFor(status) {
  if (status === "pending_payment") return ["pay", "cancel"];
  if (status === "active") return ["pause", "end"];
  if (status === "scheduled") return ["pause", "end"];
  if (status === "paused") return ["resume", "end"];
  return [];
}

const ACTION_LABELS = {
  pay: "Régler maintenant",
  cancel: "Annuler",
  pause: "Mettre en pause",
  resume: "Reprendre",
  end: "Terminer",
};

export default function CampaignBoard({ campaigns, onRefresh }) {
  const [busyId, setBusyId] = useState(null);
  const [openStats, setOpenStats] = useState(null);
  const [stats, setStats] = useState({});
  const [message, setMessage] = useState(null);

  const act = useCallback(
    async (campaignId, action) => {
      setBusyId(campaignId);
      setMessage(null);
      try {
        const token = await getAccessToken();
        const response = await fetch(`/api/banners/campaigns/${campaignId}`, {
          method: "POST",
          headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
          body: JSON.stringify({ action }),
        });
        const payload = await response.json().catch(() => null);
        if (!response.ok || !payload?.ok) {
          setMessage({ type: "error", text: payload?.error || "Action impossible." });
          return;
        }
        setMessage({ type: "success", text: payload.data?.message || "Campagne mise à jour." });
        await onRefresh?.();
      } catch {
        setMessage({ type: "error", text: "Serveur injoignable." });
      } finally {
        setBusyId(null);
      }
    },
    [onRefresh],
  );

  const loadStats = useCallback(
    async (campaignId) => {
      if (openStats === campaignId) {
        setOpenStats(null);
        return;
      }
      setOpenStats(campaignId);
      if (stats[campaignId]) return;

      try {
        const token = await getAccessToken();
        const response = await fetch(`/api/banners/campaigns/${campaignId}`, {
          headers: { Authorization: `Bearer ${token}` },
          cache: "no-store",
        });
        const payload = await response.json().catch(() => null);
        if (payload?.data?.stats) {
          setStats((prev) => ({ ...prev, [campaignId]: payload.data.stats }));
        }
      } catch {
        // Statistiques indisponibles : on n'invente rien, on n'affiche rien.
      }
    },
    [openStats, stats],
  );

  if (!campaigns || campaigns.length === 0) {
    return (
      <div className="rounded-3xl border border-gray-100 bg-white p-10 text-center">
        <span className="material-icons text-4xl text-gray-300" aria-hidden="true">campaign</span>
        <p className="font-bold text-gray-800 mt-2">Aucune campagne pour l&apos;instant</p>
        <p className="text-sm text-gray-500">
          Créez votre première campagne : choisissez un produit, un emplacement et une durée.
        </p>
      </div>
    );
  }

  return (
    <div className="grid grid-cols-1 gap-3">
      {message && (
        <div
          className={`rounded-2xl border p-3 text-sm ${
            message.type === "error"
              ? "bg-red-50 border-red-200 text-red-700"
              : "bg-green-50 border-green-200 text-green-700"
          }`}
        >
          {message.text}
        </div>
      )}

      {campaigns.map((campaign) => {
        const actions = actionsFor(campaign.status);
        const ctr = campaign.impressions > 0 ? (campaign.clicks / campaign.impressions) * 100 : 0;

        return (
          <div key={campaign.id} className="rounded-2xl border border-gray-100 bg-white p-4">
            <div className="flex flex-wrap items-start gap-4">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={campaign.imageUrl}
                alt={campaign.title}
                className="w-28 h-16 object-cover rounded-xl border border-gray-100 shrink-0"
              />

              <div className="flex-1 min-w-[200px]">
                <div className="flex flex-wrap items-center gap-2">
                  <p className="font-bold text-gray-900">{campaign.title}</p>
                  <span
                    className={`text-[11px] font-bold px-2 py-0.5 rounded-full ${
                      BANNER_STATUS_STYLES[campaign.status] ?? "bg-gray-100 text-gray-600"
                    }`}
                  >
                    {BANNER_STATUS_LABELS[campaign.status] ?? campaign.status}
                  </span>
                  {campaign.isSandbox && (
                    <span className="text-[11px] font-bold px-2 py-0.5 rounded-full bg-purple-50 text-purple-700">
                      Simulation
                    </span>
                  )}
                  {campaign.status === "scheduled" && campaign.queuePosition > 1 && (
                    <span className="text-[11px] font-bold px-2 py-0.5 rounded-full bg-indigo-50 text-indigo-700">
                      File d&apos;attente : #{campaign.queuePosition}
                    </span>
                  )}
                </div>

                <p className="text-xs text-gray-500 mt-1">
                  {campaign.placementLabel || campaign.placementCode} · {campaign.days} jour(s) ·{" "}
                  {BANNER_CTA_LABELS[campaign.ctaType] || campaign.ctaType}
                </p>
                <p className="text-xs text-gray-500">
                  {shortDate(campaign.startsAt)} → {shortDate(campaign.endsAt)} · {money(campaign.price)}
                </p>

                {campaign.adminNote && (
                  <p className="text-xs text-amber-700 mt-1">Note IBXpress : {campaign.adminNote}</p>
                )}

                <div className="flex flex-wrap items-center gap-3 mt-2 text-[11px] text-gray-600">
                  <span className="font-bold">{campaign.impressions.toLocaleString("fr-FR")}</span> impressions
                  <span className="font-bold">{campaign.clicks.toLocaleString("fr-FR")}</span> clics
                  <span className="font-bold">{ctr.toFixed(2)} %</span> de clic
                  <button
                    type="button"
                    onClick={() => void loadStats(campaign.id)}
                    className="font-semibold text-orange-600 hover:underline"
                  >
                    {openStats === campaign.id ? "Masquer le détail" : "Voir le détail"}
                  </button>
                </div>
              </div>

              <div className="flex flex-wrap gap-2">
                {actions.map((action) => (
                  <button
                    key={action}
                    type="button"
                    disabled={busyId === campaign.id}
                    onClick={() => void act(campaign.id, action)}
                    className={`text-xs font-bold px-3 py-1.5 rounded-lg transition-colors ${
                      action === "pay"
                        ? "bg-orange-500 text-white hover:bg-orange-600"
                        : action === "cancel" || action === "end"
                        ? "bg-red-50 text-red-700 hover:bg-red-100"
                        : "bg-gray-100 text-gray-700 hover:bg-gray-200"
                    } ${busyId === campaign.id ? "opacity-50 cursor-not-allowed" : ""}`}
                  >
                    {ACTION_LABELS[action] ?? action}
                  </button>
                ))}
              </div>
            </div>

            {openStats === campaign.id && (
              <div className="mt-3 pt-3 border-t border-gray-100">
                {stats[campaign.id] ? (
                  <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
                    <Stat label="Impressions" value={stats[campaign.id].impressions} />
                    <Stat label="Clics" value={stats[campaign.id].clicks} />
                    <Stat label="Taux de clic" value={`${stats[campaign.id].ctr.toFixed(2)} %`} />
                    <Stat label="Vues produit" value={stats[campaign.id].productViews} />
                  </div>
                ) : (
                  <p className="text-xs text-gray-400">Chargement des statistiques…</p>
                )}
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}

function Stat({ label, value }) {
  return (
    <div className="rounded-xl bg-gray-50 p-3">
      <p className="text-[11px] font-bold text-gray-400 uppercase tracking-wide">{label}</p>
      <p className="text-lg font-extrabold text-gray-900">
        {typeof value === "number" ? value.toLocaleString("fr-FR") : value}
      </p>
    </div>
  );
}
