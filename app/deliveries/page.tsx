"use client";

/**
 * IBXpress – Livraison : suivi des expéditions côté acheteur (§6, §9, §27).
 *
 * L'acheteur voit ses expéditions réelles et leur journal immuable, et peut
 * annuler tant que le livreur n'a pas été attribué (le serveur revérifie).
 *
 * Aucune donnée n'est simulée : tant qu'aucune commande réelle n'existe, la
 * liste est vide.
 */

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";

import MainLayout from "../components/layout/MainLayout";
import MissionTimeline from "../components/delivery/MissionTimeline";
import MissionTrackingIndicator from "../components/delivery/MissionTrackingIndicator";
import BuyerDeliveryCodePanel from "../components/delivery/BuyerDeliveryCodePanel";
import MissionIssuePanel from "../components/delivery/MissionIssuePanel";
import MissionMapPanel from "../components/delivery/MissionMapPanel";
import DriverRatingCard from "../components/delivery/DriverRatingCard";
import SellerRatingCard from "../components/delivery/SellerRatingCard";
import { deliveryApiFetch, formatApiDetails } from "../lib/delivery/clientApi";
import {
  DELIVERY_MODE_LABELS,
  DELIVERY_STATUS_LABELS,
  type DeliveryMode,
  type DeliveryStatus,
} from "../lib/delivery/constants";
import type { MissionActionResponse, MissionsListResponse } from "../lib/delivery/apiTypes";
import type { DeliveryOrder } from "../lib/delivery/types";

const STATUS_STYLES: Record<string, string> = {
  created: "bg-gray-100 text-gray-700",
  waiting_for_driver: "bg-orange-100 text-orange-700",
  driver_assigned: "bg-blue-100 text-blue-700",
  driver_accepted: "bg-blue-100 text-blue-700",
  in_transit: "bg-cyan-100 text-cyan-700",
  delivered: "bg-green-100 text-green-700",
  cancelled: "bg-red-100 text-red-700",
};

function formatAmount(amount: number | null, currency: string): string {
  if (amount === null) return "sur devis";
  return `${amount.toLocaleString("fr-FR")} ${currency}`;
}

