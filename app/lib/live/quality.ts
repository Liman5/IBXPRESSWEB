/**
 * IBXpress – Qualité vidéo du live (Phase 6).
 *
 * RÈGLES
 *  - le plafond est décidé par le SERVEUR (`LIVE_MAX_VIDEO_HEIGHT`) : un client
 *    ne peut pas diffuser plus haut que ce que l'infrastructure accepte ;
 *  - 1080p est le maximum PAR DÉFAUT (réalité réseau : 3G / data limitée) ;
 *  - 2K et 4K ne sont jamais proposés par défaut : ils apparaissent seulement si
 *    le serveur autorise explicitement une hauteur supérieure, et un avertissement
 *    data/batterie est affiché au vendeur.
 *
 * Ce module est PUR (aucun accès réseau) : il est testé unitairement.
 */

export const LIVE_QUALITY_STEPS = [360, 720, 1080, 1440, 2160] as const;

export type LiveQualityHeight = (typeof LIVE_QUALITY_STEPS)[number];
export type LiveQuality = "360p" | "720p" | "1080p" | "1440p" | "2160p";

export const DEFAULT_MAX_VIDEO_HEIGHT = 1080;
export const LIVE_MAX_HEIGHT_CEILING = 2160;
export const LIVE_MAX_HEIGHT_FLOOR = 360;

/** Hauteur maximale autorisée, bornée (valeur d'environnement ou saisie libre). */
export function clampMaxVideoHeight(raw: unknown): number {
  if (raw === null || raw === undefined || raw === "") return DEFAULT_MAX_VIDEO_HEIGHT;

  const value = Number(raw);
  if (!Number.isFinite(value)) return DEFAULT_MAX_VIDEO_HEIGHT;
  const rounded = Math.trunc(value);
  if (rounded < LIVE_MAX_HEIGHT_FLOOR) return LIVE_MAX_HEIGHT_FLOOR;
  if (rounded > LIVE_MAX_HEIGHT_CEILING) return LIVE_MAX_HEIGHT_CEILING;
  return rounded;
}

/** Étiquette lisible d'une hauteur (« 1080 » → « 1080p »). */
export function qualityLabel(height: number): LiveQuality {
  return `${Math.trunc(height)}p` as LiveQuality;
}

/** Qualités réellement proposables pour un plafond donné. */
export function availableQualities(maxHeight: number): LiveQuality[] {
  const ceiling = clampMaxVideoHeight(maxHeight);
  return LIVE_QUALITY_STEPS.filter((height) => height <= ceiling).map((height) =>
    qualityLabel(height),
  );
}

/** Ramène une qualité demandée dans ce que le serveur autorise. */
export function clampQuality(label: string, maxHeight: number): LiveQuality {
  const allowed = availableQualities(maxHeight);
  if (allowed.includes(label as LiveQuality)) return label as LiveQuality;
  return allowed[allowed.length - 1] ?? "360p";
}

/** Hauteur de capture correspondant à une qualité. */
export function qualityResolution(label: string): { width: number; height: number; frameRate: number } {
  switch (label) {
    case "2160p":
      return { width: 3840, height: 2160, frameRate: 30 };
    case "1440p":
      return { width: 2560, height: 1440, frameRate: 30 };
    case "1080p":
      return { width: 1920, height: 1080, frameRate: 30 };
    case "720p":
      return { width: 1280, height: 720, frameRate: 30 };
    default:
      return { width: 640, height: 360, frameRate: 24 };
  }
}

/**
 * Avertissement à afficher au vendeur pour les qualités lourdes.
 * `null` pour 360/720/1080 (pas de conseil nécessaire).
 */
export function qualityAdvisory(label: string): string | null {
  if (label === "2160p") {
    return "4K : très gourmand en data et en batterie. À réserver à un Wi-Fi stable et à un téléphone branché.";
  }
  if (label === "1440p") {
    return "2K : consomme beaucoup de data. Vérifiez votre connexion avant de l'activer.";
  }
  return null;
}
