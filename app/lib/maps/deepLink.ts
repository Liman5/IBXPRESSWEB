/**
 * IBXpress – Cartes : liens Google Maps EXTERNES (module PUR, aucune requête).
 *
 * On ne fait AUCUN appel à l'API Google : on génère un lien que la personne
 * ouvre dans son navigateur/application Google Maps. Aucune clé, aucun quota.
 *
 * RÈGLES MÉTIER (une seule implémentation pour web, mobile et notifications) :
 *  1. livreur en étape « aller chercher »      → itinéraire vers LA BOUTIQUE ;
 *  2. livreur en étape « livrer »              → itinéraire vers LE CLIENT ;
 *  3. toute personne qui va chez le marchand   → itinéraire vers LA BOUTIQUE ;
 *  4. client qui veut situer son livreur       → recherche statique de la
 *     dernière position connue (pas un suivi : le suivi vit dans l'app).
 */

import type { GeoPoint } from "./types";

const DIRECTIONS_BASE = "https://www.google.com/maps/dir/?api=1";
const SEARCH_BASE = "https://www.google.com/maps/search/?api=1";

export interface ValidPoint {
  lat: number;
  lng: number;
}

/** Un point est utilisable seulement si les 2 coordonnées sont finies et plausibles. */
export function isValidPoint(point: GeoPoint | null | undefined): point is ValidPoint {
  if (!point) return false;
  const { lat, lng } = point;
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return false;
  if (lat < -90 || lat > 90 || lng < -180 || lng > 180) return false;
  /* 0,0 = « coordinate null island » : presque toujours une donnée manquante. */
  return !(Math.abs(lat) < 1e-6 && Math.abs(lng) < 1e-6);
}

function formatPoint(point: ValidPoint): string {
  return `${point.lat.toFixed(6)},${point.lng.toFixed(6)}`;
}

/**
 * Lien « itinéraire » : `destination` obligatoire, `origin` optionnel.
 * Sans `origin`, Google part de la position actuelle de la personne.
 */
export function buildGoogleMapsDirectionsLink(
  destination: GeoPoint | null | undefined,
  origin?: GeoPoint | null,
): string | null {
  if (!isValidPoint(destination)) return null;

  const params = new URLSearchParams();
  if (isValidPoint(origin)) params.set("origin", formatPoint(origin));
  params.set("destination", formatPoint(destination));
  params.set("travelmode", "driving");
  return `${DIRECTIONS_BASE}&${params.toString()}`;
}

/**
 * Lien « situer un point » (dernière position du livreur).
 * STATIQUE : il ne se met pas à jour. L'app le précise à l'utilisateur.
 */
export function buildGoogleMapsSearchLink(point: GeoPoint | null | undefined): string | null {
  if (!isValidPoint(point)) return null;
  return `${SEARCH_BASE}&query=${encodeURIComponent(formatPoint(point))}`;
}

export type MapLinkAudience = "driver_pickup" | "driver_delivery" | "customer_to_shop" | "customer_tracking";

export interface MapLinkInput {
  audience: MapLinkAudience;
  /** Boutique (point de collecte). */
  shop?: GeoPoint | null;
  /** Client (point de livraison). */
  customer?: GeoPoint | null;
  /** Dernière position connue du livreur. */
  driver?: GeoPoint | null;
}

export interface MapLinkResult {
  url: string | null;
  /** `static` = ne suit pas les déplacements (le suivi live est dans l'app). */
  kind: "directions" | "search";
  stale: boolean;
  /** Texte prêt à afficher sous le bouton. */
  disclaimer: string | null;
}

/**
 * Résolution UNIQUE des liens selon l'audience : évite que le web et le mobile
 * décident différemment « vers où » pointer.
 */
export function resolveMapLink(input: MapLinkInput): MapLinkResult {
  const { audience, shop, customer, driver } = input;

  const directionsTo = (target: GeoPoint | null | undefined): MapLinkResult => {
    const url = buildGoogleMapsDirectionsLink(target, null);
    return {
      url,
      kind: "directions",
      stale: false,
      disclaimer: url ? null : "Coordonnées indisponibles pour ce point.",
    };
  };

  switch (audience) {
    case "driver_pickup":
      return directionsTo(shop);

    case "driver_delivery":
      return directionsTo(customer);

    case "customer_to_shop":
      return directionsTo(shop);

    case "customer_tracking": {
      const url = buildGoogleMapsSearchLink(driver);
      return {
        url,
        kind: "search",
        stale: true,
        disclaimer: url
          ? "Position figée au moment de l'ouverture : le suivi en direct se fait dans l'application."
          : "Position du livreur indisponible pour le moment.",
      };
    }

    default:
      return { url: null, kind: "directions", stale: false, disclaimer: "Lien indisponible." };
  }
}

/** Libellé du bouton, aligné sur la règle ci-dessus. */
export function mapLinkLabel(audience: MapLinkAudience): string {
  switch (audience) {
    case "customer_tracking":
      return "Situer le livreur sur Google Maps";
    default:
      return "Ouvrir dans Google Maps";
  }
}
