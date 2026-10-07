/**
 * IBXpress – Livraison : chargement de **Maps JavaScript API** dans le navigateur
 * (§3, §4, §10, §13).
 *
 * Rôle unique : rendre disponible `google.maps.Map/Marker/Polyline` pour dessiner
 * une carte sur le site.
 *
 * ⚠️ CE FICHIER EST LE SEUL POINT QUI CONTACTE GOOGLE DEPUIS LE NAVIGATEUR, et il
 * n'y a volontairement **aucun appel facturé** ici :
 *   - le tracé des routes vient du serveur IBXpress (Routes API, clé serveur) ;
 *   - ce module ne charge ni Directions, ni Distance Matrix, ni Places.
 *
 * Il n'importe AUCUN module serveur (`maps/index.ts`, `googleMapsProvider.ts`) :
 * une clé serveur ne doit jamais pouvoir se retrouver dans le bundle.
 *
 * Clé utilisée : `NEXT_PUBLIC_GOOGLE_MAPS_API_KEY` — la clé **Web** (« Maps
 * Platform web API Key »), restreinte aux sites Web autorisés. La clé Android et
 * la clé iOS du mobile ne sont jamais utilisées ici (§10).
 *
 * Robustesse (§14) : toute défaillance (clé absente, quota, réseau, restriction
 * de domaine) produit un motif LISIBLE et **jamais une exception bloquante** :
 * l'appelant continue d'afficher les adresses et les distances sans carte.
 */

/** Motif d'indisponibilité de la carte, exploitable par l'interface. */
export type MapsBrowserFailure = "missing_key" | "load_error" | "timeout";

/**
 * Sous-ensemble de l'API dont l'interface a besoin. Typé localement : aucun
 * paquet `@types/google.maps` n'est installé et on ne veut pas d'une dépendance
 * supplémentaire dans le bundle.
 */
export interface MapsBrowserLatLng {
  lat: number;
  lng: number;
}

export interface MapsBrowserBounds {
  extend(point: MapsBrowserLatLng): void;
}

export interface MapsBrowserMap {
  fitBounds(
    bounds: MapsBrowserBounds,
    padding?: number | { top: number; right: number; bottom: number; left: number },
  ): void;
  setCenter(point: MapsBrowserLatLng): void;
  setZoom(zoom: number): void;
}

export interface MapsBrowserMarker {
  setPosition(point: MapsBrowserLatLng): void;
  setMap(map: MapsBrowserMap | null): void;
  addListener(event: string, handler: () => void): void;
}

export interface MapsBrowserPolyline {
  setPath(path: MapsBrowserLatLng[]): void;
  setMap(map: MapsBrowserMap | null): void;
}

export interface MapsBrowserNamespace {
  maps: {
    Map: new (element: HTMLElement, options: Record<string, unknown>) => MapsBrowserMap;
    Marker: new (options: Record<string, unknown>) => MapsBrowserMarker;
    Polyline: new (options: Record<string, unknown>) => MapsBrowserPolyline;
    LatLngBounds: new () => MapsBrowserBounds;
    Size: new (width: number, height: number) => unknown;
    Point: new (x: number, y: number) => unknown;
  };
}

/** Erreur porteuse d'un motif affichable (jamais un message technique brut). */
export class MapsBrowserUnavailableError extends Error {
  readonly reason: MapsBrowserFailure;

  constructor(reason: MapsBrowserFailure, message: string) {
    super(message);
    this.name = "MapsBrowserUnavailableError";
    this.reason = reason;
  }
}

const SCRIPT_ID = "ibxpress-google-maps-js";

/** Clé **Web** (publique par nature : elle est déjà dans le bundle du site). */
export function getBrowserMapsApiKey(): string {
  const raw = process.env.NEXT_PUBLIC_GOOGLE_MAPS_API_KEY;
  return typeof raw === "string" ? raw.trim() : "";
}

export function hasBrowserMapsApiKey(): boolean {
  return getBrowserMapsApiKey().length > 0;
}

