"use client";
import { arrival, shouldReroute, distance } from "../../lib/delivery/networkView";

/**
 * IBXpress – Livraison : carte de suivi d'une expédition (§4, §16, §18).
 *
 * PRINCIPE (phases 6 & 13) : l'itinéraire est calculé par le SERVEUR (Routes API)
 * puis transmis DÉJÀ DÉCODÉ par `GET /api/delivery/missions/{id}/route`. Cette
 * carte ne détient donc AUCUNE clé serveur et n'appelle jamais Google pour un
 * calcul : elle affiche des points déjà reçus.
 *
 * La clé navigateur (`NEXT_PUBLIC_GOOGLE_MAPS_API_KEY`, Maps JavaScript API) sert
 * uniquement à dessiner la carte, avec `libraries=` vide : aucune bibliothèque
 * Places / Directions n'est chargée (donc aucun coût supplémentaire).
 *
 * ROBUSTESSE (§14) : sans clé, en cas d'erreur Google, de quota atteint ou de
 * réseau indisponible, le composant affiche un repli TEXTUEL (adresses,
 * coordonnées, distance, lien d'itinéraire Google Maps gratuit) et ne bloque
 * jamais le suivi de l'expédition.
 */

import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import { deliveryApiFetch } from "../../lib/delivery/clientApi";
import type { MissionRouteResponse, MissionRouteView } from "../../lib/delivery/apiTypes";
import { hasBrowserMapsApiKey, tryLoadGoogleMapsBrowser } from "../../lib/delivery/maps/browserClient";
import type {
  MapsBrowserMap,
  MapsBrowserMarker,
  MapsBrowserNamespace,
  MapsBrowserPolyline,
} from "../../lib/delivery/maps/browserClient";
import MapLibreMissionMap from "./MapLibreMissionMap";
import { mapLinkLabel, resolveMapLink, type MapLinkAudience } from "../../lib/maps/deepLink";

/* ─────────── Types minimaux de l'API Maps JavaScript ───────────
 * Ils vivent dans `lib/delivery/maps/browserClient.ts` : c'est **le seul** module
 * qui charge Maps JavaScript API côté navigateur (aucune copie locale, donc une
 * seule clé Web et un seul `<script>` par session).
 */

