"use client";

/**
 * IBXpress – Livraison : suivi de position du livreur pendant la mission
 * (§15, §16, §34, §28 « Mission »).
 *
 * COMPORTEMENT ASSUMÉ :
 *  - la position n'est lue QUE s'il existe une mission active, et l'arrêt est
 *    immédiat dès qu'il n'y en a plus (§15 : aucune collecte hors mission) ;
 *  - l'envoi est limité par `clientIntervalSeconds` ;
 *  - en cas d'échec : avertissement « La localisation est requise pour cette
 *    mission. » puis tentatives de récupération ; si l'échec persiste, la
 *    situation est déclarée au serveur (événement + incident + blocage) ;
 *  - l'application ne peut PAS forcer la permission système de l'appareil :
 *    elle constate la situation et le dit clairement.
 */

import { useCallback, useEffect, useRef, useState } from "react";

import { startPolling } from "../../lib/client/polling";
import { declareDriverLocation, postDriverLocation } from "../../lib/delivery/clientApi";
import { DELIVERY_CONFIG } from "../../lib/delivery/config";

interface Props {
  /** Identifiants des missions en cours du livreur. */
  activeMissionIds: string[];
  /** Appelé après un changement d'état côté serveur (blocage/déblocage). */
  onChanged?: () => void;
}

type TrackingPhase = "idle" | "tracking" | "warning" | "lost" | "unavailable";

const GEO_ERROR_LABELS: Record<number, string> = {
  1: "Localisation refusée ou désactivée sur l'appareil.",
  2: "Position indisponible (signal GPS insuffisant).",
  3: "Délai dépassé lors de l'obtention de la position.",
};

function readPosition(): Promise<GeolocationPosition> {
  return new Promise((resolve, reject) => {
    if (typeof navigator === "undefined" || !navigator.geolocation) {
      reject(new Error("Ce navigateur ne fournit pas la géolocalisation."));
      return;
    }
    navigator.geolocation.getCurrentPosition(resolve, reject, {
      enableHighAccuracy: true,
      timeout: 15000,
      maximumAge: 10000,
    });
  });
}

