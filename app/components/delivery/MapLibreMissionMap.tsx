"use client";

/**
 * IBXpress – Carte web MapLibre (moteur `MAP_PROVIDER=osm`).
 *
 * * Fond vectoriel OpenFreeMap : gratuit, sans clé, usage commercial autorisé.
 * * ATTRIBUTION OpenStreetMap / OpenFreeMap : bouton ⓘ COMPACT (consultable au
 *   clic, jamais déplié par défaut — obligation légale).
 * * Le tracé vient du SERVEUR (ORS) : le navigateur ne calcule rien.
 *
 * Corrige les défauts constatés :
 *   1. carte « mal affichée » → `ResizeObserver` + `map.resize()` (le conteneur
 *      n'avait pas sa taille définitive au montage) ;
 *   2. points anonymes (B/C/L) → étiquettes « Boutique / Client / Livreur » ;
 *   3. aucun choix de plan → sélecteur Plan / Clair / Sombre ;
 *   4. tracé peu lisible → trait plus épais avec liseré.
 */

import { useEffect, useMemo, useRef, useState } from "react";
/* v6 n'a pas d'export par défaut : on importe l'espace de noms (ESM). */
import * as maplibregl from "maplibre-gl";
import type { Map as MapLibreMap, Marker } from "maplibre-gl";

import "maplibre-gl/dist/maplibre-gl.css";

import type { GeoPoint } from "../../lib/maps/types";

interface Props {
  path: GeoPoint[];
  pathIsEstimate: boolean;
  pickup: GeoPoint | null;
  dropoff: GeoPoint | null;
  driver: GeoPoint | null;
  styleUrl: string;
  attribution: string;
  className?: string;
  height?: number;
}

const LINE_SOURCE = "ibx-route";
const CONNECTOR_SOURCE = "ibx-connector";

/** Seuil sous lequel on considère le point « sur la route » (pas de trait jaune). */
const CONNECTOR_MIN_METERS = 12;

function metersBetween(a: GeoPoint, b: GeoPoint): number {
  const R = 6371000;
  const toRad = (d: number) => (d * Math.PI) / 180;
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)));
}

/**
 * LIGNES DE RACCORDEMENT (pointillés JAUNES).
 *
 * L'itinéraire routier ne peut démarrer/arriver que SUR une route : le
 * fournisseur « accroche » les points à la voirie la plus proche. Si la position
 * réelle du livreur (ou l'adresse du client) est hors chaussée, un trait jaune
 * pointillé relie le point précis au tracé — comme sur Google Maps.
 */
function buildConnectors(path: GeoPoint[], start: GeoPoint | null, end: GeoPoint | null): Array<[number, number][]> {
  if (path.length < 2) return [];

  const first = path[0];
  const last = path[path.length - 1];
  const segments: Array<[number, number][]> = [];

  if (start && metersBetween(start, first) > CONNECTOR_MIN_METERS) {
    segments.push([
      [start.lng, start.lat],
      [first.lng, first.lat],
    ]);
  }

  if (end && metersBetween(end, last) > CONNECTOR_MIN_METERS) {
    segments.push([
      [last.lng, last.lat],
      [end.lng, end.lat],
    ]);
  }

  return segments;
}

function addConnectorLayer(map: MapLibreMap, segments: Array<[number, number][]>) {
  const data = {
    type: "FeatureCollection" as const,
    features: segments.map((line) => ({
      type: "Feature" as const,
      properties: {},
      geometry: { type: "LineString" as const, coordinates: line },
    })),
  };

  if (map.getSource(CONNECTOR_SOURCE)) {
    (map.getSource(CONNECTOR_SOURCE) as maplibregl.GeoJSONSource).setData(data as never);
    return;
  }

  map.addSource(CONNECTOR_SOURCE, { type: "geojson", data: data as never });
  map.addLayer({
    id: `${CONNECTOR_SOURCE}-line`,
    type: "line",
    source: CONNECTOR_SOURCE,
    layout: { "line-cap": "round", "line-join": "round" },
    paint: { "line-color": "#FACC15", "line-width": 3, "line-dasharray": [1.6, 1.6], "line-opacity": 1 },
  });
}


