/**
 * IBXpress – Livraison : adapter Google Maps Platform (§4).
 *
 * SERVEUR UNIQUEMENT. La clé est lue dans `GOOGLE_MAPS_API_KEY` (variable
 * serveur, jamais `NEXT_PUBLIC_*`) : elle ne doit jamais atteindre le
 * navigateur. Si la clé est absente, `configured` vaut false et aucune requête
 * n'est émise — l'application ne prétend jamais qu'une intégration existe.
 *
 * Services utilisés (à activer dans le projet Google Cloud) :
 *  - Geocoding API (géocodage / géocodage inverse) ;
 *  - Routes API (distance et durée d'itinéraire) ;
 *  - Places API (legacy)  → suggestions d'adresse du WEB ;
 *  - Places API (New)     → suggestions d'adresse du MOBILE.
 *
 * Les deux Places sont des APIs DISTINCTES côté Google Cloud (voir
 * `./places.ts`) ; chacune est appelée par le serveur selon la plateforme.
 *
 * Toute erreur renvoie `null` et est journalisée : aucune valeur inventée.
 */

import {
  describePlacesFailure,
  parseLegacyPlaceDetails,
  parseLegacyPredictions,
  parsePlacesNewDetails,
  parsePlacesNewSuggestions,
  PLACES_MIN_QUERY_LENGTH,
} from "./places";
import type {
  PlaceDetails,
  PlacesPlatform,
  PlaceSuggestion,
} from "./places";
import type {
  GeocodePrecision,
  GeocodeResult,
  GeoPoint,
  MapsProvider,
  RouteEstimate,
  RoutePath,
} from "./types";

const GEOCODE_URL = "https://maps.googleapis.com/maps/api/geocode/json";
const ROUTES_URL = "https://routes.googleapis.com/directions/v2:computeRoutes";
const PLACES_AUTOCOMPLETE_LEGACY_URL = "https://maps.googleapis.com/maps/api/place/autocomplete/json";
const PLACES_DETAILS_LEGACY_URL = "https://maps.googleapis.com/maps/api/place/details/json";
const PLACES_AUTOCOMPLETE_NEW_URL = "https://places.googleapis.com/v1/places:autocomplete";
const PLACES_DETAILS_NEW_URL = "https://places.googleapis.com/v1/places";

function mapPrecision(value: unknown): GeocodePrecision {
  switch (value) {
    case "ROOFTOP":
      return "rooftop";
    case "RANGE_INTERPOLATED":
    case "GEOMETRIC_CENTER":
      return "street";
    case "APPROXIMATE":
      return "approximate";
    default:
      return "unknown";
  }
}

export class GoogleMapsProvider implements MapsProvider {
  readonly name = "google";

  readonly configured: boolean;

  private readonly apiKey: string;

  constructor(apiKey: string) {
    this.apiKey = apiKey;
    this.configured = apiKey.trim().length > 0;
  }

  async geocode(address: string, countryCode?: string | null): Promise<GeocodeResult | null> {
    if (!this.configured || address.trim().length === 0) return null;

    const url = new URL(GEOCODE_URL);
    url.searchParams.set("address", countryCode ? `${address}, ${countryCode}` : address);
    url.searchParams.set("language", "fr");
    url.searchParams.set("key", this.apiKey);

    try {
      const response = await fetch(url.toString(), { cache: "no-store" });
      if (!response.ok) {
        console.error("[delivery-maps] geocode HTTP", response.status);
        return null;
      }

      const payload = (await response.json()) as {
        status?: string;
        results?: Array<{
          formatted_address?: string;
          geometry?: { location?: { lat?: number; lng?: number }; location_type?: string };
        }>;
      };

      const first = payload.results?.[0];
      const lat = first?.geometry?.location?.lat;
      const lng = first?.geometry?.location?.lng;
      if (typeof lat !== "number" || typeof lng !== "number") return null;

      return {
        formattedAddress: first?.formatted_address ?? address,
        lat,
        lng,
        precision: mapPrecision(first?.geometry?.location_type),
        provider: this.name,
      };
    } catch (error) {
      console.error("[delivery-maps] geocode:", error instanceof Error ? error.message : error);
      return null;
    }
  }

