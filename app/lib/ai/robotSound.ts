"use client";

/**
 * IBXpress – IBX AI : le SON du robot (synthétisé, aucun fichier à charger).
 *
 * POURQUOI SYNTHÉTISER
 *   Charger un fichier audio pour un simple bip, c'est du poids, une requête de
 *   plus, et un droit d'auteur à surveiller. La Web Audio API fabrique le son
 *   localement : deux notes courtes, très douces (volume ~0,09), aucune stridence.
 *
 * RÈGLES RESPECTÉES
 *   * appelé UNIQUEMENT depuis un clic (les navigateurs bloquent le son autrement) ;
 *   * jamais d'exception : si l'audio est indisponible ou refusé, on renvoie `false`
 *     et il ne se passe rien — l'interface ne casse pas ;
 *   * coupable d'un simple clic : la préférence « son » est mémorisée localement.
 */

export type RobotSound = "wake" | "sleep";

/** Notes jouées, en clair et testables : fréquence (Hz), décalage, durée (ms). */
export const ROBOT_SOUND_TONES: Record<RobotSound, readonly { freq: number; atMs: number; durationMs: number }[]> = {
  // Réveil : deux notes qui montent (« bip-bip ! ») — l'attention, sans agressivité.
  wake: [
    { freq: 660, atMs: 0, durationMs: 90 },
    { freq: 990, atMs: 80, durationMs: 130 },
  ],
  // Mise en veille : deux notes qui descendent, plus discrètes encore.
  sleep: [
    { freq: 880, atMs: 0, durationMs: 80 },
    { freq: 520, atMs: 70, durationMs: 140 },
  ],
};

/**
 * Volume des notes. Il était à 0,09 (choix « bureau partagé ») : c'était trop
 * faible pour être entendu sur les haut-parleurs d'un ordinateur portable, et
 * incohérent avec le mobile. 0,35 reste doux, s'entend vraiment, et le bouton
 * « son » du robot permet de le couper — préférence mémorisée.
 */
export const ROBOT_SOUND_VOLUME = 0.35;

const STORAGE_KEY = "ibx_ai_robot_sound";

/** Une valeur absente vaut « son activé » ; seul un refus explicite le coupe. */
export function soundEnabledFrom(value: unknown): boolean {
  if (typeof value !== "string" || value.trim().length === 0) return true;
  const raw = value.trim().toLowerCase();
  return !["0", "false", "off", "no", "non", "disabled", "mute", "muet"].includes(raw);
}

export function readSoundEnabled(): boolean {
  if (typeof window === "undefined") return true;
  try {
    return soundEnabledFrom(window.localStorage.getItem(STORAGE_KEY));
  } catch {
    return true;
  }
}

export function setSoundEnabled(value: unknown): boolean {
  const enabled = typeof value === "boolean" ? value : soundEnabledFrom(value);
  if (typeof window !== "undefined") {
    try {
      window.localStorage.setItem(STORAGE_KEY, enabled ? "1" : "0");
    } catch {
      /* stockage refusé : la préférence reste valable pour la session en cours */
    }
  }
  return enabled;
}

/* ─────────────────────────────── Lecture du son ─────────────────────────────── */

let context: AudioContext | null = null;

/** Contexte audio partagé, créé au premier clic (jamais avant : politique navigateur). */
function audioContext(): AudioContext | null {
  if (typeof window === "undefined") return null;

  try {
    // `webkitAudioContext` : Safari ancien. Cast explicite, il n'est pas typé.
    const legacy = (window as unknown as { webkitAudioContext?: typeof AudioContext })
      .webkitAudioContext;
    const Ctor = window.AudioContext ?? legacy;
    if (typeof Ctor !== "function") return null;

    context = context ?? new Ctor();
    // Un contexte créé avant l'interaction peut rester suspendu : on le relance.
    if (context.state === "suspended") void context.resume();
    return context;
  } catch {
    return null;
  }
}

/**
 * Joue le son du robot. Renvoie `true` si quelque chose a réellement été joué —
 * `false` sinon (son coupé, audio indisponible). Aucune exception ne remonte.
 */
export function playRobotSound(kind: RobotSound): boolean {
  if (!readSoundEnabled()) return false;
  if (kind !== "wake" && kind !== "sleep") return false;

  const ctx = audioContext();
  if (!ctx) return false;

  try {
    for (const tone of ROBOT_SOUND_TONES[kind]) {
      const start = ctx.currentTime + tone.atMs / 1000;
      const end = start + tone.durationMs / 1000;

      const oscillator = ctx.createOscillator();
      const gain = ctx.createGain();

      // Onde « triangle » : plus chaude qu'une sinusoïde, sans dureté.
      oscillator.type = "triangle";
      oscillator.frequency.setValueAtTime(tone.freq, start);

      /*
       * Enveloppe : attaque très courte puis extinction douce. Sans elle, un son
       * commence et finit par un « clic » sec désagréable.
       */
      gain.gain.setValueAtTime(0.0001, start);
      gain.gain.exponentialRampToValueAtTime(ROBOT_SOUND_VOLUME, start + 0.012);
      gain.gain.exponentialRampToValueAtTime(0.0001, end);

      oscillator.connect(gain).connect(ctx.destination);
      oscillator.start(start);
      oscillator.stop(end + 0.02);
    }

    return true;
  } catch {
    return false;
  }
}