/** Fonds de carte proposés (tous OpenFreeMap, sans clé). Les 5 styles publics. */
const MAP_STYLES: Array<{ id: string; label: string; url: string }> = [
  { id: "positron", label: "Positron", url: "https://tiles.openfreemap.org/styles/positron" },
  { id: "bright", label: "Bright", url: "https://tiles.openfreemap.org/styles/bright" },
  { id: "liberty", label: "Liberty", url: "https://tiles.openfreemap.org/styles/liberty" },
  { id: "dark", label: "Dark", url: "https://tiles.openfreemap.org/styles/dark" },
  { id: "fiord", label: "Fiord", url: "https://tiles.openfreemap.org/styles/fiord" },
];

function markerElement(color: string, label: string, caption: string): HTMLElement {
  const wrapper = document.createElement("div");
  wrapper.style.cssText =
    "display:flex;flex-direction:column;align-items:center;gap:2px;pointer-events:auto";

  const dot = document.createElement("div");
  dot.style.cssText = [
    "width:26px",
    "height:26px",
    "border-radius:9999px",
    `background:${color}`,
    "border:3px solid #ffffff",
    "box-shadow:0 2px 6px rgba(0,0,0,0.35)",
    "display:flex",
    "align-items:center",
    "justify-content:center",
    "color:#ffffff",
    "font-size:11px",
    "font-weight:700",
  ].join(";");
  dot.textContent = label;

  const text = document.createElement("span");
  text.textContent = caption;
  text.style.cssText =
    "font-size:10px;font-weight:700;color:#111827;background:rgba(255,255,255,0.92);padding:1px 5px;border-radius:9999px;white-space:nowrap;box-shadow:0 1px 2px rgba(0,0,0,0.2)";

  wrapper.appendChild(dot);
  wrapper.appendChild(text);
  return wrapper;
}

/**
 * DÉTAILS DE QUARTIER (z16+).
 *
 * Les tuiles OpenFreeMap sont plafonnées à **z14** : au-delà, MapLibre agrandit
 * la géométrie mais n'ajoute AUCUN libellé — d'où l'impression de « carte vide »
 * quand on zoome sur un quartier. Or les couches `housenumber` et `poi` EXISTENT
 * dans la tuile z14 : on les affiche à partir de z16 (numéros + commerces), ce
 * qui rend le zoom quartier lisible, comme sur openstreetmap.org.
 *
 * Une erreur ici ne doit JAMAIS empêcher l'itinéraire de s'afficher.
 */
const DETAIL_SOURCE = "openmaptiles";

function addDetailLayers(map: MapLibreMap) {
  if (!map.getSource(DETAIL_SOURCE)) return;

  try {
    if (!map.getLayer("ibx-housenumber")) {
      map.addLayer({
        id: "ibx-housenumber",
        type: "symbol",
        source: DETAIL_SOURCE,
        "source-layer": "housenumber",
        minzoom: 16,
        layout: {
          "text-field": ["get", "housenumber"],
          "text-font": ["Noto Sans Regular"],
          "text-size": 10,
          "text-offset": [0, 0.45],
          "text-anchor": "top",
          "text-allow-overlap": false,
        },
        paint: {
          "text-color": "#374151",
          "text-halo-color": "#FFFFFF",
          "text-halo-width": 1.2,
        },
      });
    }

    if (!map.getLayer("ibx-poi")) {
      map.addLayer({
        id: "ibx-poi",
        type: "symbol",
        source: DETAIL_SOURCE,
        "source-layer": "poi",
        minzoom: 16,
        layout: {
          "text-field": ["coalesce", ["get", "name:fr"], ["get", "name"]],
          "text-font": ["Noto Sans Regular"],
          "text-size": 10,
          "text-offset": [0, 1.1],
          "text-anchor": "top",
          "text-allow-overlap": false,
        },
        paint: {
          "text-color": "#111827",
          "text-halo-color": "#FFFFFF",
          "text-halo-width": 1.2,
        },
      });
    }
  } catch (error) {
    console.warn("[map] couches de détail indisponibles :", error);
  }
}

/**
 * LIGNE D'ITINÉRAIRE — recréée à chaque changement de nature.
 *
 * POURQUOI ON LA RECRÉE : l'ancienne version posait `line-dasharray: []` pour un
 * tracé PLEIN. Une longueur nulle est INVALIDE (la spécification exige au moins
 * deux nombres) : le tracé pouvait disparaître. Ici, la propriété n'existe que
 * pour le tracé estimé — jamais de valeur vide.
 */