export default function DeliveriesPage() {
  const [missions, setMissions] = useState<MissionsListResponse["missions"]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [busyId, setBusyId] = useState<string | null>(null);
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [reasons, setReasons] = useState<Record<string, string>>({});

  const load = useCallback(async () => {
    setError("");
    const result = await deliveryApiFetch<MissionsListResponse>(
      "/api/delivery/missions?scope=buyer",
    );
    if (!result.ok) {
      if (result.status !== 401) {
        setError(`${result.error} ${formatApiDetails(result.details)}`.trim());
      }
      setMissions([]);
    } else {
      setMissions(result.data.missions);
    }
    setLoading(false);
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  async function cancelMission(mission: DeliveryOrder) {
    setBusyId(mission.id);
    setError("");
    const result = await deliveryApiFetch<MissionActionResponse>(
      `/api/delivery/missions/${mission.id}/actions`,
      {
        method: "POST",
        body: JSON.stringify({
          action: "cancel",
          reason: reasons[mission.id]?.trim() || null,
        }),
      },
    );
    setBusyId(null);
    if (!result.ok) {
      setError(`${result.error} ${formatApiDetails(result.details)}`.trim());
      return;
    }
    await load();
  }

  return (
    <MainLayout>
      <div className="max-w-4xl mx-auto px-4 py-10 flex flex-col gap-6">
        <div>
          <h1 className="text-2xl font-extrabold text-gray-900">Mes livraisons</h1>
          <p className="text-gray-500 text-sm">
            Suivi des expéditions de vos commandes : statut, frais de livraison et historique
            complet.
          </p>
        </div>

        {error && (
          <div className="text-sm text-red-600 bg-red-50 border border-red-100 rounded-xl px-4 py-2.5">
            {error}
          </div>
        )}

        {loading && (
          <div className="bg-white rounded-2xl border border-gray-100 p-6 text-sm text-gray-500">
            Chargement de vos livraisons…
          </div>
        )}

        {!loading && missions.length === 0 && (
          <div className="bg-white rounded-3xl border border-gray-100 p-10 text-center">
            <span className="material-icons text-gray-200 text-5xl" aria-hidden="true">
              local_shipping
            </span>
            <h2 className="text-lg font-bold text-gray-900 mt-4 mb-2">Aucune livraison en cours</h2>
            <p className="text-gray-500 text-sm mb-6">
              Une expédition apparaît ici dès qu&apos;une commande réelle est validée auprès
              d&apos;un vendeur.
            </p>
            <Link
              href="/dashboard"
              className="inline-block px-6 py-3 bg-orange-500 text-white font-bold rounded-xl hover:bg-orange-600"
            >
              Explorer la marketplace
            </Link>
          </div>
        )}

        {!loading &&
          missions.map(({ mission, events }) => {
            const open = expandedId === mission.id;
            const cancellable =
              mission.status === "created" || mission.status === "waiting_for_driver";
            return (
              <div key={mission.id} className="bg-white rounded-2xl border border-gray-100 p-5">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div className="min-w-0">
                    <p className="font-bold text-gray-900">
                      Commande #{mission.orderId.slice(0, 8)}
                      <span
                        className={`ml-2 text-[10px] font-bold px-2 py-0.5 rounded-full ${
                          STATUS_STYLES[mission.status] ?? "bg-gray-100 text-gray-600"
                        }`}
                      >
                        {DELIVERY_STATUS_LABELS[mission.status as DeliveryStatus] ?? mission.status}
                      </span>
                    </p>
                    <p className="text-xs text-gray-500 mt-1">
                      {DELIVERY_MODE_LABELS[mission.mode as DeliveryMode] ?? mission.mode} · vers{" "}
                      {mission.dropoff.address}
                      {mission.dropoff.city ? `, ${mission.dropoff.city}` : ""}
                    </p>
                    <p className="text-xs text-gray-400 mt-1">
                      Frais de livraison :{" "}
                      {formatAmount(mission.pricing.deliveryFee, mission.pricing.currency)}
                      {mission.pricing.requiresQuote
                        ? " · devis à valider par le vendeur"
                        : ""}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setExpandedId(open ? null : mission.id)}
                    className="shrink-0 text-xs font-bold px-3 py-1.5 rounded-lg bg-gray-100 text-gray-700 hover:bg-gray-200"
                  >
                    {open ? "Masquer le suivi" : "Suivre la livraison"}
                  </button>
                </div>

                {open && (
                  <div className="mt-4 border-t border-gray-100 pt-4">
                    {/* Carte + itinéraire (§4, §16). Le tracé vient du serveur
                        (Routes API) : aucune clé Google n'est exposée ici. */}
                    <MissionMapPanel
                      missionId={mission.id}
                      status={mission.status}
                      className="mb-4"
                    />
                    <MissionTrackingIndicator missionId={mission.id} status={mission.status} />
                    <BuyerDeliveryCodePanel missionId={mission.id} status={mission.status} />
                    {/* Notation du livreur : seulement après livraison, une fois. */}
                    {mission.status === "delivered" && (
                      <div className="my-4 flex flex-col gap-3">
                        <DriverRatingCard missionId={mission.id} />
                        {/* Et le VENDEUR : la livraison est le moment de le noter. */}
                        <SellerRatingCard sellerId={mission.sellerId} />
                      </div>
                    )}
                    <MissionIssuePanel missionId={mission.id} />
                    <MissionTimeline events={events} />
                  </div>
                )}

                {cancellable && (
                  <div className="mt-4 flex flex-col sm:flex-row gap-2">
                    <input
                      value={reasons[mission.id] ?? ""}
                      onChange={(event) =>
                        setReasons((current) => ({ ...current, [mission.id]: event.target.value }))
                      }
                      placeholder="Motif d'annulation (optionnel)"
                      className="flex-1 border border-gray-200 rounded-xl px-3 py-2 text-xs focus:outline-none focus:ring-2 focus:ring-orange-400"
                    />
                    <button
                      type="button"
                      disabled={busyId === mission.id}
                      onClick={() => cancelMission(mission)}
                      className="shrink-0 text-xs font-bold px-4 py-2 rounded-xl bg-red-50 text-red-600 hover:bg-red-100 disabled:opacity-50"
                    >
                      Annuler l&apos;expédition
                    </button>
                  </div>
                )}
              </div>
            );
          })}
      </div>
    </MainLayout>
  );
}

