"use client";

/**
 * IBXpress – Notifications (§35, §34).
 *
 * Affiche les notifications du compte connecté (alimentées par le journal
 * immuable des livraisons) et permet de gérer le consentement par canal.
 * Les canaux non configurés côté serveur sont annoncés comme tels : aucune
 * promesse d'envoi qui ne pourrait pas être tenue.
 */

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";

import MainLayout from "../components/layout/MainLayout";
import { deliveryApiFetch, formatApiDetails } from "../lib/delivery/clientApi";
import type { ChannelPreferencePayload, NotificationsResponse } from "../lib/delivery/apiTypes";

const STATUS_STYLES: Record<string, string> = {
  sent: "bg-green-100 text-green-700",
  pending: "bg-amber-100 text-amber-800",
  skipped: "bg-gray-200 text-gray-700",
  failed: "bg-red-100 text-red-700",
};

const CHANNEL_LABELS: Record<string, string> = {
  in_app: "Application (cloche)",
  email: "E-mail",
  sms: "SMS",
  push: "Notification push",
};

export default function NotificationsPage() {
  const [data, setData] = useState<NotificationsResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [unauthorized, setUnauthorized] = useState(false);

  const load = useCallback(async () => {
    setError("");
    const result = await deliveryApiFetch<NotificationsResponse>("/api/notifications");

    if (result.ok) {
      setData(result.data);
      setUnauthorized(false);
    } else if (result.status === 401) {
      setUnauthorized(true);
      setData(null);
    } else {
      setError(`${result.error} ${formatApiDetails(result.details)}`.trim());
    }

    setLoading(false);
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  async function markAllRead() {
    setBusy("read");
    try {
      await deliveryApiFetch("/api/notifications", {
        method: "POST",
        body: JSON.stringify({ action: "mark_read" }),
      });
      await load();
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
        setError(`${result.error} ${formatApiDetails(result.details)}`.trim());
        return;
      }
      await load();
    } finally {
      setBusy("");
    }
  }

  if (unauthorized) {
    return (
      <MainLayout>
        <div className="max-w-xl mx-auto px-4 py-16 text-center">
          <h1 className="text-2xl font-extrabold text-gray-900 mb-3">Connexion requise</h1>
          <p className="text-gray-500 mb-6">
            Connectez-vous pour consulter vos notifications de livraison.
          </p>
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

  return (
    <MainLayout>
      <div className="max-w-3xl mx-auto px-4 py-10">
        <div className="flex items-center justify-between gap-3 mb-6">
          <div>
            <h1 className="text-2xl font-extrabold text-gray-900">Notifications</h1>
            <p className="text-gray-500 text-sm">
              {data ? `${data.unread} non lue(s) sur ${data.notifications.length}` : "Chargement…"}
            </p>
          </div>
          <button
            type="button"
            onClick={markAllRead}
            disabled={busy === "read" || (data?.unread ?? 0) === 0}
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

        {!loading && data && data.notifications.length === 0 && (
          <div className="bg-white rounded-2xl border border-gray-100 p-6 text-sm text-gray-500">
            Aucune notification pour le moment. Elles apparaîtront ici dès qu&apos;une commande
            évoluera (confirmation, livreur assigné, colis récupéré, livraison, incident, retour).
          </div>
        )}

        <div className="flex flex-col gap-2 mb-8">
          {data?.notifications.map((notification) => (
            <div
              key={notification.id}
              className={`bg-white rounded-2xl border p-4 ${
                notification.readAt ? "border-gray-100" : "border-orange-200"
              }`}
            >
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="text-sm font-bold text-gray-900">{notification.title}</p>
                  <p className="text-xs text-gray-600 mt-1">{notification.body}</p>
                  <p className="text-[11px] text-gray-400 mt-1">
                    {new Date(notification.createdAt).toLocaleString("fr-FR")}
                    {" · "}
                    {CHANNEL_LABELS[notification.channel] ?? notification.channel}
                    {" · "}
                    <span
                      className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${
                        STATUS_STYLES[notification.status] ?? "bg-gray-100 text-gray-700"
                      }`}
                    >
                      {notification.status}
                    </span>
                    {notification.failureReason ? ` · ${notification.failureReason}` : ""}
                  </p>
                </div>
                {!notification.readAt && (
                  <span className="shrink-0 text-[10px] font-bold text-orange-600">Nouveau</span>
                )}
              </div>
            </div>
          ))}
        </div>

        {data && (
          <div className="bg-white rounded-2xl border border-gray-100 p-5">
            <h2 className="text-sm font-bold text-gray-900 mb-1">Canaux de notification</h2>
            <p className="text-xs text-gray-500 mb-4">
              Vous choisissez les canaux autorisés. Un canal non configuré côté serveur reste
              inactif : IBXpress ne prétend jamais envoyer ce qu&apos;il ne peut pas envoyer.
            </p>

            <div className="flex flex-col gap-2">
              {data.channels.map((channel) => (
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
                    onClick={() => toggleChannel(channel.channel, !channel.enabled)}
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