/** Épingle SVG simple, sans dépendance à un sprite Google. */
function pinIcon(color: string): string {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="28" height="40" viewBox="0 0 28 40"><path d="M14 0C6.3 0 0 6.3 0 14c0 10.5 14 26 14 26s14-15.5 14-26C28 6.3 21.7 0 14 0z" fill="${color}"/><circle cx="14" cy="14" r="5.5" fill="#FFFFFF"/></svg>`;
  return `data:image/svg+xml;charset=UTF-8,${encodeURIComponent(svg)}`;
}

const MARKER_COLORS = {
  pickup: "#F97316",
  dropoff: "#16A34A",
  driver: "#2563EB",
} as const;

const MARKER_LABELS = {
  pickup: "Vendeur (collecte)",
  dropoff: "Client (livraison)",
  driver: "Livreur",
} as const;

type MarkerRole = keyof typeof MARKER_COLORS;

interface MapMarker {
  role: MarkerRole;
  lat: number;
  lng: number;
  label: string;
}

/** Marqueurs réellement affichables : coordonnées connues uniquement. */
function buildMarkers(view: MissionRouteView): MapMarker[] {
  const markers: MapMarker[] = [];

  if (view.pickup.lat !== null && view.pickup.lng !== null) {
    markers.push({
      role: "pickup",
      lat: view.pickup.lat,
      lng: view.pickup.lng,
      label: MARKER_LABELS.pickup,
    });
  }

  if (view.dropoff.lat !== null && view.dropoff.lng !== null) {
    markers.push({
      role: "dropoff",
      lat: view.dropoff.lat,
      lng: view.dropoff.lng,
      label: MARKER_LABELS.dropoff,
    });
  }

  if (view.driver) {
    markers.push({
      role: "driver",
      lat: view.driver.lat,
      lng: view.driver.lng,
      label: view.driver.coarsened
        ? `${MARKER_LABELS.driver} (position approximative)`
        : MARKER_LABELS.driver,
    });
  }

  return markers;
}

function formatSince(iso: string | null): string {
  if (!iso) return "";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  return date.toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" });
}

interface Props {
  missionId: string;
  /** Statut de l'expédition : détermine l'étape utile (vers le vendeur / le client). */
  status?: string;
  /** Force l'étape ; sinon elle est déduite du statut, comme sur le mobile. */
  leg?: "pickup" | "dropoff";
  className?: string;
}

export default function MissionMapPanel({ missionId, status = "", leg, className }: Props) {
  const panel = useRef<HTMLElement | null>(null);
  const [large, resize] = useState(false);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<MapsBrowserMap | null>(null);
  const namespaceRef = useRef<MapsBrowserNamespace | null>(null);
  const overlayRef = useRef<Array<MapsBrowserMarker | MapsBrowserPolyline>>([]);

  const snapshot = useRef<{ view: MissionRouteView; at: number } | null>(null);
  const request = useRef(0);
  const [view, setView] = useState<MissionRouteView | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [mapError, setMapError] = useState("");
  const [busy, setBusy] = useState(false);

  /*
   * MOTEUR DE DESSIN (`MAP_PROVIDER`), déclaré AVANT l'effet de création de la
   * carte : en mode `osm`, aucun script Google n'est chargé du tout.
   *   * `osm` (défaut) → MapLibre + tuiles OpenFreeMap, aucune clé.
   *   * `google` → ancien rendu Google Maps conservé.
   * Une réponse sans `engine` (ancienne version en cache) vaut `google`.
   */
  const engine = view?.maps.engine ?? "google";
  const useMapLibre = engine === "osm";

  // Tant que le colis n'est pas collecté, l'itinéraire utile mène au vendeur.
  const resolvedLeg = useMemo<"pickup" | "dropoff">(() => {
    if (leg) return leg;
    const collected = [
      "picked_up",
      "in_transit",
      "driver_arrived_delivery",
      "delivery_verification",
      "delivered",
    ];
    return collected.includes(status) ? "dropoff" : "pickup";
  }, [leg, status]);

  // Clé **Web** uniquement (§10) : lue par `browserClient`, jamais une clé serveur.
  const hasKey = hasBrowserMapsApiKey();

  /**
   * `withRoute=false` = rafraîchir les positions SANS recalculer d'itinéraire
   * (aucun appel Google facturé) : c'est ce qu'utilise le rafraîchissement auto.
   */
  const load = useCallback(
    async (withRoute: boolean) => {
      const seq = ++request.current;
      setError("");
      if (withRoute) setBusy(true);
      try {
        const result = await deliveryApiFetch<MissionRouteResponse>(
          `/api/delivery/missions/${missionId}/route?leg=${resolvedLeg}&route=${withRoute ? "1" : "0"}`,
        );
        if (seq !== request.current) return;
        if (!result.ok) {
          setError(result.error);
          return;
        }
        const next = result.data.route;
        if (withRoute) snapshot.current = { view: next, at: Date.now() };
        setView((prev) =>
          !withRoute && prev?.missionId === next.missionId && prev.status === next.status && (prev.route?.kind === "reference" || (next.driver && (next.tracking?.live ?? !next.tracking?.lost)))
            ? { ...next, route: prev.route, nextPoints: prev.nextPoints, courier: prev.courier }
            : next,
        );
      } finally {
        if (withRoute) setBusy(false);
        setLoading(false);
      }
    },
    [missionId, resolvedLeg],
  );

  useEffect(() => {
    void load(true);
  }, [load]);
  useEffect(() => {
    if (
      !view ||
      [
        "failed",
        "cancelled",
        "delivered",
        "returned_to_seller",
        "created",
        "waiting_for_driver",
      ].includes(view.status)
    )
      return;
    const timer = setInterval(() => {
      if (document.hidden || busy || !panel.current?.getClientRects().length) return;
      const prev = snapshot.current;
      void load(
        !prev ||
          (view.tracking?.live !== undefined && view.tracking.live !== prev.view.tracking?.live && Date.now() - prev.at >= 45000) ||
          shouldReroute(
            view.tracking?.live === false ? null : view.driver,
            prev.view.driver,
            prev.view.route?.points ?? [],
            Date.now() - prev.at,
          ),
      );
    }, 15000);
    return () => clearInterval(timer);
  }, [view, busy, load]);

  /** Position recalculée : uniquement quand l'utilisateur clique. */
  const [fitToken, setFitToken] = useState(0);

  // Positions des SEULS marqueurs connus (aucune coordonnée inventée).
  const markers = useMemo(() => (view ? buildMarkers(view) : []), [view]);

  /*
   * E-ROUTE — deux tracés possibles, VISUELLEMENT distincts :
   *   * itinéraire routier réel (Routes API) → trait plein ;
   *   * repli « à vol d'oiseau » (clé refusée, API désactivée, quota) → POINTILLÉS.
   * Sans cela, la carte restait parfois sans aucun trait.
   */
  const realRoute = view?.route && view.route.points.length >= 2 ? view.route : null;

  const path = useMemo(() => realRoute?.points ?? [], [realRoute]);
  const pathIsEstimate = false;

  // Création de la carte Google : JAMAIS en mode OSM (aucun appel Google).
  useEffect(() => {
    if (useMapLibre) return;
    if (!hasKey || mapError || mapRef.current) return;
    if (markers.length === 0) return;
    const element = containerRef.current;
    if (!element) return;

    let cancelled = false;

    // `tryLoad…` ne lève jamais d'exception : le motif exact est affiché en clair.
    void tryLoadGoogleMapsBrowser().then((outcome) => {
      if (cancelled || !containerRef.current || mapRef.current) return;
      if (!outcome.ok) {
        setMapError(
          `${outcome.message} Les informations de l'expédition restent disponibles ci-dessous.`,
        );
        return;
      }
      namespaceRef.current = outcome.namespace;
      mapRef.current = new outcome.namespace.maps.Map(containerRef.current, {
        center: { lat: markers[0].lat, lng: markers[0].lng },
        zoom: 13,
        mapTypeControl: false,
        streetViewControl: false,
        fullscreenControl: false,
      });
      setFitToken((token) => token + 1);
    });

    return () => {
      cancelled = true;
    };
  }, [hasKey, mapError, markers]);

  // Marqueurs et tracé (aucun appel Google facturé : ce sont de simples dessins).
  useEffect(() => {
    const map = mapRef.current;
    const maps = namespaceRef.current?.maps;
    if (!map || !maps) return;

    overlayRef.current.forEach((item) => item.setMap(null));
    overlayRef.current = [];

    const bounds = new maps.LatLngBounds();

    markers.forEach((marker) => {
      const instance = new maps.Marker({
        map,
        position: { lat: marker.lat, lng: marker.lng },
        title: marker.label,
        icon: pinIcon(MARKER_COLORS[marker.role]),
      });
      overlayRef.current.push(instance);
      bounds.extend({ lat: marker.lat, lng: marker.lng });
    });

    path.forEach((point) => bounds.extend(point));

    if (path.length > 1) {
      /*
       * E-ROUTE : le tracé de repli est en POINTILLÉS. Sur Google Maps, cela se
       * fait avec `icons` (un motif répété) et `strokeOpacity: 0` pour masquer
       * la ligne pleine. Un itinéraire routier réel reste un trait plein.
       */
      const routeLine = new maps.Polyline({
        path,
        geodesic: true,
        strokeColor: pathIsEstimate ? "#9CA3AF" : "#F97316",
        strokeOpacity: pathIsEstimate ? 0 : 0.9,
        strokeWeight: 5,
        ...(pathIsEstimate
          ? {
              icons: [
                {
                  icon: { path: "M 0,-1 0,1", strokeOpacity: 1, scale: 4, strokeColor: "#6B7280" },
                  offset: "0",
                  repeat: "16px",
                },
              ],
            }
          : {}),
      });
      routeLine.setMap(map);
      overlayRef.current.push(routeLine);
    }

    if (markers.length > 0) map.fitBounds(bounds, 48);
  }, [markers, path, fitToken, pathIsEstimate, useMapLibre]);

  const driverSeenAt = view?.driver ? formatSince(view.driver.recordedAt) : "";

  /* Lien Google Maps EXTERNE (aucun appel API, aucune clé) : la règle « vers
     où pointer » est décidée par `resolveMapLink`, pas ici. */
  const externalLink = useMemo(() => {
    if (!view) return null;
    const shop =
      view.pickup.lat !== null && view.pickup.lng !== null
        ? { lat: view.pickup.lat, lng: view.pickup.lng }
        : null;
    const customer =
      view.dropoff.lat !== null && view.dropoff.lng !== null
        ? { lat: view.dropoff.lat, lng: view.dropoff.lng }
        : null;
    const driverPoint = view.driver ? { lat: view.driver.lat, lng: view.driver.lng } : null;

    const audience: MapLinkAudience =
      view.viewerRole === "driver"
        ? resolvedLeg === "pickup"
          ? "driver_pickup"
          : "driver_delivery"
        : view.viewerRole === "buyer"
          ? driverPoint
            ? "customer_tracking"
            : "customer_to_shop"
          : "customer_to_shop";

    return resolveMapLink({ audience, shop, customer, driver: driverPoint });
  }, [view, resolvedLeg]);

  const [copyState, setCopyState] = useState<"idle" | "copied">("idle");

  async function copyExternalLink(url: string) {
    try {
      await navigator.clipboard.writeText(url);
      setCopyState("copied");
      setTimeout(() => setCopyState("idle"), 2000);
    } catch {
      setCopyState("idle");
    }
  }

  return (
    <section
      ref={panel}
      style={large ? { position: "fixed", inset: 0, zIndex: 9999, overflow: "auto" } : undefined}
      className={`bg-white rounded-2xl border border-gray-100 p-4 flex flex-col gap-3${
        className ? ` ${className}` : ""
      }`}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-sm font-bold text-gray-900">Suivi de l&apos;expédition</h3>
        <div className="flex items-center gap-2">
          <button className="text-xs font-bold p-2" onClick={() => resize(!large)}>
            {large ? "Fermer" : "Plein écran"}
          </button>
          {view?.tracking && (
            <span className="text-[11px] font-semibold text-gray-600 bg-gray-50 border border-gray-100 rounded-full px-2.5 py-1">
              {view.tracking.label}
            </span>
          )}
          <button
            type="button"
            onClick={() => setFitToken((token) => token + 1)}
            disabled={markers.length === 0}
            className="text-[11px] font-bold text-orange-600 border border-orange-200 rounded-full px-3 py-1 hover:bg-orange-50 disabled:opacity-50"
          >
            Recentrer
          </button>
        </div>
      </div>

      {loading && <p className="text-xs text-gray-500">Chargement du suivi…</p>}

      {error !== "" && (
        <p className="text-xs text-red-700 bg-red-50 border border-red-100 rounded-xl px-3 py-2">
          {error}
        </p>
      )}

      {/* §14 : quota atteint, clé absente, réseau coupé… la carte tombe en repli
          TEXTUEL et le suivi de l'expédition continue de fonctionner. */}
      {mapError !== "" && (
        <p className="text-xs text-amber-700 bg-amber-50 border border-amber-100 rounded-xl px-3 py-2">
          {mapError}
        </p>
      )}

      {markers.length > 0 && useMapLibre && (
        <MapLibreMissionMap
          height={large ? Math.round(window.innerHeight * 0.72) : 320}
          path={path}
          nextPath={view?.nextPoints}
          pathIsEstimate={pathIsEstimate}
          pickup={
            view && view.pickup.lat !== null && view.pickup.lng !== null
              ? { lat: view.pickup.lat, lng: view.pickup.lng }
              : null
          }
          dropoff={
            view && view.dropoff.lat !== null && view.dropoff.lng !== null
              ? { lat: view.dropoff.lat, lng: view.dropoff.lng }
              : null
          }
          driver={view?.driver ? { lat: view.driver.lat, lng: view.driver.lng } : null}
          styleUrl={view?.maps.styleUrl ?? "https://tiles.openfreemap.org/styles/liberty"}
          attribution={view?.maps.attribution ?? "OpenFreeMap © OpenMapTiles · Données © OpenStreetMap"}
          className="w-full rounded-xl overflow-hidden border border-gray-100"
        />
      )}

      {markers.length > 0 && !useMapLibre && (
        <div
          ref={containerRef}
          style={large ? { height: "70vh" } : undefined}
          className="w-full h-64 rounded-xl overflow-hidden border border-gray-100 bg-gray-50"
        />
      )}

      {/* Lien Google Maps EXTERNE : gratuit, sans clé, sans appel API. */}
      {externalLink?.url && (
        <div className="flex flex-wrap items-center gap-2">
          <a
            href={externalLink.url}
            target="_blank"
            rel="noopener noreferrer"
            className="text-[11px] font-bold text-gray-700 border border-gray-200 rounded-full px-3 py-1 hover:bg-gray-50"
          >
            {mapLinkLabel(
              view?.viewerRole === "driver"
                ? resolvedLeg === "pickup"
                  ? "driver_pickup"
                  : "driver_delivery"
                : view?.viewerRole === "buyer" && view?.driver
                  ? "customer_tracking"
                  : "customer_to_shop",
            )}
          </a>
          <button
            type="button"
            onClick={() => void copyExternalLink(externalLink.url as string)}
            className="text-[11px] font-bold text-gray-700 border border-gray-200 rounded-full px-3 py-1 hover:bg-gray-50"
          >
            {copyState === "copied" ? "Lien copié" : "Copier le lien"}
          </button>
          {externalLink.disclaimer && (
            <span className="text-[11px] text-gray-500">{externalLink.disclaimer}</span>
          )}
        </div>
      )}

      {view?.route && (
        <p className="text-xs text-gray-600">
          {view.route.kind === "reference"
            ? "Itinéraire prévu du vendeur au client (hors suivi direct)"
            : view.route.leg === "pickup" ? "Itinéraire vers le vendeur" : "Itinéraire vers le client"} ·{" "}
          {distance(view.route.distanceKm, view.route.kind === "reference" ? null : view.route.durationMinutes)}
          {arrival(view.route.eta)}
        </p>
      )}

      {view?.courier && (
        <div className="flex items-center gap-3 py-3">
          {view.courier.photo ? (
            <img src={view.courier.photo} alt="" className="w-10 h-10 rounded-full object-cover" />
          ) : (
            <span className="material-icons text-slate-600" aria-hidden="true">
              person
            </span>
          )}
          <div>
            <strong>{view.courier.name}</strong>
            <p className="text-xs text-slate-600">
              {[view.courier.vehicle, view.courier.verified ? "Livreur vérifié" : null]
                .filter(Boolean)
                .join(" · ")}
            </p>
          </div>
        </div>
      )}
      {!view?.route && (
        <p className="text-sm">
          Itinéraire routier indisponible. Les positions connues restent affichées.
        </p>
      )}

      {view?.maps.configured === false && <p className="text-xs text-gray-500">{view.maps.message}</p>}

      {view?.warnings?.map((warning) => (
        <p key={warning} className="text-[11px] text-gray-500">
          {warning}
        </p>
      ))}

      {view && (
        <ul className="flex flex-col gap-1 text-xs text-gray-600">
          <li>
            <span className="font-semibold text-gray-800">Vendeur (collecte) :</span>{" "}
            {view.pickup.address}
          </li>
          <li>
            <span className="font-semibold text-gray-800">Client (livraison) :</span>{" "}
            {view.dropoff.address}
          </li>
          {view.driver && (
            <li>
              <span className="font-semibold text-gray-800">Dernière position du livreur</span>
              {view.driver.coarsened ? " (position approximative)" : ""}
              {driverSeenAt ? ` · vu à ${driverSeenAt}` : ""}
            </li>
          )}
        </ul>
      )}

      {/* Seul appel Google déclenché par l'utilisateur (§13). */}
      <button
        type="button"
        onClick={() => void load(true)}
        disabled={busy}
        className="self-start text-xs font-bold text-white bg-orange-500 rounded-xl px-4 py-2 hover:bg-orange-600 disabled:opacity-60"
      >
        {busy ? "Recalcul de l'itinéraire…" : "Recalculer l'itinéraire"}
      </button>
    </section>
  );
}
