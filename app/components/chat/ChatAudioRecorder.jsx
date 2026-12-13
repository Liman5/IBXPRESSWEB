"use client";

/**
 * IBXpress – Enregistreur de MESSAGE VOCAL (web).
 *
 * Il REMPLACE la zone de saisie (pas une fenêtre) : durée, onde, annuler,
 * terminer, puis écouter / envoyer.
 *
 * COMPRESSION : Opus (ou AAC selon le navigateur) à 48 kbit/s mono. Le fichier
 * reste en mémoire jusqu'à l'envoi, puis part dans R2 ; rien n'est conservé
 * côté serveur.
 *
 * LIMITES : 120 s (arrêt automatique), 10 Mo (contrôle serveur).
 */

import { useCallback, useEffect, useRef, useState } from "react";

import { playChatSound } from "../../lib/chat/sounds";

import { DEFAULT_AUDIO_MAX_SECONDS, parseAudioMaxSeconds } from "../../lib/chat/audioLimits";
import { summarizeWaveform } from "../../lib/chat/waveform";

const BAR_COUNT = 40;

/** Type retenu par le navigateur (Opus en priorité : meilleur rapport taille/voix). */
function pickMimeType() {
  if (typeof MediaRecorder === "undefined") return "";
  const candidates = ["audio/webm;codecs=opus", "audio/webm", "audio/mp4", "audio/ogg"];
  return candidates.find((type) => MediaRecorder.isTypeSupported(type)) ?? "";
}

function format(seconds) {
  const value = Math.max(0, Math.round(seconds));
  return `${Math.floor(value / 60)}:${String(value % 60).padStart(2, "0")}`;
}

