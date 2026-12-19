"use client";
import { Art, Journey } from "./DeliveryHub";
import { filters, groupOf, distance } from "../../lib/delivery/networkView";

/**
 * IBXpress – Livraison : missions du livreur (§11, §12, §28).
 *
 * - « Missions disponibles » : uniquement celles pour lesquelles le serveur a
 *   confirmé l'éligibilité. Les coordonnées et contacts sont masqués avant
 *   acceptation.
 * - « Missions en cours » : détails complets + journal.
 *
 * L'acceptation est atomique côté serveur : en cas de conflit (mission prise
 * entre-temps), l'interface affiche le message renvoyé et recharge la liste.
 */

import { supabase } from "../../lib/supabaseClient";
import { Runs } from "./Runs";
import { useCallback, useEffect, useState } from "react";

import MissionTimeline from "./MissionTimeline";
import DriverPickupControls from "./DriverPickupControls";
import DriverLocationTracker from "./DriverLocationTracker";
import DriverDeliveryControls from "./DriverDeliveryControls";
import DriverParcelCard from "./DriverParcelCard";
import DriverRoutePreview from "./DriverRoutePreview";
import MissionMapPanel from "./DeferredMissionMap";
import MissionIssuePanel from "./MissionIssuePanel";

import MissionAcceptDialog from "./MissionAcceptDialog";
import { startPolling } from "../../lib/client/polling";
import { deliveryApiFetch, formatApiDetails, declareDriverLocation } from "../../lib/delivery/clientApi";
import { describeApproximateZone, describeDropoffDetails } from "../../lib/delivery/missionDisplay";
import {
  DELIVERY_MODE_LABELS,
  DELIVERY_STATUS_LABELS,
  type DeliveryMode,
  type DeliveryStatus,
} from "../../lib/delivery/constants";
import { MISSION_RISK_LABELS, type MissionRiskLevel } from "../../lib/delivery/missionVisibility";
import { ELIGIBILITY_REASON_LABELS, type EligibilityReason } from "../../lib/delivery/eligibility";
import { retakeBlockedNotice } from "../../lib/delivery/missionCooldown";
import { describeLocationIncoherence } from "../../lib/delivery/locationCoherence";
import { DELIVERY_STATUS } from "../../lib/delivery/constants";
import type {
  DriverMissionReleaseResponse,
  DriverMissionRespondResponse,
  DriverMissionsResponse,
  DriverMissionView,
} from "../../lib/delivery/apiTypes";

/**
 * §6/§20.5 – états pendant lesquels le livreur peut encore libérer la mission.
 * Après la collecte, le colis est chez lui : c'est un retour (§16).
 */
const RELEASABLE_STATUSES: string[] = [
  DELIVERY_STATUS.DRIVER_ASSIGNED,
  DELIVERY_STATUS.DRIVER_ACCEPTED,
  DELIVERY_STATUS.DRIVER_EN_ROUTE_TO_PICKUP,
  DELIVERY_STATUS.DRIVER_ARRIVED_PICKUP,
  DELIVERY_STATUS.PICKUP_VERIFICATION,
];

const RISK_STYLES: Record<string, string> = {
  low: "bg-green-100 text-green-700",
  medium: "bg-amber-100 text-amber-700",
  high: "bg-red-100 text-red-700",
};

/**
 * Badges de statut pour l'historique (missions terminées).
 * Couleurs distinctes : un livreur voit d'un coup d'œil ce qui a réussi.
 */
const STATUS_STYLES: Record<string, string> = {
  delivered: "bg-green-100 text-green-700",
  cancelled: "bg-gray-200 text-gray-700",
  returned_to_seller: "bg-amber-100 text-amber-800",
  failed: "bg-red-100 text-red-700",
};

function formatAmount(amount: number | null, currency: string): string {
  if (amount === null) return "non défini";
  return `${amount.toLocaleString("fr-FR")} ${currency}`;
}