export default function DriverLocationTracker({ activeMissionIds, onChanged }: Props) {
  const [phase, setPhase] = useState<TrackingPhase>("idle");
  const [message, setMessage] = useState("");
  const [lastSentAt, setLastSentAt] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const positionsRef = useRef<GeolocationPosition | null>(null);
  const lastSentRef = useRef<number>(0);
  const failuresRef = useRef<number>(0);
  const declaredRef = useRef<string | null>(null);

  const missionIds = activeMissionIds.join(",");

  const sendPosition = useCallback(
    async (position: GeolocationPosition) => {
      if (activeMissionIds.length === 0) return;

      const now = Date.now();
      if(now-position.timestamp>=30000||position.timestamp>now||!(position.coords.accuracy>=0&&position.coords.accuracy<=250)){setPhase("warning");setMessage("Recherche de position · précision réduite");return;}
      if (document.hidden || now-lastSentRef.current<(position.coords.speed!=null&&position.coords.speed>=1?8000:45000)) {
        return;
      }
      lastSentRef.current = now;

      const coords = {
        lat: position.coords.latitude,
        lng: position.coords.longitude,
        accuracy: position.coords.accuracy ?? null,
        speed: position.coords.speed ?? null,
        heading: position.coords.heading ?? null,
      };


      const results=await Promise.all(activeMissionIds.map(id=>postDriverLocation(id,coords)));
      const result=results.find(item=>!item.ok)??results[0];

      if (result.ok) {
        failuresRef.current = 0;
        declaredRef.current = null;
        setPhase("tracking");
        setMessage(position.coords.accuracy>100?"Précision réduite":"");
        setLastSentAt(new Date().toISOString());
        return;
      }

      // 403/404/409 : la mission n'est plus active pour ce livreur.
      if (result.status === 403 || result.status === 404 || result.status === 409) {
        setPhase("idle");
        setMessage(result.error);
        return;
      }

      setPhase("warning");
      setMessage(result.error);
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [missionIds],
  );

  /** Déclaration d'indisponibilité, après les tentatives de reprise (§16). */
  const declareUnavailable = useCallback(
    async (reason: string) => {
      const target = activeMissionIds[0];
      if (!target || declaredRef.current === target) return;
      declaredRef.current = target;

      const result = await declareDriverLocation(target, { unavailable: true, reason });
      setPhase("unavailable");
      setMessage(
        result.ok
          ? "Localisation indisponible : la situation a été signalée au support IBXpress. "
              + "Vous ne recevrez pas de nouvelle mission tant qu'elle n'est pas rétablie."
          : result.error,
      );
      onChanged?.();
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [missionIds, onChanged],
  );

  /* Lecture de la position : uniquement pendant une mission active (§15). */
  useEffect(() => {
    if (activeMissionIds.length === 0) {
      setPhase("idle");
      setMessage("");
      positionsRef.current = null;
      failuresRef.current = 0;
      return;
    }

    if (typeof navigator === "undefined" || !navigator.geolocation) {
      setPhase("warning");
      setMessage(
        "La localisation est requise pour cette mission, mais ce navigateur ne la fournit pas.",
      );
      return;
    }

    let cancelled = false;
    let retryTimer: ReturnType<typeof setTimeout> | null = null;

    const onSuccess = (position: GeolocationPosition) => {
      if (cancelled) return;
      positionsRef.current = position;
      failuresRef.current = 0;
      void sendPosition(position);
    };

    const onError = (error: GeolocationPositionError) => {
      if (cancelled) return;
      failuresRef.current += 1;

      const label = GEO_ERROR_LABELS[error.code] ?? "Localisation indisponible.";
      setPhase("warning");
      setMessage(
        `La localisation est requise pour cette mission. ${label} `
          + `Nouvelle tentative ${failuresRef.current}/${DELIVERY_CONFIG.location.clientRetryAttempts}…`,
      );

      if (failuresRef.current >= DELIVERY_CONFIG.location.clientRetryAttempts) {
        setPhase("lost");
        if(error.code===1)void declareUnavailable(label);
        return;
      }

      // Tentative de récupération explicite (§16, étape 2).
      retryTimer = setTimeout(() => {
        if (cancelled) return;
        readPosition().then(onSuccess).catch(onError);
      }, DELIVERY_CONFIG.location.clientRetryDelaySeconds * 1000);
    };

    const watchId = navigator.geolocation.watchPosition(onSuccess, onError, {
      enableHighAccuracy: true,
      timeout: 15000,
      maximumAge: 5000,
    });

    /*
     * Envoi périodique même sans déplacement (position « vivante »).
     *
     * Sondage sobre : RIEN n'est envoyé tant que l'onglet est masqué (une position
     * poussée depuis un onglet en arrière-plan n'a aucune valeur et coûte une
     * écriture en base), et un envoi a lieu dès le retour sur l'onglet.
     */
    const polling = startPolling(
      () => {
        if(cancelled||document.hidden)return;
        return readPosition().then(p=>cancelled?undefined:sendPosition(p)).catch(onError);
      },
      {
        intervalMs: 45000,
        runImmediately: false,
      },
    );

    return () => {
      cancelled = true;
      navigator.geolocation.clearWatch(watchId);
      if (retryTimer) clearTimeout(retryTimer);
      polling.stop();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [missionIds, sendPosition, declareUnavailable]);

  /** Rétablissement déclaré par le livreur (§16). */
  async function resumeTracking() {
    const target = activeMissionIds[0];
    if (!target) return;

    setBusy(true);
    setMessage("");
    try {
      const position = await readPosition();
      const result = await declareDriverLocation(target, {
        unavailable: false,
        lat: position.coords.latitude,
        lng: position.coords.longitude,
        accuracy: position.coords.accuracy ?? null,
      });

      if (!result.ok) {
        setPhase("warning");
        setMessage(result.error);
        return;
      }

      declaredRef.current = null;
      failuresRef.current = 0;
      positionsRef.current = position;
      setPhase("tracking");
      setMessage("Localisation rétablie : le suivi reprend.");
      setLastSentAt(new Date().toISOString());
      onChanged?.();
    } catch (error) {
      const code = (error as GeolocationPositionError | null)?.code;
      const label =
        typeof code === "number"
          ? GEO_ERROR_LABELS[code] ?? "Localisation indisponible."
          : "Localisation indisponible sur cet appareil.";
      setPhase("warning");
      setMessage(`Rétablissement impossible pour le moment. ${label}`);
    } finally {
      setBusy(false);
    }
  }

  if (activeMissionIds.length === 0) {
    return (
      <div className="bg-white rounded-2xl border border-gray-100 p-4 mb-4">
        <h2 className="text-sm font-bold text-gray-900 mb-1">Suivi de position</h2>
        <p className="text-xs text-gray-500">
          Aucune mission en cours : votre position n'est ni lue ni enregistrée.
        </p>
      </div>
    );
  }

  const styles: Record<TrackingPhase, string> = {
    idle: "border-gray-200 bg-white",
    tracking: "border-green-200 bg-green-50",
    warning: "border-amber-200 bg-amber-50",
    lost: "border-red-200 bg-red-50",
    unavailable: "border-red-300 bg-red-50",
  };

  return (
    <div className={`rounded-2xl border p-4 mb-4 ${styles[phase]}`}>
      <div className="flex items-start justify-between gap-3">
        <div>
          <h2 role="status" className="text-sm font-bold text-gray-900 mb-1">{phase==="tracking"?"GPS actif":message?"GPS à vérifier":"Recherche de position…"}</h2>
          <p hidden className="text-xs text-gray-700">
            La localisation est requise pendant une mission active. Elle sert au suivi de la
            livraison, est conservée {DELIVERY_CONFIG.location.retentionDays} jours puis purgée,
            et n'est partagée avec l'acheteur que sous forme arrondie.
          </p>
          {lastSentAt && (
            <p className="text-[11px] text-gray-500 mt-1">
              Dernière position transmise à {new Date(lastSentAt).toLocaleTimeString("fr-FR")}.
            </p>
          )}
          {message && <p className="text-xs font-semibold text-gray-800 mt-2">{message}</p>}
        </div>

        {phase!=="tracking"&&message&&<button
          type="button"
          onClick={resumeTracking}
          disabled={busy}
          className="shrink-0 text-xs font-bold px-3 py-2 rounded-lg bg-white border border-gray-200 text-gray-700 hover:bg-gray-50 disabled:opacity-50"
        >
          {busy ? "Vérification…" : "Résoudre"}
        </button>}
      </div>
    </div>
  );
}