function addRouteLineLayer(map: MapLibreMap, estimate: boolean) {
  if (map.getLayer(`${LINE_SOURCE}-line`)) return;

  map.addLayer({
    id: `${LINE_SOURCE}-line`,
    type: "line",
    source: LINE_SOURCE,
    layout: { "line-cap": "round", "line-join": "round" },
    paint: {
      "line-color": estimate ? "#6B7280" : "#F97316",
      "line-width": estimate ? 4 : 5,
      "line-opacity": 1,
      ...(estimate ? { "line-dasharray": [2, 2] } : {}),
    },
  });
}

function addRouteLayers(map: MapLibreMap, geojson: unknown, estimate: boolean) {
  /* Détails (numéros, commerces) SOUS l'itinéraire : le tracé reste au-dessus. */
  addDetailLayers(map);

  if (!map.getSource(LINE_SOURCE)) {
    map.addSource(LINE_SOURCE, { type: "geojson", data: geojson as never });
  }

  /* Liseré blanc : le tracé reste lisible sur tous les fonds. */
  if (!map.getLayer(`${LINE_SOURCE}-casing`)) {
    map.addLayer({
      id: `${LINE_SOURCE}-casing`,
      type: "line",
      source: LINE_SOURCE,
      layout: { "line-cap": "round", "line-join": "round" },
      paint: { "line-color": "#FFFFFF", "line-width": 9, "line-opacity": 0.9 },
    });
  }

  addRouteLineLayer(map, estimate);
}

