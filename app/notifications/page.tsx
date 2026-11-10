"use client";

/**
 * IBXpress – Cloche de notifications (web).
 *
 * PERFORMANCE (Phase 4) — ce qui a changé et pourquoi :
 *   - l'ouverture ne déclenche plus `materializeForUser` (scan des commandes de
 *     livraison) : la liste vient de `GET /api/notifications/cloche`, paginée par
 *     curseur (20 par défaut), servie par l'index `(user_id, created_at)` ;
 *   - l'affichage est IMMÉDIAT si un cache local récent existe (60 s) ;
 *   - la page suivante n'est demandée que sur action explicite ;
 *   - aucune requête supplémentaire si la liste n'a pas changé.
 *
 * Supabase reste la source de vérité : le cache n'est qu'un affichage provisoire,
 * lié au compte connecté, et il expire.
 */

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";

import MainLayout from "../components/layout/MainLayout";
import ConfettiBurst from "../components/notifications/ConfettiBurst";
import { deliveryApiFetch, formatApiDetails } from "../lib/delivery/clientApi";
import type { ChannelPreferencePayload } from "../lib/delivery/apiTypes";
import { supabase } from "../lib/supabaseClient";
import { notifyBellChanged } from "../lib/notifications/bellBus";
import {
  clocheChanged,
  describeClocheCacheAge,
  mergeClocheItems,
  readClocheCache,
  writeClocheCache,
  type ClochePageView,
} from "../lib/notifications/clocheClient";

const CHANNEL_LABELS: Record<string, string> = {
  in_app: "Application (cloche)",
  email: "E-mail",
  sms: "SMS",
  push: "Notification push",
};

const CATEGORY_LABELS: Record<string, string> = {
  commerce: "Commande",
  delivery: "Livraison",
  payment: "Paiement",
  security: "Sécurité",
  communication: "Message",
  support: "Support",
  promotions: "Promotion",
  recommendations: "Suggestion",
  product_alerts: "Alerte produit",
  followed_sellers: "Vendeur suivi",
  account_kyc: "Vérification",
  system: "Système",
};

/** Une page de la cloche (limite bornée côté serveur : 20 par défaut, 50 max). */
async function fetchClochePage(cursor: string | null) {
  const query = cursor ? `?cursor=${encodeURIComponent(cursor)}` : "";
  return deliveryApiFetch<ClochePageView>(`/api/notifications/cloche${query}`);
}