/** Message français, identique côté Web et mobile, pour un motif donné. */
export function describeBrowserMapsFailure(reason: MapsBrowserFailure): string {
  switch (reason) {
    case "missing_key":
      return (
        "Carte indisponible : la clé Google Maps Web n'est pas configurée sur ce site " +
        "(NEXT_PUBLIC_GOOGLE_MAPS_API_KEY). Les adresses et les distances restent affichées."
      );
    case "timeout":
      return (
        "Google Maps n'a pas répondu à temps : la carte n'a pas pu être chargée. " +
        "La livraison reste utilisable — adresses, distances et statuts sont disponibles."
      );
    default:
      return (
        "Carte indisponible (Google Maps n'a pas pu être chargé : clé, restriction de domaine, " +
        "quota ou réseau). Les adresses et les distances restent affichées."
      );
  }
}

/** Chargement partagé : un seul `<script>` pour toute la session du navigateur. */
let pending: Promise<MapsBrowserNamespace> | null = null;

function currentNamespace(): MapsBrowserNamespace | null {
  const namespace = (window as unknown as { google?: MapsBrowserNamespace }).google;
  return namespace?.maps?.Map ? namespace : null;
}

function waitForNamespace(timeoutMs: number): Promise<MapsBrowserNamespace> {
  return new Promise((resolve, reject) => {
    const startedAt = Date.now();
    const tick = () => {
      const namespace = currentNamespace();
      if (namespace) {
        resolve(namespace);
        return;
      }
      if (Date.now() - startedAt >= timeoutMs) {
        reject(new MapsBrowserUnavailableError("timeout", describeBrowserMapsFailure("timeout")));
        return;
      }
      window.setTimeout(tick, 120);
    };
    tick();
  });
}

/**
 * Charge Maps JavaScript API et renvoie l'espace de noms `google.maps`.
 *
 * @throws MapsBrowserUnavailableError (motif lisible) — à intercepter : une carte
 *         en panne ne doit jamais bloquer un écran de livraison.
 */
export function loadGoogleMapsBrowser(): Promise<MapsBrowserNamespace> {
  if (typeof window === "undefined") {
    return Promise.reject(
      new MapsBrowserUnavailableError(
        "load_error",
        "La carte ne peut être chargée que dans un navigateur.",
      ),
    );
  }

  const existing = currentNamespace();
  if (existing) return Promise.resolve(existing);

  if (pending) return pending;

  const key = getBrowserMapsApiKey();
  if (!key) {
    return Promise.reject(
      new MapsBrowserUnavailableError("missing_key", describeBrowserMapsFailure("missing_key")),
    );
  }

  pending = new Promise<MapsBrowserNamespace>((resolve, reject) => {
    const fail = (reason: MapsBrowserFailure) => {
      pending = null;
      reject(new MapsBrowserUnavailableError(reason, describeBrowserMapsFailure(reason)));
    };

    // Relance propre : un script précédent en échec ne doit pas bloquer l'écran.
    document.getElementById(SCRIPT_ID)?.remove();

    const script = document.createElement("script");
    script.id = SCRIPT_ID;
    script.async = true;
    script.defer = true;
    // `v=weekly` = version stable. Aucune bibliothèque supplémentaire n'est
    // demandée : jamais `libraries=places` (Places n'est pas nécessaire ici).
    script.src =
      "https://maps.googleapis.com/maps/api/js" +
      `?key=${encodeURIComponent(key)}&v=weekly&language=fr&region=TG`;
    script.onload = () => {
      void waitForNamespace(8000).then(resolve, () => fail("load_error"));
    };
    script.onerror = () => fail("load_error");
    document.head.appendChild(script);
  });

  return pending;
}

/**
 * Charge la carte sans jamais lever d'exception.
 *
 * @returns l'espace de noms, ou `ok: false` avec le motif exact à afficher.
 */
export async function tryLoadGoogleMapsBrowser(): Promise<
  | { ok: true; namespace: MapsBrowserNamespace }
  | { ok: false; reason: MapsBrowserFailure; message: string }
> {
  try {
    const namespace = await loadGoogleMapsBrowser();
    return { ok: true, namespace };
  } catch (error) {
    if (error instanceof MapsBrowserUnavailableError) {
      return { ok: false, reason: error.reason, message: error.message };
    }
    return { ok: false, reason: "load_error", message: describeBrowserMapsFailure("load_error") };
  }
}
