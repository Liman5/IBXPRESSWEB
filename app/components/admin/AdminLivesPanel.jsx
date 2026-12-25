"use client";

import {notifyAdminResult} from "./AdminSaveFeedback";
/**
 * IBXpress – Administration : panneau de gestion des lives.
 *
 * Réutilisé à DEUX endroits :
 *   - section « Lives en direct » de `/admin` ;
 *   - page dédiée `/admin/lives`.
 *
 * Il affiche les lives en cours, le nombre réel de spectateurs connectés et les
 * signalements. L'administrateur peut COUPER un live : la salle LiveKit est
 * fermée immédiatement et le vendeur ne peut pas relancer la même session.
 *
 * Si `LIVE_ENABLED` est faux, le panneau n'affiche rien (et la section est
 * retirée du menu admin).
 */

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";

import { startPolling } from "../../lib/client/polling";
import { adminStopLive, loadAdminLives } from "../../lib/live/client";
import { useLiveEnabled } from "../../lib/live/featureFlag";
import AdminLiveAudienceChart from "./AdminLiveAudienceChart";

function dateLabel(iso) {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "—";
  return date.toLocaleString("fr-FR", {
    day: "2-digit",
    month: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export default function AdminLivesPanel({ showDedicatedLink = true }) {
  const liveEnabled = useLiveEnabled();

  const [live, setLive] = useState([]);
  const [recent, setRecent] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [confirming, setConfirming] = useState("");
  const [busy, setBusy] = useState("");

  const refresh = useCallback(async () => {
    const result = await loadAdminLives();
    if (!result.ok) {
      setError(result.reason || "Impossible de charger les lives.");
      setLoading(false);
      return;
    }
    setLive(result.data?.live ?? []);
    setRecent(result.data?.recent ?? []);
    setError("");
    setLoading(false);
  }, []);

  useEffect(() => {
    if (!liveEnabled) return;
    void refresh();
    // 15 s : surveillance rapprochée sans marteler l'API. Le sondage s'arrête
    // quand l'onglet est masqué (voir lib/client/polling).
    const handle = startPolling(refresh, { intervalMs: 15_000 });
    return () => handle.stop();
  }, [liveEnabled, refresh]);

  const stopLive = async (liveId) => {
    setBusy(liveId);
    const result = await adminStopLive(liveId, "Coupure décidée par l'administration IBXpress.");
    setBusy("");
    setConfirming("");
    if (!result.ok) {
      setError(result.reason || "Coupure impossible.");
      return;
    }
    notifyAdminResult("Live arrêté.");
    await refresh();
  };

  if (!liveEnabled) {
    return (
      <div className="rounded-2xl border border-dashed border-zinc-300 bg-white px-4 py-8 text-center">
        <span className="material-icons text-4xl text-zinc-300">live_tv</span>
        <p className="mt-2 text-sm font-semibold text-zinc-600">
          Le live est désactivé sur cette installation.
        </p>
        <p className="text-xs text-zinc-400">
          Activez <code>LIVE_ENABLED=1</code> puis redéployez pour gérer les lives.
        </p>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-gray-100 bg-white p-6">
        <div>
          <h2 className="mb-1 flex items-center gap-2 font-bold text-gray-900">
            <span className="material-icons text-red-600">sensors</span>
            Lives en direct
          </h2>
          <p className="text-xs text-gray-400">
            Surveiller les spectateurs connectés et les signalements, ou couper un live
            immédiatement. Un live coupé passe en statut « bloqué ».
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={refresh}
            className="flex items-center gap-1.5 rounded-xl border border-zinc-200 px-3 py-2 text-xs font-semibold text-zinc-600 hover:bg-zinc-50"
          >
            <span className="material-icons text-base">refresh</span>
            Actualiser
          </button>
          {/* Accès direct à la gestion des infrastructures média. */}
          <Link
            href="/admin/live-clusters"
            className="flex items-center gap-1.5 rounded-xl border border-zinc-200 px-3 py-2 text-xs font-semibold text-zinc-600 hover:bg-zinc-50"
          >
            <span className="material-icons text-base">dns</span>
            Clusters média
          </Link>
          {showDedicatedLink && (
            <Link
              href="/admin/lives"
              className="rounded-xl bg-zinc-900 px-3 py-2 text-xs font-bold text-white hover:bg-zinc-800"
            >
              Page dédiée
            </Link>
          )}
        </div>
      </div>

      {error ? (
        <p className="rounded-xl bg-red-50 px-3 py-2 text-sm font-semibold text-red-600">
          {error}
        </p>
      ) : null}

      <section>
        <h3 className="mb-2 text-sm font-bold uppercase tracking-wide text-zinc-500">
          En direct ({live.length})
        </h3>

        {loading && live.length === 0 ? (
          <div className="h-24 animate-pulse rounded-2xl bg-zinc-100" />
        ) : live.length === 0 ? (
          <p className="rounded-2xl border border-dashed border-zinc-300 bg-white px-4 py-8 text-center text-sm text-zinc-500">
            Aucun live en cours.
          </p>
        ) : (
          <div className="space-y-2">
            {live.map((item) => (
              <LiveRow
                key={item.id}
                item={item}
                confirming={confirming === item.id}
                busy={busy === item.id}
                onAsk={() => setConfirming(item.id)}
                onCancel={() => setConfirming("")}
                onStop={() => stopLive(item.id)}
              />
            ))}
          </div>
        )}
      </section>

      <section>
        <h3 className="mb-2 text-sm font-bold uppercase tracking-wide text-zinc-500">
          Derniers lives terminés
        </h3>
        {/* Graphique d'audience (SVG pur, chiffres serveur). */}
        <div className="mb-3">
          <AdminLiveAudienceChart items={recent.length > 0 ? recent : live} />
        </div>
        {recent.length === 0 ? (
          <p className="rounded-2xl border border-dashed border-zinc-300 bg-white px-4 py-6 text-center text-sm text-zinc-500">
            Aucun historique.
          </p>
        ) : (
          <div className="space-y-2">
            {recent.map((item) => (
              <article
                key={item.id}
                className="flex flex-wrap items-center gap-2 rounded-xl border border-zinc-200 bg-white px-3 py-2"
              >
                <span
                  className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                    item.status === "blocked"
                      ? "bg-red-100 text-red-700"
                      : "bg-zinc-100 text-zinc-600"
                  }`}
                >
                  {item.status === "blocked" ? "COUPÉ" : "TERMINÉ"}
                </span>
                <p className="min-w-0 flex-1 truncate text-sm font-semibold text-zinc-800">
                  {item.title}
                </p>
                <p className="text-xs text-zinc-500">{item.seller.shopName}</p>
                <p className="text-xs text-zinc-400">{dateLabel(item.endedAt ?? item.startedAt)}</p>
              </article>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}

function LiveRow({ item, confirming, busy, onAsk, onCancel, onStop }) {
  return (
    <article className="flex flex-wrap items-center gap-3 rounded-2xl border border-zinc-200 bg-white p-3">
      <div className="min-w-0 flex-1">
        <p className="flex items-center gap-2 text-sm font-bold text-zinc-900">
          <span className="h-2 w-2 rounded-full bg-red-600" />
          <span className="truncate">{item.title}</span>
        </p>
        <p className="text-xs text-zinc-500">
          {item.seller.shopName} · démarré le {dateLabel(item.startedAt)}
        </p>
        <p className="mt-0.5 text-xs text-zinc-500">
          {item.viewerCount === null
            ? "Spectateurs indisponibles"
            : `${item.viewerCount} spectateur(s) connecté(s)`}
          {item.reportedCount > 0 ? ` · ${item.reportedCount} signalement(s)` : ""}
          {item.featured ? ` · produit : ${item.featured.name}` : ""}
        </p>
      </div>

      <div className="flex items-center gap-2">
        <Link
          href={`/live/${item.id}`}
          className="rounded-xl border border-zinc-200 px-3 py-1.5 text-xs font-semibold text-zinc-600 hover:bg-zinc-50"
        >
          Ouvrir
        </Link>

        {confirming ? (
          <>
            <button
              type="button"
              onClick={onStop}
              disabled={busy}
              className="rounded-xl bg-red-600 px-3 py-1.5 text-xs font-bold text-white disabled:bg-zinc-300"
            >
              {busy ? "Coupure…" : "Confirmer la coupure"}
            </button>
            <button
              type="button"
              onClick={onCancel}
              className="rounded-xl border border-zinc-200 px-3 py-1.5 text-xs font-semibold text-zinc-600"
            >
              Annuler
            </button>
          </>
        ) : (
          <button
            type="button"
            onClick={onAsk}
            className="rounded-xl bg-red-600 px-3 py-1.5 text-xs font-bold text-white hover:bg-red-700"
          >
            Couper le live
          </button>
        )}
      </div>
    </article>
  );
}

