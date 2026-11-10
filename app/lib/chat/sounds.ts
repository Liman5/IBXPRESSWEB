"use client";

/**
 * IBXpress – Chat : SONS de conversation (web).
 *
 * Deux sons distincts, générés par l'API audio du navigateur (aucun fichier à
 * télécharger, aucun lecteur externe) :
 *   - ENVOI    : un « pop » court et discret ;
 *   - RÉCEPTION: deux notes montantes, plus audibles.
 *
 * Respecte le choix de l'utilisateur (`ibx_chat_sound` = « off ») et reste
 * silencieux si le navigateur n'a pas encore autorisé l'audio : jamais d'erreur
 * remontée à l'interface.
 */

export type ChatSoundKind = "send" | "receive";

const STORAGE_KEY = "ibx_chat_sound";

interface AudioWindow extends Window {
  webkitAudioContext?: typeof AudioContext;
}

let context: AudioContext | null = null;

function isEnabled(): boolean {
  if (typeof window === "undefined") return false;
  try {
    return window.localStorage.getItem(STORAGE_KEY) !== "off";
  } catch {
    return true;
  }
}

/** Coupe ou rétablit les sons du chat (choix conservé sur l'appareil). */
export function setChatSoundEnabled(enabled: boolean): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(STORAGE_KEY, enabled ? "on" : "off");
  } catch {
    /* stockage indisponible : on garde le comportement par défaut */
  }
}

export function isChatSoundEnabled(): boolean {
  return isEnabled();
}

function getContext(): AudioContext | null {
  if (typeof window === "undefined") return null;
  const Ctor = window.AudioContext ?? (window as AudioWindow).webkitAudioContext;
  if (!Ctor) return null;
  if (!context) context = new Ctor();
  return context;
}

function tone(
  ctx: AudioContext,
  options: { frequency: number; startAt: number; duration: number; gain: number; type: OscillatorType },
): void {
  const oscillator = ctx.createOscillator();
  const volume = ctx.createGain();

  oscillator.type = options.type;
  oscillator.frequency.value = options.frequency;

  /* Enveloppe douce : sans elle, un son carré « claque » désagréablement. */
  volume.gain.setValueAtTime(0.0001, ctx.currentTime + options.startAt);
  volume.gain.exponentialRampToValueAtTime(options.gain, ctx.currentTime + options.startAt + 0.012);
  volume.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + options.startAt + options.duration);

  oscillator.connect(volume);
  volume.connect(ctx.destination);

  oscillator.start(ctx.currentTime + options.startAt);
  oscillator.stop(ctx.currentTime + options.startAt + options.duration + 0.02);
}

/** Joue le son demandé. Ne lève jamais d'exception. */
export function playChatSound(kind: ChatSoundKind): void {
  if (!isEnabled()) return;

  try {
    const ctx = getContext();
    if (!ctx) return;
    /* Un onglet n'a le droit de sonner qu'après une interaction : on reprend. */
    if (ctx.state === "suspended") void ctx.resume();

    if (kind === "send") {
      tone(ctx, { frequency: 620, startAt: 0, duration: 0.09, gain: 0.06, type: "sine" });
      return;
    }

    tone(ctx, { frequency: 660, startAt: 0, duration: 0.12, gain: 0.09, type: "sine" });
    tone(ctx, { frequency: 880, startAt: 0.1, duration: 0.16, gain: 0.08, type: "sine" });
  } catch {
    /* audio indisponible : le chat continue sans son */
  }
}