export default function ChatAudioRecorder({ visible, onClose, onSend }) {
  const [maximum, setMaximum] = useState(DEFAULT_AUDIO_MAX_SECONDS);
  const maximumRef = useRef(DEFAULT_AUDIO_MAX_SECONDS);
  const samplesRef = useRef([]);
  const captureId = useRef(0);
  const [paused, setPaused] = useState(false);
  const [error, setError] = useState("");
  const [seconds, setSeconds] = useState(0);
  const [levels, setLevels] = useState([]);
  const [recorded, setRecorded] = useState(null);
  const [playing, setPlaying] = useState(false);
  const [uploading, setUploading] = useState(false);

  const recorderRef = useRef(null);
  const streamRef = useRef(null);
  const chunksRef = useRef([]);
  const audioContextRef = useRef(null);
  const frameRef = useRef(0);
  const startedAtRef = useRef(0);
  const pauseStartedRef = useRef(0);
  const elapsed = useCallback(() => ((pauseStartedRef.current || Date.now()) - startedAtRef.current) / 1000, []);

  useEffect(() => {
    const controller = new AbortController();
    fetch("/api/chat/config", { signal: controller.signal })
      .then((response) => response.ok ? response.json() : null)
      .then((config) => { if (config) {
        maximumRef.current = parseAudioMaxSeconds(config.audioMaxSeconds);
        setMaximum(maximumRef.current);
      } })
      .catch(() => {});
    return () => controller.abort();
  }, []);

  function togglePause() {
    const recorder = recorderRef.current;
    if (recorder?.state === "recording") {
      recorder.pause();
      pauseStartedRef.current = Date.now();
      setPaused(true);
    } else if (recorder?.state === "paused") {
      recorder.resume();
      startedAtRef.current += Date.now() - pauseStartedRef.current;
      pauseStartedRef.current = 0;
      setPaused(false);
    }
  }
  const timerRef = useRef(null);
  const previewUrlRef = useRef(null);
  const audioRef = useRef(null);

  const cleanupCapture = useCallback(() => {
    if (frameRef.current) cancelAnimationFrame(frameRef.current);
    frameRef.current = 0;
    if (timerRef.current) clearInterval(timerRef.current);
    timerRef.current = null;

    try {
      audioContextRef.current?.close();
    } catch {
      /* déjà fermé */
    }
    audioContextRef.current = null;

    streamRef.current?.getTracks().forEach((track) => track.stop());
    streamRef.current = null;
  }, []);

  const stop = useCallback(() => {
    const recorder = recorderRef.current;
    if (!recorder || recorder.state === "inactive") return;
    try {
      recorder.stop();
    } catch {
      /* déjà arrêté */
    }
    playChatSound("send");
  }, []);

  const start = useCallback(async () => {
    const id = ++captureId.current;
    setError("");
    setRecorded(null);
    setLevels([]);
    samplesRef.current = [];
    setSeconds(0);
    setPaused(false);
    pauseStartedRef.current = 0;

    if (typeof navigator === "undefined" || !navigator.mediaDevices?.getUserMedia) {
      setError("Ce navigateur ne permet pas l'enregistrement audio.");
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          channelCount: 1,
          echoCancellation: true,
          noiseSuppression: true,
          /* Priorité à la voix : le gain est ajusté automatiquement pour que la
             personne reste audible même loin du micro, sans saturer. */
          autoGainControl: true,
        },
      });
      if (captureId.current !== id) {
        stream.getTracks().forEach((track) => track.stop());
        return;
      }
      streamRef.current = stream;

      const mimeType = pickMimeType();
      const recorder = new MediaRecorder(stream, {
        ...(mimeType ? { mimeType } : {}),
        audioBitsPerSecond: 48000,
      });
      recorderRef.current = recorder;
      chunksRef.current = [];

      recorder.ondataavailable = (event) => {
        if (event.data && event.data.size > 0) chunksRef.current.push(event.data);
      };

      recorder.onstop = () => {
        if (captureId.current !== id) return;
        /* Type SANS paramètres (`audio/webm;codecs=opus` → `audio/webm`) :
           c'est ce que la liste blanche du serveur accepte, et ce qui est stocké. */
        const rawType = mimeType || chunksRef.current[0]?.type || "audio/webm";
        const type = rawType.split(";")[0];
        const blob = new Blob(chunksRef.current, { type });
        const extension = type.includes("mp4") ? "m4a" : type.includes("ogg") ? "ogg" : "webm";
        const file = new File([blob], `vocal.${extension}`, { type });
        const duration = Math.max(1, Math.round(elapsed()));

        previewUrlRef.current = URL.createObjectURL(blob);
        const waveform = summarizeWaveform(samplesRef.current);
        setLevels(waveform);
        setRecorded({ file, duration, waveform, url: previewUrlRef.current });
        cleanupCapture();
      };

      recorder.start(250);
      startedAtRef.current = Date.now();
      playChatSound("receive");

      timerRef.current = setInterval(() => {
        const activeSeconds = elapsed();
        setSeconds(Math.min(maximumRef.current, Math.floor(activeSeconds)));
        if (activeSeconds >= maximumRef.current) stop();
      }, 100);

      /* Onde : niveau réel du micro, 20 mesures par seconde. */
      const AudioCtor = window.AudioContext ?? window.webkitAudioContext;
      if (AudioCtor) {
        const context = new AudioCtor();
        audioContextRef.current = context;
        const analyser = context.createAnalyser();
        analyser.fftSize = 512;
        context.createMediaStreamSource(stream).connect(analyser);
        const buffer = new Uint8Array(analyser.frequencyBinCount);

        let lastSample = 0;
        const tick = (now) => {
          frameRef.current = requestAnimationFrame(tick);
          if (recorder.state !== "recording" || now - lastSample < 50) return;
          lastSample = now;
          analyser.getByteTimeDomainData(buffer);
          let peak = 0;
          for (let index = 0; index < buffer.length; index += 1) {
            peak = Math.max(peak, Math.abs(buffer[index] - 128) / 128);
          }
          samplesRef.current.push(peak);
          setLevels((current) => [...current.slice(-(BAR_COUNT - 1)), Math.max(0.06, peak)]);
        };
        frameRef.current = requestAnimationFrame(tick);
      }
    } catch {
      if (captureId.current !== id) return;
      setError("Micro refusé. Autorisez l'accès au microphone puis réessayez.");
      cleanupCapture();
    }
  }, [cleanupCapture, elapsed, stop]);

  useEffect(() => {
    if (!visible) return undefined;
    const timer = setTimeout(() => {
      void start();
    }, 120);
    return () => {
      clearTimeout(timer);
      captureId.current += 1;
      cleanupCapture();
      if (previewUrlRef.current) URL.revokeObjectURL(previewUrlRef.current);
      previewUrlRef.current = null;
    };
  }, [visible, start, cleanupCapture]);

  /* Fermeture : on libère micro, minuteurs et aperçu local. */
  useEffect(() => {
    if (visible) return undefined;
    cleanupCapture();
    if (previewUrlRef.current) URL.revokeObjectURL(previewUrlRef.current);
    previewUrlRef.current = null;
    setRecorded(null);
    setLevels([]);
    setSeconds(0);
    setPlaying(false);
    return undefined;
  }, [visible, cleanupCapture]);

  if (!visible) return null;

  const togglePlayback = () => {
    const element = audioRef.current;
    if (!element || !recorded) return;
    if (playing) {
      element.pause();
      setPlaying(false);
      return;
    }
    void element.play().then(() => setPlaying(true), () => setError("Préécoute indisponible."));
  };

  const send = () => {
    if (!recorded || uploading) return;
    setUploading(true);
    setError("");
    void onSend(recorded.file, recorded.duration, recorded.waveform)
      .then(() => {
        setRecorded(null);
        onClose();
      })
      .catch((caught) => {
        setError(caught instanceof Error ? caught.message : "Envoi impossible.");
      })
      .finally(() => setUploading(false));
  };

  return (
    <div className="mx-3 mb-2 rounded-xl border border-gray-100 bg-white px-3 py-2">
      {error && (
        <p className="py-1 text-xs text-red-600" role="alert">
          {error}
        </p>
      )}
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={onClose}
            className="text-gray-400 hover:text-red-600"
            aria-label="Annuler l'enregistrement"
          >
            <span className="material-icons text-xl" aria-hidden="true">
              close
            </span>
          </button>

          <div className="min-w-0 flex-1">
            <div className="flex h-8 items-center gap-[2px]">
              {(levels.length > 0 ? levels : Array.from({ length: BAR_COUNT }, () => 0.06)).map(
                (level, index) => (
                  <span
                    key={`wave-${index}`}
                    className="w-[3px] rounded-full bg-[var(--chat-sent,#f97316)]"
                    style={{ height: `${4 + level * 26}px` }}
                  />
                ),
              )}
            </div>
            <p className="text-[10px] text-gray-500">
              {format(recorded?.duration ?? seconds)} {recorded ? "· prêt" : "/ " + format(maximum)}
              {!recorded && (paused ? " · en pause" : maximum - seconds <= 10 ? " · limite proche" : "")}
            </p>
            {!recorded && <progress className="block h-1 w-full [accent-color:var(--chat-sent,#f97316)]" value={seconds} max={maximum} aria-label="Durée enregistrée" />}
          </div>

          {recorded ? (
            <>
              {/* eslint-disable-next-line jsx-a11y/media-has-caption */}
              <audio ref={audioRef} src={recorded.url} onEnded={() => setPlaying(false)} className="hidden" />
              <button
                type="button"
                onClick={togglePlayback}
                className="text-[var(--chat-sent,#f97316)]"
                aria-label="Écouter avant d'envoyer"
              >
                <span className="material-icons text-2xl" aria-hidden="true">
                  {playing ? "pause" : "play_arrow"}
                </span>
              </button>
              <button
                type="button"
                onClick={send}
                disabled={uploading}
                className="flex h-10 w-10 items-center justify-center rounded-full bg-orange-500 text-white disabled:opacity-60"
                aria-label="Envoyer le message vocal"
              >
                <span className="material-icons text-lg" aria-hidden="true">
                  {uploading ? "hourglass_top" : "send"}
                </span>
              </button>
            </>
          ) : (
            <>
            <button type="button" onClick={togglePause} aria-label={paused ? "Reprendre" : "Mettre en pause"} className="text-[var(--chat-sent,#f97316)]">
              <span className="material-icons" aria-hidden="true">{paused ? "play_arrow" : "pause"}</span>
            </button>
            <button
              type="button"
              onClick={stop}
              className="flex h-10 w-10 items-center justify-center rounded-full bg-orange-500 text-white"
              aria-label="Terminer l'enregistrement"
            >
              <span className="material-icons text-lg" aria-hidden="true">
                stop
              </span>
            </button>
            </>
          )}
        </div>
    </div>
  );
}