export default function DriverMissionsPanel({
  onActivity,
  trackingOnly = false,
  owner,
  tours,
}: { owner?: string; tours?: boolean; trackingOnly?: boolean; onActivity?: () => void } = {}) {
  const [live, connect] = useState(false);
  const [filter, select] = useState<number | null>(() =>
    typeof window !== "undefined" && new URLSearchParams(location.search).get("section") === "direct"
      ? 1
      : null,
  );
  const [data, setData] = useState<DriverMissionsResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [info, setInfo] = useState("");
  const [busyId, setBusyId] = useState<string | null>(null);
  const [reasons, setReasons] = useState<Record<string, string>>({});
  const [expandedId, setExpandedId] = useState<string | null>(null);
  /** Mission ouverte dans la fenêtre de confirmation. */
  const [selected, setSelected] = useState<DriverMissionView | null>(null);
  const [confirmOpen, setConfirmOpen] = useState(false);
  /** Missions apparues lors du dernier rafraîchissement (mise en évidence). */
  const [newIds, setNewIds] = useState<string[]>([]);

  /* Bouton rouge « Activez votre localisation » : état propre à cet écran. */
  const [locationBusy, setLocationBusy] = useState(false);
  const [locationMessage, setLocationMessage] = useState("");

  /* Aperçu de trajet (missions du pool) : une seule ouverte à la fois. */
  const [previewId, setPreviewId] = useState<string | null>(null);

  /* Historique (missions terminées) replié par défaut. */
  const [historyOpen, setHistoryOpen] = useState(true);

  const load = useCallback(async () => {
    setError("");
    const result = await deliveryApiFetch<DriverMissionsResponse>("/api/delivery/driver/missions");
    if (!result.ok) {
      if (result.status !== 401 && result.status !== 404) {
        setError(`${result.error} ${formatApiDetails(result.details)}`.trim());
      }
      setData(null);
    } else {
      setData(result.data);
    }
    setLoading(false);
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  /**
   * Surveillance des missions : tant que le livreur est approuvé ET disponible,
   * la page interroge le serveur régulièrement. C'est ce qui fait « apparaître »
   * une mission dans le radar — le serveur reste seul juge (§11, §33). Aucune
   * interrogation n'a lieu si le livreur n'est pas disponible.
   */
  useEffect(() => {
    if (live || trackingOnly || !data?.activeForMissions || !data.isAvailable) return;

    // Repli uniquement si le flux temps réel est indisponible.
    const polling = startPolling(load, { intervalMs: 180000, runImmediately: false });

    return () => polling.stop();
  }, [live, trackingOnly, data?.activeForMissions, data?.isAvailable, load]);

  useEffect(() => {
    if (!owner || !supabase || trackingOnly) return;
    const client = supabase;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let stopped = false,
      missed = false;
    const sync = () => {
      if (stopped || document.hidden) return;
      clearTimeout(timer);
      timer = setTimeout(() => void load(), 450);
    };
    const channel = client
      .channel("driver-inbox-" + owner)
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "delivery_signal", filter: "user_id=eq." + owner },
        ({ new: row }) => {
          if ((row as { kind?: string }).kind !== "snapshot") sync();
        },
      )
      .on(
        "postgres_changes",
        { event: "INSERT", schema: "public", table: "notifications", filter: "user_id=eq." + owner },
        ({ new: row }) => {
          if (row.event_key === "delivery.run") sync();
        },
      )
      .subscribe((status) => {
        if (stopped) return;
        connect(status === "SUBSCRIBED");
        if (status !== "SUBSCRIBED") missed = true;
        else if (missed) {
          missed = false;
          sync();
        }
      });
    document.addEventListener("visibilitychange", sync);
    return () => {
      stopped = true;
      document.removeEventListener("visibilitychange", sync);
      clearTimeout(timer);
      void client.removeChannel(channel);
    };
  }, [owner, trackingOnly, load]);

  /** Met en évidence les missions qui viennent d'apparaître. */
  useEffect(() => {
    const available = data?.available ?? [];
    if (available.length === 0) return;

    setNewIds(available.map((view) => view.mission.id));
    const timer = setTimeout(() => setNewIds([]), 2600);
    return () => clearTimeout(timer);
  }, [data?.available]);

  /**
   * LOCALISATION OBLIGATOIRE — action du bouton rouge.
   *
   * Demande la position au navigateur ; si elle arrive, elle est transmise pour
   * la mission active (ce qui DÉBLOQUE immédiatement les nouvelles missions).
   * Si elle est refusée, la situation est déclarée au serveur (incident + blocage),
   * avec un message qui dit exactement ce qui se passe et ce qui ne se passe pas.
   */
  async function restoreLocation() {
    setLocationBusy(true);
    setLocationMessage("");

    const activeMissionId = data?.active[0]?.mission.id ?? null;
    if (!activeMissionId) {
      setLocationBusy(false);
      setLocationMessage(
        "Aucune mission active : la localisation sera demandée au démarrage d'une mission.",
      );
      return;
    }

    const position = await new Promise<GeolocationPosition | null>((resolve) => {
      if (typeof navigator === "undefined" || !navigator.geolocation) {
        resolve(null);
        return;
      }
      navigator.geolocation.getCurrentPosition(resolve, () => resolve(null), {
        enableHighAccuracy: true,
        timeout: 15000,
        maximumAge: 0,
      });
    });

    if (!position) {
      const declared = await declareDriverLocation(activeMissionId, {
        unavailable: true,
        reason: "Localisation refusée ou désactivée sur l'appareil du livreur.",
      });
      setLocationBusy(false);
      setLocationMessage(
        declared.ok
          ? "Localisation toujours indisponible : un rappel vous sera envoyé toutes les 5 minutes (5 maximum)."
          : `${declared.error} ${formatApiDetails(declared.details)}`.trim(),
      );
      return;
    }

    const restored = await declareDriverLocation(activeMissionId, {
      unavailable: false,
      lat: position.coords.latitude,
      lng: position.coords.longitude,
      accuracy: position.coords.accuracy ?? null,
    });

    setLocationBusy(false);
    setLocationMessage(
      restored.ok ? "Localisation rétablie : les missions sont de nouveau proposées." : restored.error,
    );
    await load();
  }

  /**
   * Position actuelle du livreur (navigateur). `null` = refusée ou indisponible :
   * l'acceptation est alors bloquée avec un message explicite.
   */
  async function readCurrentPosition(): Promise<{
    lat: number;
    lng: number;
    accuracy: number | null;
  } | null> {
    if (typeof navigator === "undefined" || !navigator.geolocation) return null;
    return new Promise((resolve) => {
      navigator.geolocation.getCurrentPosition(
        (position) =>
          resolve(
            position.coords.accuracy > 100 || Date.now() - position.timestamp > 30000
              ? null
              : {
                  lat: position.coords.latitude,
                  lng: position.coords.longitude,
                  accuracy: position.coords.accuracy ?? null,
                },
          ),
        () => resolve(null),
        { enableHighAccuracy: true, timeout: 15000, maximumAge: 0 },
      );
    });
  }

  async function respond(missionId: string, action: "accept" | "decline") {
    setBusyId(missionId);
    setError("");
    setInfo("");

    /*
     * LOCALISATION OBLIGATOIRE AVANT D'ACCEPTER (décision produit).
     * Le serveur refuse une acceptation sans position ; on demande donc la
     * position ICI, avec un message qui dit quoi faire — pas une erreur obscure.
     */
    let position: { lat: number; lng: number; accuracy: number | null } | null = null;
    if (action === "accept") {
      position = await readCurrentPosition();
      if (!position) {
        setBusyId(null);
        setError(
          "Activez votre localisation avant d'accepter la mission : sans position, la course ne peut pas être suivie. Autorisez la localisation dans votre navigateur, puis réessayez.",
        );
        return;
      }
    }

    const result = await deliveryApiFetch<DriverMissionRespondResponse>(
      `/api/delivery/driver/missions/${missionId}/respond`,
      {
        method: "POST",
        body: JSON.stringify({
          action,
          reason: action === "decline" ? reasons[missionId]?.trim() || null : null,
          ...(position
            ? { lat: position.lat, lng: position.lng, accuracy: position.accuracy ?? undefined }
            : {}),
        }),
      },
    );

    setBusyId(null);

    if (!result.ok) {
      setError(`${result.error} ${formatApiDetails(result.details)}`.trim());
      await load();
      return;
    }

    if (action === "accept") select(2);
    setInfo(
      action === "accept"
        ? "Mission acceptée. Demandez le code à votre arrivée chez le vendeur."
        : "Mission refusée et retirée de votre liste.",
    );
    await load();
  }

  /**
   * §6/§20.5 – le livreur ne peut plus assurer la collecte. La mission repart
   * dans le pool : l'affectation précédente reste dans l'historique et un
   * événement est écrit côté serveur.
   */
  async function release(missionId: string) {
    setBusyId(missionId);
    setError("");
    setInfo("");

    const result = await deliveryApiFetch<DriverMissionReleaseResponse>(
      `/api/delivery/driver/missions/${missionId}/release`,
      {
        method: "POST",
        body: JSON.stringify({ reason: reasons[missionId]?.trim() || null }),
      },
    );

    setBusyId(null);

    if (!result.ok) {
      setError(`${result.error} ${formatApiDetails(result.details)}`.trim());
      await load();
      return;
    }

    /**
     * La re-diffusion peut échouer côté base : la mission reste alors en
     * `reassignment_required`, c'est-à-dire **hors du pool** — plus aucun livreur
     * ne la voit. Sans ce message, la panne restait invisible (le serveur se
     * contentait d'un `console.error`) : on l'affiche donc en clair.
     */
    if (result.data?.requeueWarning) {
      setError(result.data.requeueWarning);
      await load();
      return;
    }

    setInfo("Mission libérée. L'affectation reste dans l'historique.");
    await load();
  }

  const index = filter ?? (data?.active.length ? 2 : 0);
  const all = [...(data?.active ?? []), ...(data?.available ?? []), ...(data?.history ?? [])];
  const rows = all.filter((v) => groupOf(v.mission.status, v.direct) === index);
  const count = data?.active.length;
  useEffect(() => {
    if (count != null) onActivity?.();
  }, [count, onActivity]);
  if (trackingOnly)
    return data?.activeForMissions ? (
      <DriverLocationTracker activeMissionIds={data.active.map((v) => v.mission.id)} onChanged={load} />
    ) : null;
  return (
    <div className="bg-white rounded-2xl border border-gray-100 p-3">
      {(tours || (data?.active.length ?? 0) > 1) && (
        <Runs
          key={
            data?.active.map((x) => x.mission.id + x.mission.status).join() +
            ":" +
            data?.available.length
          }
          position={readCurrentPosition}
          refresh={load}
          nextStep={(id) => {
            select(2);
            setExpandedId(id);
          }}
        />
      )}
      <div className="flex gap-2 flex-wrap mb-3">
        {filters.map((label, i) => (
          <button
            key={label}
            className={
              "rounded-xl text-xs font-bold px-3 py-3 " +
              (i === index ? "bg-slate-900 text-white" : "bg-slate-100")
            }
            onClick={() => select(i)}
          >
            {label} · {all.filter((v) => groupOf(v.mission.status, v.direct) === i).length}
          </button>
        ))}
      </div>
      {data && !rows.length && (
        <div className="flex items-center gap-2">
          <Art name="vide" />
          Aucune mission dans cette catégorie.
        </div>
      )}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-4">
        <div>
          <h2 className="font-bold text-gray-900 flex items-center gap-2">
            <span className="material-icons text-orange-500 text-xl" aria-hidden="true">
              delivery_dining
            </span>
            Missions de livraison
          </h2>
          <p className="text-xs text-gray-400 mt-1">
            Seules les missions compatibles avec votre niveau, votre zone et votre capacité vous sont
            proposées.
          </p>
        </div>
        <button
          type="button"
          onClick={load}
          className="shrink-0 text-xs font-bold px-3 py-1.5 rounded-lg bg-gray-100 text-gray-700 hover:bg-gray-200"
        >
          Actualiser
        </button>
      </div>

      {error && (
        <div className="mb-4 text-sm text-red-600 bg-red-50 border border-red-100 rounded-xl px-4 py-2.5">
          {error}
        </div>
      )}
      {info && (
        <div className="mb-4 text-sm text-green-700 bg-green-50 border border-green-100 rounded-xl px-4 py-2.5">
          {info}
        </div>
      )}

      {loading && <p className="text-sm text-gray-500">Chargement de vos missions…</p>}

      {!loading && data && !data.activeForMissions && (
        <div className="text-sm text-gray-600 bg-gray-50 border border-gray-200 rounded-xl px-4 py-2.5">
          Votre compte livreur n&apos;est pas approuvé : aucune mission ne peut vous être proposée.
        </div>
      )}

      {!loading && data && data.activeForMissions && !data.isAvailable && (
        <div className="text-sm text-amber-800 bg-amber-50 border border-amber-200 rounded-xl px-4 py-2.5">
          Vous êtes actuellement indisponible : activez votre disponibilité pour accepter des missions.
        </div>
      )}

      {!loading && data && data.activeForMissions && data.locationBlocked && (
        <div className="mb-4 text-sm text-white bg-red-600 border border-red-700 rounded-xl px-4 py-3">
          <p className="font-extrabold text-base flex items-center gap-2">
            <span className="material-icons" aria-hidden="true">
              location_off
            </span>
            Activez votre localisation
          </p>
          <p className="mt-1 text-xs text-red-50">
            Sans localisation, la course ne peut pas être suivie : vous ne pouvez pas accepter de
            nouvelles missions tant que la position est désactivée.{" "}
            <strong>La mission en cours reste payée comme prévu.</strong>
            {data.locationBlockReason ? ` Motif enregistré : ${data.locationBlockReason}.` : ""}
          </p>
          <button
            type="button"
            onClick={() => void restoreLocation()}
            className="mt-3 w-full sm:w-auto px-4 py-2 rounded-xl bg-white text-red-700 text-xs font-extrabold hover:bg-red-50 disabled:opacity-60"
            disabled={locationBusy}
          >
            {locationBusy ? "Activation…" : "Activer ma localisation maintenant"}
          </button>
          {locationMessage !== "" && <p className="mt-2 text-[11px] text-red-50">{locationMessage}</p>}
        </div>
      )}

      {!loading && data && data.activeForMissions && (
        <DriverLocationTracker
          activeMissionIds={data.active.map((view) => view.mission.id)}
          onChanged={load}
        />
      )}

      {/*
        §9/§11 : deux explications distinctes d'une liste vide.
        1. Vérification insuffisante : bloque TOUTES les missions, même futures —
           sans ce message, le livreur attendrait indéfiniment sans comprendre.
        2. Missions écartées par le contrôle d'éligibilité (valeur, poids, zone…).
      */}
      {!loading &&
        data &&
        data.activeForMissions &&
        data.verificationLevel < data.requiredVerificationLevel && (
          <div className="mt-4 text-sm text-amber-800 bg-amber-50 border border-amber-200 rounded-xl px-4 py-2.5">
            <p className="font-bold">
              Votre niveau de vérification n&apos;est pas encore suffisant pour recevoir des missions.
            </p>
            <p className="mt-1 text-xs">
              Votre niveau {data.level} exige un niveau de vérification {data.requiredVerificationLevel},
              votre niveau enregistré est {data.verificationLevel}. Tant qu&apos;IBXpress n&apos;a pas
              enregistré cette vérification, aucune mission ne peut vous être proposée.
            </p>
          </div>
        )}

      {!loading && data && data.activeForMissions && data.rejectedCount > 0 && (
        <div className="mt-4 text-sm text-amber-800 bg-amber-50 border border-amber-200 rounded-xl px-4 py-2.5">
          <p className="font-bold">
            {data.rejectedCount} mission(s) ouverte(s) ne vous ont pas été proposées.
          </p>
          {data.rejectedReasons.length > 0 && (
            <ul className="mt-1 text-xs list-disc list-inside">
              {data.rejectedReasons.map((reason) => (
                <li key={reason}>
                  {ELIGIBILITY_REASON_LABELS[reason as EligibilityReason] ?? "Critère non satisfait"}
                </li>
              ))}
            </ul>
          )}
        </div>
      )}

      {!loading && data && index < 2 && (
        <div className="flex flex-col gap-3 mt-4">
          <p className="text-xs font-bold text-gray-700">
            {filters[index]} ({rows.length})
            {data.rejectedCount > 0
              ? ` · ${data.rejectedCount} écartée(s) par le contrôle d'éligibilité`
              : ""}
          </p>

          {rows.map((view: DriverMissionView) => {
            const { mission, risk, payoutAmount } = view;
            // §6/§20.5 : mission que ce livreur a refusée ou libérée il y a moins
            // de 24 h. Elle reste affichée (elle existe toujours), mais
            // l'acceptation est refusée jusqu'à la date indiquée.
            const retakeNotice = retakeBlockedNotice(view.retakeBlockedUntil);
            return (
              <div
                key={mission.id}
                className="border border-gray-100 rounded-xl px-4 py-3 flex flex-col gap-3"
              >
                <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="text-sm font-bold text-gray-900">
                      Commande #{mission.orderId.slice(0, 8)}
                      <span
                        className={`ml-2 text-[10px] font-bold px-2 py-0.5 rounded-full ${
                          RISK_STYLES[risk.level] ?? "bg-gray-100 text-gray-600"
                        }`}
                      >
                        {MISSION_RISK_LABELS[risk.level as MissionRiskLevel] ?? "À vérifier"}
                      </span>
                    </p>
                    <p className="text-xs text-gray-500 mt-1">
                      {DELIVERY_MODE_LABELS[mission.mode as DeliveryMode] ?? "Livraison"} · zone de
                      collecte {describeApproximateZone(mission.pickup)} → zone de livraison{" "}
                      {describeApproximateZone(mission.dropoff)}
                    </p>

                    {view.urgent && (
                      <strong className="text-orange-800">Demande urgente · hors horaires</strong>
                    )}
                    {view.shopName && <p className="text-sm font-bold">{view.shopName}</p>}
                    {view.offerExpiresAt && (
                      <p>Répondre avant le {new Date(view.offerExpiresAt).toLocaleString("fr-FR")}</p>
                    )}
                    {/* Fiche colis : nature + caractéristiques logistiques seulement. */}
                    <div className="mt-2">
                      <DriverParcelCard
                        summary={view.parcelSummary}
                        currency={mission.pricing.currency}
                      />
                    </div>

                    <p className="text-xs text-gray-400 mt-2">
                      Rémunération : {formatAmount(payoutAmount, mission.pricing.currency)}
                    </p>
                    {risk.reasons.length > 0 && (
                      <p className="text-[11px] text-gray-400 mt-1">{risk.reasons.join(" · ")}</p>
                    )}
                    {retakeNotice !== null && (
                      <p className="text-[11px] font-semibold text-amber-700 mt-1">{retakeNotice}</p>
                    )}
                  </div>
                  <p className="text-xs text-slate-600">
                    {distance(mission.pricing.distanceKm, mission.pricing.durationMinutes)}
                  </p>
                </div>

                <div className="flex flex-col sm:flex-row gap-2">
                  <button
                    type="button"
                    onClick={() => setPreviewId(previewId === mission.id ? null : mission.id)}
                    className="shrink-0 text-xs font-bold px-4 py-2 rounded-xl bg-white border border-gray-200 text-gray-700 hover:bg-gray-50"
                  >
                    {previewId === mission.id ? "Masquer le trajet" : "Voir le trajet"}
                  </button>

                  <button
                    type="button"
                    disabled={busyId === mission.id}
                    onClick={() => {
                      setSelected(view);
                      setConfirmOpen(true);
                    }}
                    className="shrink-0 text-xs font-bold px-4 py-2 rounded-xl bg-gray-100 text-gray-700 hover:bg-gray-200 disabled:opacity-50"
                  >
                    Accepter ou refuser
                  </button>
                </div>

                {/* APERÇU DU TRAJET : coordonnées arrondies, distances réelles. */}
                {previewId === mission.id && <DriverRoutePreview missionId={mission.id} />}
              </div>
            );
          })}
        </div>
      )}

      {!loading && data && !trackingOnly && index === 2 && data.active.length > 0 && (
        <div className="flex flex-col gap-3 mt-6">
          <p className="text-xs font-bold text-gray-700">Missions en cours ({data.active.length})</p>

          {data.active.map((view: DriverMissionView) => {
            const { mission, events, payoutAmount } = view;
            if (["return_required", "return_assigned", "return_pickup", "return_in_transit"].includes(mission.status)) {
              return (
                <section key={mission.id} className="rounded-2xl border border-orange-200 bg-white px-4 py-3">
                  <h3 className="font-semibold text-gray-900">Retour au vendeur · Commande #{mission.orderId.slice(0, 8)}</h3>
                  <p className="mt-1 text-sm text-gray-700">Destination : {mission.pickup.address}</p>
                  <MissionIssuePanel missionId={mission.id} />
                </section>
              );
            }
            const open = expandedId === mission.id || (!expandedId && data.active[0]?.mission.id===mission.id);
            return (
              <div key={mission.id} className="border border-slate-200 bg-white rounded-2xl px-4 py-3">
                {open&&<MissionMapPanel missionId={mission.id} status={mission.status}/> }
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                  <div className="min-w-0">
                    <p className="text-sm font-bold text-gray-900">
                      Commande #{mission.orderId.slice(0, 8)}
                      <span className="ml-2 text-[10px] font-bold px-2 py-0.5 rounded-full bg-orange-100 text-orange-700">
                        {DELIVERY_STATUS_LABELS[mission.status as DeliveryStatus] ?? "En suivi"}
                      </span>
                    </p>
                    <p className="text-xs text-gray-600 mt-1">
                      Collecte : {mission.pickup.address}
                      {mission.pickup.city ? `, ${mission.pickup.city}` : ""}
                      {mission.pickup.contactPhone ? ` · ${mission.pickup.contactPhone}` : ""}
                    </p>
                    <p className="text-xs text-gray-600">
                      Livraison : {mission.dropoff.address}
                      {mission.dropoff.city ? `, ${mission.dropoff.city}` : ""}
                      {mission.dropoff.contactPhone ? ` · ${mission.dropoff.contactPhone}` : ""}
                    </p>
                    {describeDropoffDetails(mission.dropoff) && (
                      <p className="text-[11px] text-amber-700 mt-1">
                        {describeDropoffDetails(mission.dropoff)}
                      </p>
                    )}
                    {mission.dropoff.instructions && (
                      <p className="text-[11px] text-gray-500 mt-1">
                        Instructions : {mission.dropoff.instructions}
                      </p>
                    )}

                    {/* Ville annoncée vs position GPS : à vérifier avant de partir. */}
                    {describeLocationIncoherence({
                      pickup: mission.pickup,
                      dropoff: mission.dropoff,
                    }) && (
                      <p className="text-[11px] font-semibold text-amber-800 bg-amber-50 border border-amber-200 rounded-lg px-2 py-1.5 mt-1">
                        {describeLocationIncoherence({
                          pickup: mission.pickup,
                          dropoff: mission.dropoff,
                        })}
                      </p>
                    )}

                    {/* Fiche colis — mission ACCEPTÉE : le livreur exécute. */}
                    <div className="mt-2">
                      <DriverParcelCard
                        summary={view.parcelSummary}
                        currency={mission.pricing.currency}
                        showValue={false}
                      />
                    </div>

                    <p className="text-xs text-gray-400 mt-2">
                      Rémunération : {formatAmount(payoutAmount, mission.pricing.currency)}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setExpandedId(open ? ""+mission.id+"-closed" : mission.id)}
                    className="shrink-0 text-xs font-bold px-3 py-1.5 rounded-lg bg-white border border-orange-200 text-orange-700 hover:bg-orange-50"
                  >
                    {open ? "Masquer le suivi" : "Voir le suivi"}
                  </button>
                </div>

                {open && (
                  <div className="mt-3 pt-3 border-t border-orange-100">
                    <details><summary>Historique détaillé</summary><MissionTimeline events={events} title="Historique"/></details>
                  </div>
                )}

                <Journey status={mission.status} />
                <DriverPickupControls view={view} onChanged={load} />
                <DriverDeliveryControls view={view} onChanged={load} />
                <div className="flex flex-wrap gap-3 my-3">
                  {[mission.pickup, mission.dropoff].map(
                    (place, i) =>
                      place.contactPhone && (
                        <a
                          key={i}
                          className="rounded-xl bg-slate-100 px-4 py-3 font-bold text-sm"
                          href={"tel:" + place.contactPhone.replace(/[^0-9+]/g, "")}
                        >
                          {i ? "Appeler le client" : "Appeler le vendeur"}
                        </a>
                      ),
                  )}
                </div>
                <button
                  className="py-3 font-bold text-slate-800"
                  onClick={async () => {
                    const r = await deliveryApiFetch<{ conversation: { id: string } }>(
                      "/api/chat/conversations",
                      { method: "POST", body: JSON.stringify({ sellerId: mission.sellerId }) },
                    );
                    if (r.ok)
                      location.assign(
                        "/messages?c=" +
                          encodeURIComponent(r.data.conversation.id) +
                          "&delivery=" +
                          encodeURIComponent(mission.id),
                      );
                    else setError(r.error);
                  }}
                >
                  Discuter avec le vendeur
                </button>


                <details className="mt-3">
                  <summary className="py-3 font-semibold cursor-pointer">
                    Incident ou empêchement
                  </summary>
                  {/* §6/§20.5 – libération possible uniquement AVANT la collecte. */}
                  {RELEASABLE_STATUSES.includes(mission.status) && (
                    <div className="mt-3 pt-3 border-t border-orange-100 flex flex-col sm:flex-row gap-2">
                      <input
                        value={reasons[mission.id] ?? ""}
                        onChange={(event) =>
                          setReasons((current) => ({
                            ...current,
                            [mission.id]: event.target.value,
                          }))
                        }
                        placeholder="Motif (ex : véhicule en panne)"
                        className="flex-1 border border-orange-200 rounded-xl px-3 py-2 text-xs focus:outline-none focus:ring-2 focus:ring-orange-400"
                      />
                      <button
                        type="button"
                        disabled={busyId === mission.id}
                        onClick={() => release(mission.id)}
                        className="shrink-0 text-xs font-bold px-4 py-2 rounded-xl bg-white border border-orange-300 text-orange-700 hover:bg-orange-50 disabled:opacity-50"
                      >
                        {busyId === mission.id ? "Libération…" : "Je ne peux plus récupérer le colis"}
                      </button>
                    </div>
                  )}

                  <MissionIssuePanel missionId={mission.id} />
                </details>
              </div>
            );
          })}
        </div>
      )}

      <MissionAcceptDialog
        view={selected}
        open={confirmOpen}
        busy={selected !== null && busyId === selected.mission.id}
        declineReason={selected ? (reasons[selected.mission.id] ?? "") : ""}
        onDeclineReasonChange={(value) => {
          if (!selected) return;
          setReasons((current) => ({ ...current, [selected.mission.id]: value }));
        }}
        onClose={() => setConfirmOpen(false)}
        onConfirm={async () => {
          if (!selected) return;
          const missionId = selected.mission.id;
          setConfirmOpen(false);
          await respond(missionId, "accept");
        }}
        onDecline={async () => {
          if (!selected) return;
          const missionId = selected.mission.id;
          setConfirmOpen(false);
          await respond(missionId, "decline");
        }}
      />

      {/*
        HISTORIQUE DU LIVREUR : une mission terminée ne disparaît pas.
        Le livreur garde la trace de son travail et de sa rémunération.
      */}
      {!loading && data && index >= 3 && rows.length > 0 && (
        <div className="mt-6">
          <button
            type="button"
            onClick={() => setHistoryOpen((current) => !current)}
            className="w-full flex items-center justify-between px-4 py-2.5 rounded-xl bg-gray-50 border border-gray-200 text-sm font-bold text-gray-800 hover:bg-gray-100"
          >
            <span>Historique de mes missions ({rows.length})</span>
            <span className="material-icons text-base text-gray-500" aria-hidden="true">
              {historyOpen ? "expand_less" : "expand_more"}
            </span>
          </button>

          {historyOpen && (
            <div className="mt-2 flex flex-col gap-2">
              {rows.map((view: DriverMissionView) => {
                const { mission, payoutAmount } = view;
                return (
                  <div
                    key={mission.id}
                    className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 rounded-xl border border-gray-100 px-4 py-2.5"
                  >
                    <div className="min-w-0">
                      <p className="text-xs font-bold text-gray-800">
                        Commande #{mission.orderId.slice(0, 8)}
                        <span
                          className={`ml-2 text-[10px] font-bold px-2 py-0.5 rounded-full ${
                            STATUS_STYLES[mission.status] ?? "bg-gray-100 text-gray-600"
                          }`}
                        >
                          {DELIVERY_STATUS_LABELS[mission.status as DeliveryStatus] ?? mission.status}
                        </span>
                      </p>
                      <p className="text-[11px] text-gray-500 mt-0.5">
                        {DELIVERY_MODE_LABELS[mission.mode as DeliveryMode] ?? mission.mode} ·{" "}
                        {mission.dropoff.city ?? mission.dropoff.address}
                        {mission.deliveredAt
                          ? ` · terminée le ${new Date(mission.deliveredAt).toLocaleDateString("fr-FR")}`
                          : ""}
                      </p>
                    </div>
                    <p className="text-xs font-bold text-gray-700 shrink-0">
                      {formatAmount(payoutAmount, mission.pricing.currency)}
                    </p>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
