"use client";

/**
 * IBXpress – Carte web MapLibre (moteur `MAP_PROVIDER=osm`).
 *
 * * Fond vectoriel OpenFreeMap : GRATUIT, sans clé, usage commercial autorisé.
 * * ATTRIBUTION OpenStreetMap / OpenFreeMap affichée en permanence (obligation).
 * * Le tracé vient du SERVEUR (`/api/maps/route` ou l'API mission) : le
 *   navigateur ne calcule rien et n'appelle jamais le fournisseur d'itinéraire.
 * * Aucune clé n'est nécessaire ici, donc aucune fuite possible.
 */

import { useEffect, useMemo, useRef } from "react";
/* v6 n'a pas d'export par défaut : on importe l'espace de noms (ESM). */
import * as maplibregl from "maplibre-gl";
import type { Map as MapLibreMap, Marker } from "maplibre-gl";

import "maplibre-gl/dist/maplibre-gl.css";

import type { GeoPoint } from "../../lib/maps/types";

interface Props {
  /** Tracé routier (ou repli) déjà calculé côté serveur. */
  path: GeoPoint[];
  /** `true` = tracé de repli « à vol d'oiseau » → pointillés. */
  pathIsEstimate: boolean;
  pickup: GeoPoint | null;
  dropoff: GeoPoint | null;
  driver: GeoPoint | null;
  /** URL du style vectoriel (fournie par le serveur, configurable). */
  styleUrl: string;
  attribution: string;
  className?: string;
  /** Hauteur du conteneur. */
  height?: number;
}

const LINE_SOURCE = "ibx-route";

function markerElement(color: string, label: string): HTMLElement {
  const el = document.createElement("div");
  el.style.cssText = [
    "width:26px",
    "height:26px",
    "border-radius:9999px",
    `background:${color}`,
    "border:3px solid #ffffff",
    "box-shadow:0 2px 6px rgba(0,0,0,0.3)",
    "display:flex",
    "align-items:center",
    "justify-content:center",
    "color:#ffffff",
    "font-size:11px",
    "font-weight:700",
  ].join(";");
  el.textContent = label;
  return el;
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
  height = 280,
}: Props) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<MapLibreMap | null>(null);
  const markersRef = useRef<Marker[]>([]);
  const loadedRef = useRef(false);

  /* GeoJSON du tracé : calculé en mémoire, aucun appel réseau. */
  const geojson = useMemo(() => {
    const coordinates = path.map((p) => [p.lng, p.lat]);
    return {
      type: "Feature" as const,
      properties: {},
      geometry: { type: "LineString" as const, coordinates },
    };
  }, [path]);

  /* Création de la carte : une seule fois. */
  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;

    const map = new maplibregl.Map({
      container: containerRef.current,
      style: styleUrl,
      center: [1.2228, 6.1319], /* Lomé par défaut, avant le cadrage. */
      zoom: 11,
      attributionControl: false,
    });

    /* Attribution OSM / OpenFreeMap : obligatoire et toujours visible. */
    map.addControl(
      new maplibregl.AttributionControl({ compact: true, customAttribution: attribution }),
      "bottom-right",
    );
    map.addControl(new maplibregl.NavigationControl({ showCompass: false }), "top-right");

    map.on("load", () => {
      loadedRef.current = true;
      map.addSource(LINE_SOURCE, { type: "geojson", data: geojson });
      /* Trait plein = itinéraire routier réel ; pointillés = repli étiqueté. */
      map.addLayer({
        id: `${LINE_SOURCE}-casing`,
        type: "line",
        source: LINE_SOURCE,
        layout: { "line-cap": "round", "line-join": "round" },
        paint: {
          "line-color": pathIsEstimate ? "#6B7280" : "#F97316",
          "line-width": 7,
          "line-opacity": 0.45,
        },
      });
      map.addLayer({
        id: `${LINE_SOURCE}-line`,
        type: "line",
        source: LINE_SOURCE,
        layout: { "line-cap": "round", "line-join": "round" },
        paint: {
          "line-color": pathIsEstimate ? "#6B7280" : "#F97316",
          "line-width": 4,
          ...(pathIsEstimate ? { "line-dasharray": [2, 2] } : {}),
        },
      });
    });

    mapRef.current = map;

    return () => {
      markersRef.current.forEach((marker) => marker.remove());
      markersRef.current = [];
      map.remove();
      mapRef.current = null;
      loadedRef.current = false;
    };
    /* La carte est créée une seule fois : le style initial est figé. */
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [styleUrl]);

  /* Mise à jour du tracé : remplacement de la donnée, sans recréer la carte. */
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !loadedRef.current) return;

    const source = map.getSource(LINE_SOURCE) as maplibregl.GeoJSONSource | undefined;
    if (!source) return;

    source.setData(geojson);
    if (map.getLayer(`${LINE_SOURCE}-line`)) {
      map.setPaintProperty(`${LINE_SOURCE}-line`, "line-dasharray", pathIsEstimate ? [2, 2] : []);
    }
  }, [geojson, pathIsEstimate]);

  /* Marqueurs : boutique, client, livreur (aucune coordonnée inventée). */
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    markersRef.current.forEach((marker) => marker.remove());
    markersRef.current = [];

    const points: Array<{ point: GeoPoint | null; color: string; label: string }> = [
      { point: pickup, color: "#2563EB", label: "B" },
      { point: dropoff, color: "#16A34A", label: "C" },
      { point: driver, color: "#F97316", label: "L" },
    ];

    const bounds = new maplibregl.LngLatBounds();
    let hasPoint = false;

    for (const item of points) {
      if (!item.point) continue;
      const marker = new maplibregl.Marker({ element: markerElement(item.color, item.label) })
        .setLngLat([item.point.lng, item.point.lat])
        .addTo(map);
      markersRef.current.push(marker);
      bounds.extend([item.point.lng, item.point.lat]);
      hasPoint = true;
    }

    if (hasPoint) map.fitBounds(bounds, { padding: 48, maxZoom: 15, duration: 0 });
  }, [pickup, dropoff, driver]);

  return (
    <div className={className}>
      <div
        ref={containerRef}
        style={{ height, width: "100%", borderRadius: 16, overflow: "hidden" }}
        aria-label="Carte de suivi de l'expédition"
      />
    </div>
  );
}