  async reverseGeocode(point: GeoPoint): Promise<GeocodeResult | null> {
    if (!this.configured) return null;

    const url = new URL(GEOCODE_URL);
    url.searchParams.set("latlng", `${point.lat},${point.lng}`);
    url.searchParams.set("language", "fr");
    url.searchParams.set("key", this.apiKey);

    try {
      const response = await fetch(url.toString(), { cache: "no-store" });
      if (!response.ok) return null;

      const payload = (await response.json()) as {
        results?: Array<{
          formatted_address?: string;
          geometry?: { location_type?: string };
        }>;
      };

      const first = payload.results?.[0];
      if (!first?.formatted_address) return null;

      return {
        formattedAddress: first.formatted_address,
        lat: point.lat,
        lng: point.lng,
        precision: mapPrecision(first.geometry?.location_type),
        provider: this.name,
      };
    } catch (error) {
      console.error(
        "[delivery-maps] reverse geocode:",
        error instanceof Error ? error.message : error,
      );
      return null;
    }
  }

  async estimateRoute(from: GeoPoint, to: GeoPoint): Promise<RouteEstimate | null> {
    const path = await this.routePath(from, to);
    if (!path) return null;
    return {
      distanceKm: path.distanceKm,
      durationMinutes: path.durationMinutes,
      kind: "route",
      provider: path.provider,
    };
  }

  /**
   * Itinéraire routier AVEC tracé (Routes API).
   *
   * `X-Goog-FieldMask` reste volontairement minimal (distance, durée, tracé) :
   * aucune donnée facturée inutile n'est demandée, et le tracé permet de
   * dessiner la route côté interface sans exposer la clé côté client.
   */
  async routePath(from: GeoPoint, to: GeoPoint): Promise<RoutePath | null> {
    if (!this.configured) return null;

    try {
      const response = await fetch(ROUTES_URL, {
        method: "POST",
        cache: "no-store",
        headers: {
          "Content-Type": "application/json",
          "X-Goog-Api-Key": this.apiKey,
          "X-Goog-FieldMask":
            "routes.duration,routes.distanceMeters,routes.polyline.encodedPolyline",
        },
        body: JSON.stringify({
          origin: { location: { latLng: { latitude: from.lat, longitude: from.lng } } },
          destination: { location: { latLng: { latitude: to.lat, longitude: to.lng } } },
          travelMode: "DRIVE",
          routingPreference: "TRAFFIC_AWARE",
        }),
      });

      if (!response.ok) {
        console.error("[delivery-maps] route path HTTP", response.status);
        return null;
      }

      const payload = (await response.json()) as {
        routes?: Array<{
          distanceMeters?: number;
          duration?: string;
          polyline?: { encodedPolyline?: string };
        }>;
      };

      const route = payload.routes?.[0];
      const meters = route?.distanceMeters;
      if (typeof meters !== "number") return null;

      const seconds = route?.duration ? Number(String(route.duration).replace("s", "")) : NaN;
      const polyline = route?.polyline?.encodedPolyline;

      return {
        encodedPolyline: typeof polyline === "string" ? polyline : "",
        distanceKm: Math.round((meters / 1000) * 10) / 10,
        durationMinutes: Number.isFinite(seconds) ? Math.max(1, Math.round(seconds / 60)) : 0,
        provider: this.name,
      };
    } catch (error) {
      console.error("[delivery-maps] route path:", error instanceof Error ? error.message : error);
      return null;
    }
  }

  /**
   * Suggestions d'adresse pendant la saisie (§3).
   *
   * L'API dépend de la plateforme qui interroge IBXpress :
   *   - « mobile » → Places API (New) ;
   *   - « web »    → Places API (legacy).
   *
   * Renvoie `null` si Google refuse (API non activée, facturation absente,
   * quota, réseau) : l'appelant le signale et se replie sur ses propres
   * suggestions internes. Un tableau vide signifie « aucune correspondance ».
   */
  async suggestPlaces(
    query: string,
    countryCode: string | null,
    platform: PlacesPlatform,
  ): Promise<PlaceSuggestion[] | null> {
    if (!this.configured) return null;

    const trimmed = query.trim();
    if (trimmed.length < PLACES_MIN_QUERY_LENGTH) return [];

    return platform === "mobile"
      ? this.suggestPlacesNew(trimmed, countryCode)
      : this.suggestPlacesLegacy(trimmed, countryCode);
  }

