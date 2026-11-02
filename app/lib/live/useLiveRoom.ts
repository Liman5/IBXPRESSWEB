"use client";

/**
 * IBXpress – Live shopping : connexion LiveKit côté navigateur.
 *
 * Ce hook ne contient AUCUNE decision d'autorisation : il recoit un jeton deja
 * signe par le serveur (diffuseur ou spectateur) et se contente de connecter la
 * salle, d'afficher les pistes et d'envoyer les commandes camera/micro.
 *
 * `livekit-client` est importe DYNAMIQUEMENT : la bibliotheque utilise les API
 * du navigateur (WebRTC) et ne doit jamais etre evaluee pendant le rendu
 * serveur de Next.js.
 */

import { useCallback, useEffect, useRef, useState } from "react";
import type { Room } from "livekit-client";

import { friendlyMediaError, parseLiveEvent, shouldFallbackToPolling, groupJoinNotice, sanitizeAvatarUrl, type LiveEvent } from "./policy";
import { qualityResolution } from "./quality";

export { friendlyMediaError };

export type LiveQuality = "360p" | "720p" | "1080p" | "1440p" | "2160p";
export type LiveConnectionStatus =
  | "idle"
  | "connecting"
  | "connected"
  | "reconnecting"
  | "disconnected"
  | "ended";

export interface UseLiveRoomOptions {
  liveId: string | null;
  token: string | null;
  url: string | null;
  role: "publisher" | "viewer";
  identity: string | null;
  /** Evenement serveur (produit vedette, chat, fin de live). */
  onEvent?: (event: LiveEvent) => void;
  /**
   * Rendu de la video distante :
   *  - "contain" (defaut) : l'image entiere reste visible (studio, format 16/9) ;
   *  - "cover" : la video remplit l'ecran, comme sur TikTok (page spectateur).
   *
   * Lu par une reference : changer la valeur ne reconnecte JAMAIS la salle.
   */
  videoFit?: "contain" | "cover";
}

export interface LiveAudienceMember {
  identity: string;
  /** Identifiant de compte (null pour un invité : impossible à bloquer par id). */
  userId: string | null;
  name: string;
  avatarUrl: string | null;
  /** false = la personne a choisi de ne pas apparaître (compteur seulement). */
  visible: boolean;
}

/**
 * Applique la qualité choisie par le SPECTATEUR aux vidéos distantes.
 * "auto" = HIGH : le moteur (adaptiveStream + simulcast) ajuste ensuite selon
 * le réseau et la taille d'affichage. Sinon on force la couche demandée.
 */
function applyRemoteQuality(
  room: Room,
  label: "auto" | "360p" | "720p" | "1080p",
  LK: typeof import("livekit-client"),
): void {
  const desired =
    label === "360p"
      ? LK.VideoQuality.LOW
      : label === "720p"
        ? LK.VideoQuality.MEDIUM
        : LK.VideoQuality.HIGH;

  for (const participant of room.remoteParticipants.values()) {
    for (const publication of participant.trackPublications.values()) {
      const candidate = publication as unknown as {
        kind?: string;
        setVideoQuality?: (quality: number) => void;
      };
      if (candidate.kind !== LK.Track.Kind.Video) continue;
      if (typeof candidate.setVideoQuality !== "function") continue;
      try {
        candidate.setVideoQuality(desired);
      } catch {
        /* publication déjà fermée : rien à faire */
      }
    }
  }
}

