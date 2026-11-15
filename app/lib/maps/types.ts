/**
 * IBXpress – Cartes : contrat d'API partagé web / mobile (module PUR).
 *
 * Le web et le mobile consomment EXACTEMENT les mêmes types : un seul endroit à
 * faire évoluer. Aucun de ces objets ne contient de clé ni d'URL de fournisseur.
 */

export interface GeoPoint {
  lat: number;
  lng: number;
}

export interface RouteResult {
  provider: "osm" | "google";
  profile: string;
  distanceKm: number;
  durationMin: number;
  /** Tracé déjà décodé, dans l'ordre du trajet. */
  points: GeoPoint[];
  /** `true` = servi depuis le cache (aucune requête facturée). */
  cached: boolean;
  /** Étape calculée quand l'appelant l'a précisée (`pickup` / `dropoff`). */
  leg?: "pickup" | "dropoff";
}

export interface GeocodeResult {
  label: string;
  lat: number;
  lng: number;
  confidence: number | null;
}

export interface AutocompleteSuggestion {
  label: string;
  lat: number | null;
  lng: number | null;
  confidence: number | null;
}

/** Erreurs stables, traduites côté interface (jamais un code brut affiché). */
export const MAP_ERRORS = {
  NOT_CONFIGURED: "not_configured",
  UNAUTHORIZED: "unauthorized",
  FORBIDDEN: "forbidden",
  QUOTA: "quota",
  NOT_FOUND: "not_found",
  BAD_INPUT: "bad_input",
  UPSTREAM: "upstream",
  TIMEOUT: "timeout",
} as const;

export type MapErrorCode = (typeof MAP_ERRORS)[keyof typeof MAP_ERRORS];

export interface MapErrorBody {
  error: string;
  code: MapErrorCode;
  /** Message actionnable pour l'utilisateur (jamais la clé, jamais l'URL interne). */
  message: string;
  retryAfterSeconds?: number;
}
