/**
 * IBXpress – Livraison : contrat du fournisseur cartographique (§4).
 *
 * Aucune implémentation n'est codée en dur dans l'application : les services
 * passent par `getMapsProvider()` (voir ./index.ts). Ajouter un fournisseur =
 * créer un adapter qui respecte cette interface.
 *
 * IMPORTANT : aucune clé d'API n'est exposée au navigateur. Les adapters sont
 * importés uniquement par du code serveur (Route Handlers, services).
 */

export interface GeoPoint {
  lat: number;
  lng: number;
}

export type GeocodePrecision = "rooftop" | "street" | "city" | "approximate" | "unknown";

export interface GeocodeResult {
  formattedAddress: string;
  lat: number;
  lng: number;
  precision: GeocodePrecision;
  provider: string;
}

/** Nature de l'estimation : itinéraire réel ou approximation géométrique. */
export type DistanceKind = "route" | "straight_line";

export interface RouteEstimate {
  distanceKm: number;
  durationMinutes: number;
  kind: DistanceKind;
  provider: string;
}

export interface MapsProvider {
  readonly name: string;
  /** false = aucune clé/service configuré : les méthodes renvoient null. */
  readonly configured: boolean;
  geocode(address: string, countryCode?: string | null): Promise<GeocodeResult | null>;
  reverseGeocode(point: GeoPoint): Promise<GeocodeResult | null>;
  estimateRoute(from: GeoPoint, to: GeoPoint): Promise<RouteEstimate | null>;
}

/** Résumé affichable (interface vendeur/admin) — jamais de clé. */
export interface MapsStatus {
  provider: string;
  configured: boolean;
  /** vrai si une estimation géométrique est utilisée faute de fournisseur. */
  usesStraightLineFallback: boolean;
  message: string;
}
