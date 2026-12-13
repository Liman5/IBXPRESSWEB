"use client";

import { useCallback, useEffect, useRef, useState } from "react";

/**
 * IBXpress – LECTEUR DE MESSAGE VOCAL (web).
 *
 * Trois exigences produit, chacune vérifiable :
 *   1. UN SEUL vocal à la fois — lancer une lecture coupe la précédente
 *      (registre de module : aucun lecteur concurrent, même entre deux bulles).
 *   2. Forme = RECTANGLE ARRONDI compact (pas une grosse pilule).
 *   3. Progression DÉPLAÇABLE : clic ou glisser sur la barre pour avancer/reculer.
 */

/** Lecteur actuellement audible (un seul à la fois). */
let activeStop = null;

function formatDuration(seconds) {
  const value = Math.max(0, Math.round(Number(seconds) || 0));
  return `${Math.floor(value / 60)}:${String(value % 60).padStart(2, "0")}`;
}

export default function ChatAudioPlayer({ url, mine = false, durationSeconds = null, waveform }) {
  const audioRef = useRef(null);
  const barRef = useRef(null);
  const draggingRef = useRef(false);

  const [playing, setPlaying] = useState(false);
  const [elapsed, setElapsed] = useState(0);
  const [total, setTotal] = useState(Number(durationSeconds) || 0);
  const [failed, setFailed] = useState(false);
  const [speed, setSpeed] = useState(1);
  const [attempt, setAttempt] = useState(0);

  /** Coupe ce lecteur (appelé aussi par les autres instances). */
  const stop = useCallback(() => {
    const element = audioRef.current;
    if (element) element.pause();
    setPlaying(false);
  }, []);

  useEffect(
    () => () => {
      if (activeStop === stop) activeStop = null;
    },
    [stop],
  );

  function toggle() {
    const element = audioRef.current;
    if (!element) return;

    if (element.paused) {
      element.playbackRate = speed;
      /* UN SEUL à la fois : on arrête le lecteur en cours avant de démarrer. */
      if (activeStop && activeStop !== stop) activeStop();
      activeStop = stop;
      void element.play().then(
        () => setPlaying(true),
        () => setFailed(true),
      );
      return;
    }

    element.pause();
    setPlaying(false);
    if (activeStop === stop) activeStop = null;
  }

  /** Position demandée par un clic / glisser sur la barre (0 → 1). */
  function seekTo(clientX) {
    const element = audioRef.current;
    const bar = barRef.current;
    if (!element || !bar) return;

    const rect = bar.getBoundingClientRect();
    const ratio = Math.min(1, Math.max(0, (clientX - rect.left) / Math.max(1, rect.width)));
    const duration = Number.isFinite(element.duration) && element.duration > 0 ? element.duration : 0;
    if (duration > 0) element.currentTime = ratio * duration;
    setElapsed(ratio * duration);
  }

  const ratio = total > 0 ? Math.min(1, Math.max(0, elapsed / total)) : 0;

  if (failed) {
    return (
      <div className="flex items-center gap-2 text-[11px] text-gray-500">
        <span className="material-icons text-base" aria-hidden="true">
          error_outline
        </span>
        Vocal indisponible
        <button type="button" className="underline" onClick={() => { setFailed(false); setPlaying(false); setAttempt(attempt + 1); }}>Réessayer</button>
      </div>
    );
  }

  return (
    <div className="flex w-[236px] max-w-full items-center gap-2.5">
      {/* eslint-disable-next-line jsx-a11y/media-has-caption */}
      <audio
        key={attempt}
        ref={audioRef}
        src={url}
        preload="metadata"
        onLoadedMetadata={(event) => {
          const duration = Number(event.currentTarget.duration);
          if (Number.isFinite(duration) && duration > 0) setTotal(duration);
        }}
        onTimeUpdate={(event) => setElapsed(event.currentTarget.currentTime)}
        onEnded={() => {
          setPlaying(false);
          setElapsed(0);
          if (activeStop === stop) activeStop = null;
        }}
        onError={() => setFailed(true)}
        className="hidden"
      />

      <button
        type="button"
        onClick={toggle}
        aria-label={playing ? "Mettre le vocal en pause" : "Écouter le vocal"}
        className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-full transition-colors ${
          mine ? "bg-white/25 text-white hover:bg-white/35" : "bg-[var(--chat-sent,#f97316)] text-white hover:bg-orange-600"
        }`}
      >
        <span className="material-icons text-lg" aria-hidden="true">
          {playing ? "pause" : "play_arrow"}
        </span>
      </button>

      <div className="min-w-0 flex-1">
        {/* Barre de progression DÉPLAÇABLE (clic + glisser). */}
        <div
          ref={barRef}
          role="slider"
          tabIndex={0}
          aria-label="Position du vocal"
          aria-valuemin={0}
          aria-valuemax={Math.round(total)}
          aria-valuenow={Math.round(elapsed)}
          onPointerDown={(event) => {
            draggingRef.current = true;
            event.currentTarget.setPointerCapture?.(event.pointerId);
            seekTo(event.clientX);
          }}
          onPointerMove={(event) => {
            if (draggingRef.current) seekTo(event.clientX);
          }}
          onPointerUp={() => {
            draggingRef.current = false;
          }}
          onPointerCancel={() => {
            draggingRef.current = false;
          }}
          onKeyDown={(event) => {
            const element = audioRef.current;
            if (!element) return;
            if (event.key === "ArrowRight") {
              element.currentTime = Math.min(element.duration || 0, element.currentTime + 5);
            }
            if (event.key === "ArrowLeft") {
              element.currentTime = Math.max(0, element.currentTime - 5);
            }
          }}
          className="relative h-4 cursor-pointer touch-none select-none"
        >
          {waveform?.length ? (
            <div aria-hidden="true" className="pointer-events-none absolute inset-0 flex items-center gap-px">
              {waveform.map((sample, index) => (
                <span key={index} className={`min-w-0 flex-1 rounded-full ${index / waveform.length < ratio ? "bg-current" : "bg-current opacity-35"}`} style={{ height: 2 + sample * 14 }} />
              ))}
            </div>
          ) : <>
          <span
            className={`absolute inset-x-0 top-1/2 h-1 -translate-y-1/2 rounded-full ${
              mine ? "bg-white/30" : "bg-gray-300"
            }`}
            aria-hidden="true"
          />
          <span
            className={`absolute left-0 top-1/2 h-1 -translate-y-1/2 rounded-full ${
              mine ? "bg-white" : "bg-[var(--chat-sent,#f97316)]"
            }`}
            style={{ width: `${ratio * 100}%` }}
            aria-hidden="true"
          />
          <span
            className={`absolute top-1/2 h-2.5 w-2.5 -translate-x-1/2 -translate-y-1/2 rounded-full shadow ${
              mine ? "bg-white" : "bg-[var(--chat-sent,#f97316)]"
            }`}
            style={{ left: `${ratio * 100}%` }}
            aria-hidden="true"
          />
          </>}
        </div>

        <div
          className={`mt-0.5 flex items-center justify-between text-[10px] tabular-nums ${
            mine ? "text-white/85" : "text-gray-500"
          }`}
        >
          <span>{formatDuration(elapsed)}</span>
          <span>{formatDuration(total)}</span>
        </div>
      </div>
      <button type="button" className="shrink-0 rounded-md px-1 text-xs font-semibold" aria-label="Changer la vitesse de lecture" onClick={() => {
        const next = speed === 1 ? 1.5 : speed === 1.5 ? 2 : 1;
        setSpeed(next);
        if (audioRef.current) audioRef.current.playbackRate = next;
      }}>{String(speed).replace(".", ",")}×</button>
    </div>
  );
}