  /** Places API (New) — utilisée par l'application mobile. */
  private async suggestPlacesNew(
    query: string,
    countryCode: string | null,
  ): Promise<PlaceSuggestion[] | null> {
    try {
      const response = await fetch(PLACES_AUTOCOMPLETE_NEW_URL, {
        method: "POST",
        cache: "no-store",
        headers: {
          "Content-Type": "application/json",
          "X-Goog-Api-Key": this.apiKey,
          "X-Goog-FieldMask":
            "suggestions.placePrediction.placeId,suggestions.placePrediction.text,suggestions.placePrediction.structuredFormat",
        },
        body: JSON.stringify({
          input: query,
          languageCode: "fr",
          ...(countryCode ? { includedRegionCodes: [countryCode.toLowerCase()] } : {}),
        }),
      });

      const payload = await response.json().catch(() => null);

      if (!response.ok) {
        console.error(
          "[delivery-maps] places (new) autocomplete:",
          describePlacesFailure(payload, response.status),
        );
        return null;
      }

      return parsePlacesNewSuggestions(payload);
    } catch (error) {
      console.error(
        "[delivery-maps] places (new) autocomplete:",
        error instanceof Error ? error.message : error,
      );
      return null;
    }
  }

  /** Places API (legacy) — utilisée par le site web. */
  private async suggestPlacesLegacy(
    query: string,
    countryCode: string | null,
  ): Promise<PlaceSuggestion[] | null> {
    try {
      const url = new URL(PLACES_AUTOCOMPLETE_LEGACY_URL);
      url.searchParams.set("input", query);
      url.searchParams.set("language", "fr");
      if (countryCode) url.searchParams.set("components", `country:${countryCode.toLowerCase()}`);
      url.searchParams.set("key", this.apiKey);

      const response = await fetch(url, { cache: "no-store" });
      const payload = await response.json().catch(() => null);

      if (!response.ok) {
        console.error(
          "[delivery-maps] places (legacy) autocomplete:",
          describePlacesFailure(payload, response.status),
        );
        return null;
      }

      // L'API legacy répond toujours HTTP 200 : le refus est dans `status`.
      const status = (payload as { status?: string } | null)?.status;
      if (typeof status === "string" && status !== "OK" && status !== "ZERO_RESULTS") {
        console.error(
          "[delivery-maps] places (legacy) autocomplete:",
          describePlacesFailure(payload, response.status),
        );
        return null;
      }

      return parseLegacyPredictions(payload);
    } catch (error) {
      console.error(
        "[delivery-maps] places (legacy) autocomplete:",
        error instanceof Error ? error.message : error,
      );
      return null;
    }
  }

  /** Détails d'un lieu choisi : coordonnées exactes + adresse décomposée. */
  async placeDetails(placeId: string, platform: PlacesPlatform): Promise<PlaceDetails | null> {
    if (!this.configured || placeId.trim().length === 0) return null;

    return platform === "mobile"
      ? this.placeDetailsNew(placeId.trim())
      : this.placeDetailsLegacy(placeId.trim());
  }

  private async placeDetailsNew(placeId: string): Promise<PlaceDetails | null> {
    try {
      const url = new URL(`${PLACES_DETAILS_NEW_URL}/${encodeURIComponent(placeId)}`);
      url.searchParams.set("languageCode", "fr");

      const response = await fetch(url, {
        cache: "no-store",
        headers: {
          "X-Goog-Api-Key": this.apiKey,
          "X-Goog-FieldMask": "id,formattedAddress,location,addressComponents",
        },
      });

      const payload = await response.json().catch(() => null);

      if (!response.ok) {
        console.error(
          "[delivery-maps] places (new) details:",
          describePlacesFailure(payload, response.status),
        );
        return null;
      }

      return parsePlacesNewDetails(payload);
    } catch (error) {
      console.error(
        "[delivery-maps] places (new) details:",
        error instanceof Error ? error.message : error,
      );
      return null;
    }
  }

  private async placeDetailsLegacy(placeId: string): Promise<PlaceDetails | null> {
    try {
      const url = new URL(PLACES_DETAILS_LEGACY_URL);
      url.searchParams.set("place_id", placeId);
      url.searchParams.set("language", "fr");
      url.searchParams.set("fields", "formatted_address,geometry,address_components");
      url.searchParams.set("key", this.apiKey);

      const response = await fetch(url, { cache: "no-store" });
      const payload = await response.json().catch(() => null);

      if (!response.ok) {
        console.error(
          "[delivery-maps] places (legacy) details:",
          describePlacesFailure(payload, response.status),
        );
        return null;
      }

      const details = parseLegacyPlaceDetails(payload);
      if (!details) {
        console.error(
          "[delivery-maps] places (legacy) details:",
          describePlacesFailure(payload, response.status),
        );
      }
      return details;
    } catch (error) {
      console.error(
        "[delivery-maps] places (legacy) details:",
        error instanceof Error ? error.message : error,
      );
      return null;
    }
  }
}