export function useLiveRoom(options: UseLiveRoomOptions) {
  const { liveId, token, url, role, identity, onEvent, videoFit = "contain" } = options;

  const roomRef = useRef<Room | null>(null);
  const localVideoRef = useRef<HTMLVideoElement | null>(null);
  const remoteContainerRef = useRef<HTMLDivElement | null>(null);

  const [status, setStatus] = useState<LiveConnectionStatus>("idle");
  const [error, setError] = useState<string | null>(null);
  const [micEnabled, setMicEnabled] = useState(false);
  const [cameraEnabled, setCameraEnabled] = useState(false);
  const [facing, setFacing] = useState<"user" | "environment">("user");
  const [quality, setQuality] = useState<LiveQuality>("720p");
  /**
   * Qualité CHOISIE PAR LE SPECTATEUR (Phase 6) : "auto" laisse le moteur
   * s'adapter (adaptiveStream + simulcast) ; 360/720/1080 forcent une couche.
   */
  const [viewerQuality, setViewerQualityState] = useState<"auto" | "360p" | "720p" | "1080p">(
    "auto",
  );
  const [viewerCount, setViewerCount] = useState(0);
  /** Spectateurs connectés (nom/photo déjà filtrés par la préférence). */
  const [audience, setAudience] = useState<LiveAudienceMember[]>([]);
  /** Message d'arrivée groupé, effacé automatiquement. */
  const [joinNotice, setJoinNotice] = useState("");
  const [audioBlocked, setAudioBlocked] = useState(false);
  /** Qualité réseau LiveKit (excellent / good / poor / lost) du participant local. */
  const [connectionQuality, setConnectionQuality] = useState("unknown");

  // La reference au callback evite de reconnecter la salle a chaque rendu.
  const onEventRef = useRef(onEvent);
  useEffect(() => {
    onEventRef.current = onEvent;
  }, [onEvent]);

  /* Minuteurs des messages d'arrivée : nettoyés à la déconnexion. */
  const joinWindowRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const joinClearRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  /*
   * Le mode de rendu de la video (« cover » plein ecran) est aussi lu par
   * reference : il ne fait pas partie des dependances de l'effet de connexion,
   * sinon changer un simple reglage visuel deconnecterait la salle.
   */
  const videoFitRef = useRef(videoFit);
  const viewerQualityRef = useRef<"auto" | "360p" | "720p" | "1080p">("auto");
  useEffect(() => {
    videoFitRef.current = videoFit;
  }, [videoFit]);

  const attachLocalPreview = useCallback(async () => {
    try {
      const LK = await import("livekit-client");
      const element = localVideoRef.current;
      const room = roomRef.current;
      if (!element || !room) return;

      const publication = room.localParticipant.getTrackPublication(LK.Track.Source.Camera);
      publication?.videoTrack?.attach(element);
    } catch {
      /* apercu indisponible : la diffusion continue */
    }
  }, []);

  useEffect(() => {
    if (!liveId || !token || !url) {
      setStatus("idle");
      return;
    }

    let cancelled = false;
    let room: Room | null = null;

    /**
     * Recalcule le public : compteur EXACT + membres affichables.
     *
     * Le compteur inclut les personnes qui ont choisi de ne pas apparaître ; le
     * nom et la photo, eux, ne sont lus que si `showInLive === true`. Aucune
     * métadonnée inattendue ne doit faire planter la salle.
     */
    const refreshAudience = (instance: Room): LiveAudienceMember[] => {
      const members: LiveAudienceMember[] = [];
      let count = role === "viewer" ? 1 : 0;

      instance.remoteParticipants.forEach((participant) => {
        let metadata: Record<string, unknown> = {};
        try {
          metadata = JSON.parse(participant.metadata || "{}") as Record<string, unknown>;
        } catch {
          /* métadonnées inattendues : ce participant n'est pas affichable */
          return;
        }
        if (metadata.role !== "viewer") return;

        count += 1;
        const name =
          typeof metadata.displayName === "string" ? metadata.displayName.trim().slice(0, 40) : "";
        const visible = metadata.showInLive === true && name.length > 0;

        members.push({
          identity: participant.identity,
          userId: participant.identity.startsWith("user:")
            ? participant.identity.slice(5)
            : null,
          name: visible ? name : "",
          avatarUrl: visible ? sanitizeAvatarUrl(metadata.avatarUrl) : null,
          visible,
        });
      });

      setViewerCount(count);
      setAudience(members);
      return members;
    };

    /* Arrivées : buffer de 2 s pour grouper, puis effacement après 3,5 s. */
    let joinNames: string[] = [];

    const queueJoin = (name: string) => {
      if (!name) return;
      joinNames.push(name);
      if (joinWindowRef.current) return;

      joinWindowRef.current = setTimeout(() => {
        const names = joinNames;
        joinNames = [];
        joinWindowRef.current = null;

        const notice = groupJoinNotice(names);
        if (!notice) return;

        setJoinNotice(notice);
        if (joinClearRef.current) clearTimeout(joinClearRef.current);
        joinClearRef.current = setTimeout(() => setJoinNotice(""), 3500);
      }, 2000);
    };

    (async () => {
      setStatus("connecting");
      setError(null);

      try {
        const LK = await import("livekit-client");
        if (cancelled) return;

        room = new LK.Room({
          adaptiveStream: true,
          dynacast: true,
          // 360p par defaut : la realite reseau au Togo (3G / data limitee).
          videoCaptureDefaults: { resolution: LK.VideoPresets.h720.resolution },
          publishDefaults: {
            simulcast: true,
            videoSimulcastLayers: [LK.VideoPresets.h180, LK.VideoPresets.h360],
            videoCodec: "vp8",
            dtx: true,
            red: true,
          },
          audioCaptureDefaults: {
            echoCancellation: true,
            noiseSuppression: true,
            autoGainControl: true,
          },
        });
        roomRef.current = room;

        room.on(LK.RoomEvent.TrackSubscribed, (track) => {
          const container = remoteContainerRef.current;
          if (!container) return;
          const element = track.attach();
          element.setAttribute("playsinline", "true");
          if (track.kind === LK.Track.Kind.Video) {
            (element as HTMLVideoElement).style.width = "100%";
            (element as HTMLVideoElement).style.height = "100%";
            (element as HTMLVideoElement).style.objectFit = videoFitRef.current;
          } else {
            element.style.display = "none";
          }
          container.appendChild(element);
          applyRemoteQuality(room as Room, viewerQualityRef.current, LK);
        });

        room.on(LK.RoomEvent.TrackUnsubscribed, (track) => {
          for (const element of track.detach()) element.remove();
        });

        room.on(LK.RoomEvent.ParticipantConnected, (participant) => {
          try {
            const metadata = JSON.parse(participant.metadata || "{}") as Record<string, unknown>;
            if (
              metadata.role === "viewer" &&
              metadata.showInLive === true &&
              typeof metadata.displayName === "string"
            ) {
              queueJoin(metadata.displayName);
            }
          } catch {
            /* métadonnées inattendues : aucune annonce */
          }
          refreshAudience(room as Room);
        });
        room.on(LK.RoomEvent.ParticipantDisconnected, () => refreshAudience(room as Room));

        /*
         * SANTÉ DU CANAL DE DONNÉES
         * LiveKit n'expose pas d'événement « data channel cassé ». On utilise le
         * signal le plus fiable disponible : la qualité réseau du participant
         * local (`poor`/`lost`) et l'état de connexion. C'est SEULEMENT dans ces
         * cas que l'interface active le sondage HTTP de repli.
         */
        room.on(LK.RoomEvent.ConnectionQualityChanged, (quality, participant) => {
          if (participant.identity === room?.localParticipant.identity) {
            setConnectionQuality(String(quality));
          }
        });

        room.on(LK.RoomEvent.DataReceived, (payload, _participant, _kind, topic) => {
          if (topic && topic !== "ibx-live") return;
          const event = parseLiveEvent(new TextDecoder().decode(payload));
          if (!event) return;

          if (event.type === "kicked") {
            if (event.userId && identity && `user:${event.userId}` === identity) {
              setError("Le vendeur vous a retiré de ce live.");
              setStatus("ended");
              void room?.disconnect();
            }
            return;
          }
          if (event.type === "ended") setStatus("ended");
          onEventRef.current?.(event);
        });

        room.on(LK.RoomEvent.Reconnecting, () => setStatus("reconnecting"));
        room.on(LK.RoomEvent.Reconnected, () => setStatus("connected"));
        room.on(LK.RoomEvent.Disconnected, () => {
          setStatus((current) => (current === "ended" ? "ended" : "disconnected"));
        });
        room.on(LK.RoomEvent.AudioPlaybackStatusChanged, () => {
          setAudioBlocked(!room?.canPlaybackAudio);
        });

        await room.connect(url, token, { autoSubscribe: true });
        if (cancelled) {
          await room.disconnect();
          return;
        }

        setStatus("connected");
        setAudioBlocked(!room.canPlaybackAudio);
        refreshAudience(room);

        if (role === "publisher") {
          await room.localParticipant.setCameraEnabled(true, {
            resolution: LK.VideoPresets.h360.resolution,
          });
          await room.localParticipant.setMicrophoneEnabled(true);
          setCameraEnabled(true);
          setMicEnabled(true);
          await attachLocalPreview();
        }
      } catch (connectionError) {
        if (cancelled) return;
        setError(friendlyMediaError(connectionError));
        setStatus("disconnected");
      }
    })();

    return () => {
      cancelled = true;
      if (joinWindowRef.current) clearTimeout(joinWindowRef.current);
      if (joinClearRef.current) clearTimeout(joinClearRef.current);
      joinWindowRef.current = null;
      joinClearRef.current = null;
      setJoinNotice("");
      setAudience([]);
      const current = roomRef.current;
      roomRef.current = null;
      if (current) void current.disconnect();
      const container = remoteContainerRef.current;
      if (container) container.replaceChildren();
      const preview = localVideoRef.current;
      if (preview) preview.srcObject = null;
    };
    // `identity` accompagne le jeton : inutile de reconnecter pour un renommage.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [liveId, token, url, role, attachLocalPreview]);

  /* ───────────────────────── Commandes vendeur ─────────────────────────── */

  const toggleMic = useCallback(async () => {
    const room = roomRef.current;
    if (!room) return;
    const next = !room.localParticipant.isMicrophoneEnabled;
    try {
      await room.localParticipant.setMicrophoneEnabled(next);
      setMicEnabled(next);
    } catch (mediaError) {
      setError(friendlyMediaError(mediaError));
    }
  }, []);

  const cameraOptions = useCallback(
    (nextQuality: LiveQuality, mode: "user" | "environment") => ({
      facingMode: mode,
      resolution: qualityResolution(nextQuality),
    }),
    [],
  );

  const toggleCamera = useCallback(async () => {
    const room = roomRef.current;
    if (!room) return;
    const next = !room.localParticipant.isCameraEnabled;
    try {
      await room.localParticipant.setCameraEnabled(next, cameraOptions(quality, facing));
      setCameraEnabled(next);
      if (next) await attachLocalPreview();
    } catch (mediaError) {
      setError(friendlyMediaError(mediaError));
    }
  }, [quality, facing, cameraOptions, attachLocalPreview]);

  /** Bascule camera avant / arriere (telephone). */
  const switchCamera = useCallback(async () => {
    const room = roomRef.current;
    if (!room) return;
    const next = facing === "user" ? "environment" : "user";
    try {
      await room.localParticipant.setCameraEnabled(false);
      await room.localParticipant.setCameraEnabled(true, cameraOptions(quality, next));
      setFacing(next);
      setCameraEnabled(true);
      await attachLocalPreview();
    } catch (mediaError) {
      setError(friendlyMediaError(mediaError));
    }
  }, [facing, quality, cameraOptions, attachLocalPreview]);

  /**
   * Change la qualite envoyee : 360p et 720p economisent la data, 1080p montre
   * les details (texture d'un tissu, etiquette d'un produit).
   */
  const setVideoQuality = useCallback(
    async (next: LiveQuality) => {
      const room = roomRef.current;
      setQuality(next);
      if (!room || !room.localParticipant.isCameraEnabled) return;
      try {
        await room.localParticipant.setCameraEnabled(false);
        await room.localParticipant.setCameraEnabled(true, cameraOptions(next, facing));
        await attachLocalPreview();
      } catch (mediaError) {
        setError(friendlyMediaError(mediaError));
      }
    },
    [facing, cameraOptions, attachLocalPreview],
  );

  /** Reprise du son apres une politique d'autoplay du navigateur. */
  const resumeAudio = useCallback(async () => {
    const room = roomRef.current;
    if (!room) return;
    try {
      await room.startAudio();
      setAudioBlocked(!room.canPlaybackAudio);
    } catch {
      /* le navigateur exige encore un geste : le bouton reste visible */
    }
  }, []);

  const disconnect = useCallback(async () => {
    const room = roomRef.current;
    if (!room) return;
    try {
      await room.disconnect();
    } catch {
      /* deja deconnecte */
    }
    setStatus("disconnected");
  }, []);

  /**
   * Le canal de données LiveKit est-il assez fiable pour NE PAS sonder l'API ?
   *
   * - pas connecté / en reconnexion → le temps réel ne peut pas arriver ;
   * - réseau « poor » ou « lost » → les messages de données peuvent être perdus.
   *
   * Dans tous les autres cas, AUCUN sondage périodique n'est lancé : le temps
   * réel suffit, et la data de l'acheteur est préservée.
   */
  /** Choix du spectateur : "auto" ou une couche forcée (360/720/1080). */
  const setViewerQuality = useCallback(
    async (next: "auto" | "360p" | "720p" | "1080p") => {
      setViewerQualityState(next);
      viewerQualityRef.current = next;
      const room = roomRef.current;
      if (!room) return;
      const LK = await import("livekit-client");
      applyRemoteQuality(room, next, LK);
    },
    [],
  );

  const fallbackPolling = shouldFallbackToPolling(status, connectionQuality);

  return {
    // references DOM a poser dans l'interface
    localVideoRef,
    remoteContainerRef,
    // etat
    status,
    error,
    micEnabled,
    cameraEnabled,
    facing,
    quality,
    /** Qualité choisie par le spectateur (auto par défaut). */
    viewerQuality,
    viewerCount,
    /** Spectateurs connectés (nom/photo filtrés par la préférence). */
    audience,
    /** Message d'arrivée groupé, à afficher au-dessus du chat. */
    joinNotice,
    audioBlocked,
    connectionQuality,
    /** true = le repli HTTP (8 s) doit tourner. */
    fallbackPolling,
    // commandes
    toggleMic,
    toggleCamera,
    switchCamera,
    setVideoQuality,
    setViewerQuality,
    resumeAudio,
    disconnect,
    setError,
  };
}



