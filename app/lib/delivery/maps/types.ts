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

import type { PlaceDetails, PlacesPlatform, PlaceSuggestion } from "./places";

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

/**
 * Itinéraire routier AVEC tracé (polyligne encodée Google).
 *
 * Le tracé sert uniquement à dessiner la route sur une carte côté interface :
 * il est calculé par le serveur (Routes API) et transmis par l'API IBXpress.
 * Aucune clé Google n'est jamais exposée au navigateur ni au mobile.
 */
export interface RoutePath {
  /** Polyligne encodée (format Google) — chaîne vide si le fournisseur n'en renvoie pas. */
  encodedPolyline: string;
  distanceKm: number;
  durationMinutes: number;
  provider: string;
}

/**
 * Itinéraire PRÊT POUR L'AFFICHAGE : tracé déjà décodé en points.
 *
 * Produit par le serveur puis transmis par l'API IBXpress au Web et au mobile.
 * Aucune clé Google n'est jamais nécessaire pour dessiner ce tracé.
 */
export interface RouteWithGeometry extends RoutePath {
  /** Points du tracé (premier = départ, dernier = arrivée). */
  points: GeoPoint[];
}

export interface MapsProvider {
  readonly name: string;
  /** false = aucune clé/service configuré : les méthodes renvoient null. */
  readonly configured: boolean;
  geocode(address: string, countryCode?: string | null): Promise<GeocodeResult | null>;
  reverseGeocode(point: GeoPoint): Promise<GeocodeResult | null>;
  estimateRoute(from: GeoPoint, to: GeoPoint): Promise<RouteEstimate | null>;
  /**
   * Facultatif : tous les fournisseurs ne renvoient pas de tracé. Les appels
   * doivent tester `provider.routePath?.(…)` — jamais supposer sa présence.
   */
  routePath?(from: GeoPoint, to: GeoPoint): Promise<RoutePath | null>;
  /**
   * Facultatif : suggestions d'adresse pendant la saisie (Google Places).
   *
   * `platform` CHOISIT L'API Google : « web » → Places API (legacy),
   * « mobile » → Places API (New). Renvoie `null` si le service refuse ou
   * n'est pas configuré (l'appelant bascule alors sur les suggestions internes),
   * et un tableau vide quand la recherche ne donne simplement rien.
   */
  suggestPlaces?(
    query: string,
    countryCode: string | null,
    platform: PlacesPlatform,
  ): Promise<PlaceSuggestion[] | null>;
  /** Facultatif : détails d'un lieu choisi (coordonnées + adresse décomposée). */
  placeDetails?(placeId: string, platform: PlacesPlatform): Promise<PlaceDetails | null>;
}

/** Résumé affichable (interface vendeur/admin) — jamais de clé. */
export interface MapsStatus {
  provider: string;
  configured: boolean;
  /** vrai si une estimation géométrique est utilisée faute de fournisseur. */
  usesStraightLineFallback: boolean;
  message: string;
}