export default function NotificationsPage() {
  const [page, setPage] = useState<ClochePageView | null>(null);
  const [channels, setChannels] = useState<ChannelPreferencePayload[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [unauthorized, setUnauthorized] = useState(false);
  const [cacheAge, setCacheAge] = useState("");
  const [userId, setUserId] = useState<string | null>(null);

  /** Applique une page fraîche : rendu uniquement si quelque chose a changé. */
  const applyPage = useCallback((next: ClochePageView, owner: string | null) => {
    setPage((current) => (clocheChanged(current, next) ? next : current));
    writeClocheCache(owner, next);
    setCacheAge(describeClocheCacheAge(Date.now()));
    /* La pastille de l'en-tête se met à jour TOUT DE SUITE (sans attendre 30 s). */
    notifyBellChanged();
  }, []);

  /** Premier écran : cache immédiat, puis vérification silencieuse. */
  useEffect(() => {
    let cancelled = false;

    void (async () => {
      /* L'identité vient de la session locale (aucun appel réseau). */
      let owner: string | null = null;
      try {
        const session = await supabase?.auth.getSession();
        owner = session?.data.session?.user?.id ?? null;
      } catch {
        owner = null;
      }
      if (cancelled) return;
      setUserId(owner);

      const cached = readClocheCache(owner);
      if (cached) {
        setPage(cached.page);
        setCacheAge(describeClocheCacheAge(cached.savedAt));
        setLoading(false);
      }

      const fresh = await fetchClochePage(null);
      if (cancelled) return;

      if (fresh.ok) {
        if (fresh.data) applyPage(fresh.data, owner);
        setUnauthorized(false);
        setError("");
      } else if (fresh.status === 401) {
        setUnauthorized(true);
        setPage(null);
      } else if (!cached) {
        setError(`${fresh.error} ${formatApiDetails(fresh.details)}`.trim());
      }

      setLoading(false);
    })();

    return () => {
      cancelled = true;
    };
  }, [applyPage]);

  /**
   * Canaux (consentement §34) : chargés APRÈS le premier affichage, uniquement
   * pour l'écran de réglages. Ils n'entrent pas dans le chemin critique.
   */
  useEffect(() => {
    if (unauthorized) return;
    let cancelled = false;

    void (async () => {
      const result = await deliveryApiFetch<{ channels: ChannelPreferencePayload[] }>(
        "/api/notifications",
      );
      if (cancelled) return;
      if (result.ok && result.data) setChannels(result.data.channels ?? []);
    })();

    return () => {
      cancelled = true;
    };
  }, [unauthorized]);

  const refreshFirstPage = useCallback(async () => {
    const fresh = await fetchClochePage(null);
    if (fresh.ok && fresh.data) applyPage(fresh.data, userId);
    return fresh;
  }, [applyPage, userId]);

  async function loadMore() {
    if (!page?.nextCursor) return;
    setLoadingMore(true);
    setError("");

    const result = await fetchClochePage(page.nextCursor);
    setLoadingMore(false);

    if (!result.ok) {
      setError(`${result.error} ${formatApiDetails(result.details)}`.trim());
      return;
    }
    if (!result.data) return;

    const merged: ClochePageView = {
      items: mergeClocheItems(page.items, result.data.items),
      nextCursor: result.data.nextCursor,
      unread: result.data.unread,
    };
    setPage(merged);
    writeClocheCache(userId, merged);
  }

  async function markAllRead() {
    setBusy("read");
    try {
      await deliveryApiFetch("/api/notifications/cloche", {
        method: "POST",
        body: JSON.stringify({ action: "mark_all_read" }),
      });
      await refreshFirstPage();
    } finally {
      setBusy("");
    }
  }

  async function removeOne(id: string) {
    setBusy(id);
    try {
      const result = await deliveryApiFetch<{ deleted: number; locked: number; message?: string }>(
        "/api/notifications/cloche",
        { method: "POST", body: JSON.stringify({ action: "delete", ids: [id] }) },
      );
      if (!result.ok) {
        setError(
          `${result.error ?? "Suppression impossible."} ${formatApiDetails(result.details)}`.trim(),
        );
        return;
      }
      if (result.data?.message) setError(result.data.message);
      await refreshFirstPage();
    } finally {
      setBusy("");
    }
  }

  async function toggleChannel(channel: string, enabled: boolean) {
    setBusy(channel);
    try {
      const result = await deliveryApiFetch<{ channels: ChannelPreferencePayload[] }>(
        "/api/notifications",
        { method: "POST", body: JSON.stringify({ action: "preference", channel, enabled }) },
      );
      if (!result.ok) {
        setError(`${result.error ?? "Réglage refusé."} ${formatApiDetails(result.details)}`.trim());
        return;
      }
      setChannels(result.data?.channels ?? channels);
    } finally {
      setBusy("");
    }
  }

  if (unauthorized) {
    return (
      <MainLayout>
        <div className="max-w-xl mx-auto px-4 py-16 text-center">
          <h1 className="text-2xl font-extrabold text-gray-900 mb-3">Connexion requise</h1>
          <p className="text-gray-500 mb-6">Connectez-vous pour consulter vos notifications.</p>
          <Link
            href="/login"
            className="inline-block px-6 py-3 bg-orange-500 text-white font-bold rounded-xl hover:bg-orange-600"
          >
            Se connecter
          </Link>
        </div>
      </MainLayout>
    );
  }

  const items = page?.items ?? [];

  return (
    <MainLayout>
      <div className="max-w-3xl mx-auto px-4 py-10">
        <div className="flex items-center justify-between gap-3 mb-6">
          <div>
            <h1 className="text-2xl font-extrabold text-gray-900">Notifications</h1>
            <p className="text-gray-500 text-sm">
              {page ? `${page.unread} non lue(s) · ${items.length} affichée(s)` : "Chargement…"}
              {cacheAge ? <span className="text-gray-400"> · {cacheAge}</span> : null}
            </p>
          </div>
          <button
            type="button"
            onClick={markAllRead}
            disabled={busy === "read" || (page?.unread ?? 0) === 0}
            className="text-xs font-bold px-3 py-2 rounded-lg bg-gray-100 text-gray-700 hover:bg-gray-200 disabled:opacity-50"
          >
            Tout marquer comme lu
          </button>
        </div>

        {error && (
          <p className="mb-4 text-xs text-red-600 bg-red-50 border border-red-100 rounded-xl px-3 py-2">
            {error}
          </p>
        )}

        {loading && (
          <div className="bg-white rounded-2xl border border-gray-100 p-6 text-sm text-gray-500">
            Chargement de vos notifications…
          </div>
        )}

        {!loading && items.length === 0 && (
          <div className="bg-white rounded-2xl border border-gray-100 p-6 text-sm text-gray-500">
            Aucune notification pour le moment. Elles apparaîtront ici dès qu&apos;une commande
            évoluera (confirmation, livreur assigné, colis récupéré, livraison, incident, retour).
          </div>
        )}

        <div className="flex flex-col gap-2 mb-6">
          {items.map((item) => (
            <div
              key={item.id}
              className={`relative overflow-hidden bg-white rounded-2xl border p-4 ${item.isRead ? "border-gray-100" : "border-orange-200"}`}
            >
              {item.celebrate ? <ConfettiBurst /> : null}
              <div className="flex items-start gap-3">
                {item.imageUrl ? (
                  /* Miniature déjà optimisée par le serveur (jamais l'original). */
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={item.imageUrl}
                    alt=""
                    loading="lazy"
                    className="w-14 h-14 rounded-xl object-cover bg-gray-100 shrink-0"
                  />
                ) : null}

                <div className="min-w-0 flex-1">
                  <div className="flex items-start justify-between gap-2">
                    <p className="text-sm font-bold text-gray-900">{item.title}</p>
                    {!item.isRead && (
                      <span className="shrink-0 text-[10px] font-bold text-orange-600">Nouveau</span>
                    )}
                  </div>
                  <p className="text-xs text-gray-600 mt-1">{item.body}</p>
                  <p className="text-[11px] text-gray-400 mt-1">
                    {new Date(item.createdAt).toLocaleString("fr-FR")}
                    {item.category
                      ? ` · ${CATEGORY_LABELS[item.category] ?? item.category}`
                      : ""}
                  </p>

                  <div className="flex items-center gap-3 mt-2">
                    {item.deepLink ? (
                      <Link
                        href={item.deepLink}
                        className="text-[11px] font-bold text-orange-600 hover:underline"
                      >
                        Ouvrir
                      </Link>
                    ) : null}
                    <button
                      type="button"
                      onClick={() => void removeOne(item.id)}
                      disabled={busy === item.id}
                      className="text-[11px] font-bold text-gray-400 hover:text-red-600 disabled:opacity-50"
                    >
                      Masquer
                    </button>
                  </div>
                </div>
              </div>
            </div>
          ))}
        </div>

        {page?.nextCursor ? (
          <div className="flex justify-center mb-8">
            <button
              type="button"
              onClick={() => void loadMore()}
              disabled={loadingMore}
              className="text-xs font-bold px-4 py-2 rounded-lg border border-gray-200 text-gray-700 hover:bg-gray-50 disabled:opacity-50"
            >
              {loadingMore ? "Chargement…" : "Charger plus anciennes"}
            </button>
          </div>
        ) : null}

        {channels.length > 0 && (
          <div className="bg-white rounded-2xl border border-gray-100 p-5">
            <h2 className="text-sm font-bold text-gray-900 mb-1">Canaux de notification</h2>
            <p className="text-xs text-gray-500 mb-4">
              Vous choisissez les canaux autorisés. Un canal non configuré côté serveur reste
              inactif : IBXpress ne prétend jamais envoyer ce qu&apos;il ne peut pas envoyer.
            </p>

            <div className="flex flex-col gap-2">
              {channels.map((channel) => (
                <div
                  key={channel.channel}
                  className="border border-gray-100 rounded-xl px-3 py-2 flex items-start justify-between gap-3"
                >
                  <div className="min-w-0">
                    <p className="text-xs font-bold text-gray-900">
                      {CHANNEL_LABELS[channel.channel] ?? channel.channel}
                      <span
                        className={`ml-2 text-[10px] font-bold px-2 py-0.5 rounded-full ${
                          channel.configured
                            ? "bg-green-100 text-green-700"
                            : "bg-amber-100 text-amber-800"
                        }`}
                      >
                        {channel.configured ? "configuré" : "non configuré"}
                      </span>
                    </p>
                    <p className="text-[11px] text-gray-500 mt-1">{channel.note}</p>
                  </div>

                  <button
                    type="button"
                    disabled={busy === channel.channel || !channel.configured}
                    onClick={() => void toggleChannel(channel.channel, !channel.enabled)}
                    className={`shrink-0 text-[11px] font-bold px-3 py-1.5 rounded-lg border disabled:opacity-50 ${
                      channel.enabled
                        ? "bg-green-50 text-green-700 border-green-200"
                        : "bg-white text-gray-700 border-gray-200"
                    }`}
                  >
                    {channel.enabled ? "Autorisé" : "Refusé"}
                  </button>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    </MainLayout>
  );
}
