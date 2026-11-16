/**
 * IBXpress – Cartes : configuration (module PUR, aucune I/O).
 *
 * SOURCE UNIQUE de la configuration cartographique, côté serveur.
 * La clé ORS est lue ici et n'est JAMAIS journalisée ni renvoyée au client.
 *
 * BASCULE FOURNISSEUR (`MAP_PROVIDER`) :
 *   * `osm`    (défaut) → OpenRouteService + tuiles OpenFreeMap. AUCUN appel Google.
 *   * `google`          → l'ancien code Google reste utilisable (non supprimé).
 *
 * Les anciennes variables (`DELIVERY_MAPS_PROVIDER`, `GOOGLE_MAPS_API_KEY`) restent
 * lues pour la compatibilité : si `MAP_PROVIDER` est absent, on retombe sur elles.
 */

export type MapProviderId = "osm" | "google" | "none";

export interface MapsRuntimeConfig {
  provider: MapProviderId;
  ors: {
    configured: boolean;
    /** Jamais exposée : sert uniquement aux en-têtes côté serveur. */
    apiKey: string;
    baseUrl: string;
    profile: string;
    timeoutMs: number;
    /** Quotas du plan gratuit — lus une fois, affichés dans les logs. */
    directionsPerMinute: number;
    directionsPerDay: number;
    geocodePerMinute: number;
    geocodePerDay: number;
  };
  cache: {
    routeTtlHours: number;
    geocodeTtlDays: number;
    /** Précision d'arrondi des coordonnées servant de clé (≈ 100 m à 4 décimales). */
    coordinateDecimals: number;
  };
  recompute: {
    /** Écart au tracé (mètres) au-delà duquel on recalcule. */
    deviationMeters: number;
    /** Délai minimum entre deux recalculs (secondes). */
    minIntervalSeconds: number;
  };
  style: {
    url: string;
    attribution: string;
  };
}

function read(name: string): string {
  const value = process.env[name];
  return typeof value === "string" ? value.trim() : "";
}

function readInt(name: string, fallback: number, min: number, max: number): number {
  const raw = read(name);
  /*
   * BUG corrigé : une variable DÉFINIE MAIS VIDE (ex. `ORS_DIRECTIONS_PER_DAY=`
   * copiée depuis .env.example dans Vercel) donnait `Number("") = 0`, donc la
   * limite tombait au minimum (1) et le quota était refusé après un seul appel.
   * Une valeur vide ou non numérique vaut désormais « non définie ».
   */
  if (raw === "") return fallback;
  const parsed = Number(raw);
  if (!Number.isFinite(parsed)) return fallback;
  return Math.min(Math.max(Math.trunc(parsed), min), max);
}

/**
 * OSM est le DÉFAUT et la seule valeur qui compte : `MAP_PROVIDER` est la seule
 * variable qui décide. Les anciennes variables (`DELIVERY_MAPS_PROVIDER`) sont
 * volontairement IGNORÉES : sinon une configuration Google oubliée réactiverait
 * silencieusement Google, ce qui contredit la règle « osm par défaut ».
 */
export function resolveProviderId(): MapProviderId {
  const explicit = read("MAP_PROVIDER").toLowerCase();
  if (explicit === "google") return "google";
  if (explicit === "none") return "none";
  return "osm";
}

export function getMapsConfig(): MapsRuntimeConfig {
  const provider = resolveProviderId();
  const apiKey = read("ORS_API_KEY");

  return {
    provider,
    ors: {
      configured: apiKey.length > 0,
      apiKey,
      /* api.openrouteservice.org est l'ancien hôte : HeiGIT recommande api.heigit.org. */
      baseUrl: read("ORS_BASE_URL") || "https://api.heigit.org",
      profile: read("ORS_PROFILE") || "driving-car",
      timeoutMs: readInt("ORS_TIMEOUT_MS", 8000, 1000, 20000),
      directionsPerMinute: readInt("ORS_DIRECTIONS_PER_MINUTE", 40, 1, 2000),
      directionsPerDay: readInt("ORS_DIRECTIONS_PER_DAY", 2000, 1, 100000),
      geocodePerMinute: readInt("ORS_GEOCODE_PER_MINUTE", 100, 1, 5000),
      geocodePerDay: readInt("ORS_GEOCODE_PER_DAY", 3000, 1, 100000),
    },
    cache: {
      routeTtlHours: readInt("MAP_ROUTE_TTL_HOURS", 24, 1, 24 * 30),
      geocodeTtlDays: readInt("MAP_GEOCODE_TTL_DAYS", 30, 1, 365),
      coordinateDecimals: readInt("MAP_KEY_DECIMALS", 5, 3, 6),
    },
    recompute: {
      deviationMeters: readInt("MAP_DEVIATION_METERS", 150, 20, 5000),
      minIntervalSeconds: readInt("MAP_RECOMPUTE_MIN_SECONDS", 60, 10, 3600),
    },
    style: {
      /* OpenFreeMap : gratuit, sans clé, usage commercial autorisé, attribution OSM. */
      url: read("NEXT_PUBLIC_MAP_STYLE_URL") || "https://tiles.openfreemap.org/styles/liberty",
      attribution:
        read("NEXT_PUBLIC_MAP_ATTRIBUTION") ||
        "OpenFreeMap © OpenMapTiles · Données © OpenStreetMap",
    },
  };
}

/** Statut public (jamais de clé, jamais d'URL interne). */
export function describeMapsConfig(config: MapsRuntimeConfig = getMapsConfig()): {
  provider: MapProviderId;
  routeEngine: "ors" | "google" | "none";
  geocoder: "ors" | "google" | "none";
  styleUrl: string;
  attribution: string;
} {
  const routeEngine =
    config.provider === "osm" ? (config.ors.configured ? "ors" : "none")
      : config.provider === "google" ? "google"
        : "none";

  return {
    provider: config.provider,
    routeEngine,
    geocoder: routeEngine,
    styleUrl: config.style.url,
    attribution: config.style.attribution,
  };
}
