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
 *  - Routes API (distance et durée d'itinéraire).
 *
 * Toute erreur renvoie `null` et est journalisée : aucune valeur inventée.
 */

import type {
  GeocodePrecision,
  GeocodeResult,
  GeoPoint,
  MapsProvider,
  RouteEstimate,
} from "./types";

const GEOCODE_URL = "https://maps.googleapis.com/maps/api/geocode/json";
const ROUTES_URL = "https://routes.googleapis.com/directions/v2:computeRoutes";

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
    if (!this.configured) return null;

    try {
      const response = await fetch(ROUTES_URL, {
        method: "POST",
        cache: "no-store",
        headers: {
          "Content-Type": "application/json",
          "X-Goog-Api-Key": this.apiKey,
          "X-Goog-FieldMask": "routes.duration,routes.distanceMeters",
        },
        body: JSON.stringify({
          origin: { location: { latLng: { latitude: from.lat, longitude: from.lng } } },
          destination: { location: { latLng: { latitude: to.lat, longitude: to.lng } } },
          travelMode: "DRIVE",
          routingPreference: "TRAFFIC_AWARE",
        }),
      });

      if (!response.ok) {
        console.error("[delivery-maps] routes HTTP", response.status);
        return null;
      }

      const payload = (await response.json()) as {
        routes?: Array<{ distanceMeters?: number; duration?: string }>;
      };

      const route = payload.routes?.[0];
      const meters = route?.distanceMeters;
      if (typeof meters !== "number") return null;

      const seconds = route?.duration ? Number(String(route.duration).replace("s", "")) : NaN;

      return {
        distanceKm: Math.round((meters / 1000) * 10) / 10,
        durationMinutes: Number.isFinite(seconds) ? Math.max(1, Math.round(seconds / 60)) : 0,
        kind: "route",
        provider: this.name,
      };
    } catch (error) {
      console.error("[delivery-maps] routes:", error instanceof Error ? error.message : error);
      return null;
    }
  }
}