export default function MapLibreMissionMap({
  path,
  pathIsEstimate,
  pickup,
  dropoff,
  driver,
  styleUrl,
  attribution,
  className,
  height = 320,
}: Props) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<MapLibreMap | null>(null);
  const markersRef = useRef<Marker[]>([]);
  const loadedRef = useRef(false);
  const geojsonRef = useRef<unknown>(null);
  const estimateRef = useRef(false);
  const [, setMarkerTick] = useState(0);
  const [activeStyle, setActiveStyle] = useState<string>(() => {
    const found = MAP_STYLES.find((s) => s.url === styleUrl);
    return found ? found.id : "liberty";
  });

  const geojson = useMemo(
    () => ({
      type: "Feature",
      properties: {},
      geometry: { type: "LineString", coordinates: path.map((p) => [p.lng, p.lat]) },
    }),
    [path],
  );
  geojsonRef.current = geojson;
  estimateRef.current = pathIsEstimate;

  /* Création de la carte : une seule fois. */
  useEffect(() => {
    const container = containerRef.current;
    if (!container || mapRef.current) return;

    const map = new maplibregl.Map({
      container,
      style: MAP_STYLES.find((s) => s.url === styleUrl)?.url ?? MAP_STYLES[0].url,
      center: [1.2228, 6.1319], /* Lomé, avant le cadrage. */
      zoom: 12,
      /* Les tuiles OpenFreeMap sont plafonnées à z14 : au-delà MapLibre agrandit
         la géométrie (overzoom). On autorise le zoom quartier jusqu'à z19, et les
         couches `housenumber`/`poi` apportent les libellés à partir de z16. */
      minZoom: 3,
      maxZoom: 19,
      attributionControl: false,
    });

    /* Attribution COMPACTE : bouton ⓘ, déplié seulement au clic. */
    map.addControl(
      new maplibregl.AttributionControl({ compact: true, customAttribution: attribution }),
      "bottom-right",
    );
    map.addControl(new maplibregl.NavigationControl({ showCompass: false }), "top-right");

    map.on("load", () => {
      loadedRef.current = true;
      addRouteLayers(map, geojsonRef.current, estimateRef.current);
      /* La taille du conteneur n'est connue qu'après le premier rendu. */
      map.resize();
    });

    mapRef.current = map;

    /* CORRECTIF « carte mal affichée » : on suit la taille réelle du conteneur. */
    const observer = new ResizeObserver(() => mapRef.current?.resize());
    observer.observe(container);

    return () => {
      observer.disconnect();
      markersRef.current.forEach((marker) => marker.remove());
      markersRef.current = [];
      map.remove();
      mapRef.current = null;
      loadedRef.current = false;
    };
    /* Créée une seule fois ; le changement de plan est géré à part. */
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    const url = MAP_STYLES.find((s) => s.id === activeStyle)?.url;
    if (!url) return;

    loadedRef.current = false;
    map.setStyle(url);
    map.once("styledata", () => {
      loadedRef.current = true;
      /* setStyle efface sources et couches : il faut les recréer. */
      if (!map.getSource(LINE_SOURCE)) addRouteLayers(map, geojsonRef.current, estimateRef.current);
      setMarkerTick((tick) => tick + 1);
    });
  }, [activeStyle]);


  /* Mise à jour du tracé : remplacement de la donnée, sans recréer la carte. */
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !loadedRef.current) return;

    const source = map.getSource(LINE_SOURCE) as maplibregl.GeoJSONSource | undefined;
    if (!source) {
      addRouteLayers(map, geojson, pathIsEstimate);
      return;
    }

    source.setData(geojson as never);

    /*
     * ⚠️ On RECRÉE la ligne au lieu de poser `line-dasharray: []` : une longueur
     * nulle est INVALIDE (spécification : au moins deux nombres) et pouvait faire
     * disparaître le tracé. Le liseré et les détails de quartier ne bougent pas.
     */
    if (map.getLayer(`${LINE_SOURCE}-line`)) map.removeLayer(`${LINE_SOURCE}-line`);
    addRouteLineLayer(map, pathIsEstimate);
  }, [geojson, pathIsEstimate]);

  /* Raccords jaunes : position réelle → route, et route → cible réelle. */
  const connectorsKey = useMemo(() => {
    const start = driver ?? pickup;
    /* Cible = l'extrémité du tracé la plus proche de l'un des deux points connus. */
    const last = path.length >= 2 ? path[path.length - 1] : null;
    const end =
      last && pickup && dropoff
        ? metersBetween(last, dropoff) <= metersBetween(last, pickup)
          ? dropoff
          : pickup
        : (dropoff ?? pickup);
    return buildConnectors(path, start, end);
  }, [path, driver, pickup, dropoff]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map || !loadedRef.current) return;
    addConnectorLayer(map, connectorsKey);
  }, [connectorsKey, activeStyle]);

  /* Marqueurs ÉTIQUETÉS : boutique, client, livreur. */
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    markersRef.current.forEach((marker) => marker.remove());
    markersRef.current = [];

    const points: Array<{ point: GeoPoint | null; color: string; label: string; caption: string }> = [
      { point: pickup, color: "#2563EB", label: "V", caption: "Vendeur" },
      { point: dropoff, color: "#16A34A", label: "C", caption: "Client" },
      { point: driver, color: "#F97316", label: "L", caption: "Livreur" },
    ];

    const bounds = new maplibregl.LngLatBounds();
    let hasPoint = false;

    for (const item of points) {
      if (!item.point) continue;
      const marker = new maplibregl.Marker({
        element: markerElement(item.color, item.label, item.caption),
        anchor: "bottom",
      })
        .setLngLat([item.point.lng, item.point.lat])
        .addTo(map);
      markersRef.current.push(marker);
      bounds.extend([item.point.lng, item.point.lat]);
      hasPoint = true;
    }

    if (hasPoint) map.fitBounds(bounds, { padding: 56, maxZoom: 17, duration: 0 });
  }, [pickup, dropoff, driver, activeStyle]);

  return (
    <div className={className} style={{ position: "relative" }}>
      {/* Sélecteur de plan : les 5 styles OpenFreeMap, identiques au mobile. */}
      <details className="absolute left-2 top-2 z-10 max-w-[calc(100%-16px)] rounded-xl bg-white p-2 shadow">
        <summary className="cursor-pointer font-bold text-sm">Plan</summary>
        {MAP_STYLES.map((style) => (
          <button
            key={style.id}
            type="button"
            onClick={() => setActiveStyle(style.id)}
            className={`shrink-0 whitespace-nowrap rounded-full px-2.5 py-1 text-[11px] font-bold ${
              activeStyle === style.id ? "bg-orange-500 text-white" : "text-gray-700 hover:bg-gray-100"
            }`}
          >
            {style.label}
          </button>
        ))}
      </details>
      {driver&&<button type="button" className="absolute bottom-8 left-2 z-10 bg-white rounded-xl p-3" onClick={()=>mapRef.current?.easeTo({center:[driver.lng,driver.lat],zoom:16})}>Recentrer</button>}
      <div
        ref={containerRef}
        style={{ height, width: "100%", borderRadius: 16, overflow: "hidden" }}
        aria-label="Carte de suivi de l'expédition"
      />
    </div>
  );
}
