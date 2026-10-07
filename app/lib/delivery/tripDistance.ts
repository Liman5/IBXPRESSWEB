/**
 * IBXpress – Livraison : distance entre deux points (SERVEUR UNIQUEMENT).
 *
 * Un seul endroit calcule « combien de km séparent le vendeur de l'acheteur »,
 * qu'on soit :
 *   * avant l'achat (estimation affichée au client et au vendeur) ;
 *   * à la création de l'expédition (tarif au kilomètre du vendeur).
 *
 * RÈGLES
 *   * le fournisseur cartographique (Routes API) est utilisé s'il est
 *     configuré, avec son cache : une même paire de points n'est pas facturée
 *     deux fois ;
 *   * sinon, une estimation à vol d'oiseau est produite UNIQUEMENT si la
 *     configuration l'autorise, et elle est étiquetée comme telle
 *     (`kind: "straight_line"`) : jamais présentée comme un itinéraire réel ;
 *   * si rien n'est calculable, on renvoie `null` — l'appelant dira
 *     « sur devis » plutôt que d'inventer un nombre.
 */

import { DELIVERY_CONFIG } from "./config";
import { getMapsProvider } from "./maps";
import { describeEstimate, isValidPoint, straightLineEstimate } from "./maps/geo";
import type { DistanceKind, GeoPoint } from "./maps/types";

export interface TripDistance {
  distanceKm: number;
  durationMinutes: number | null;
  /** `route` = itinéraire réel, `straight_line` = approximation assumée. */
  kind: DistanceKind;
  provider: string;
  /** Phrase prête à afficher (« ≈ 12,4 km · 25 min »). */
  label: string;
  /** true quand la distance est une simple approximation géométrique. */
  approximate: boolean;
}

/**
 * Estime la distance entre deux points.
 * Ne lève jamais : renvoie `null` quand rien de fiable n'est calculable.
 */
export async function estimateTrip(
  from: GeoPoint | null | undefined,
  to: GeoPoint | null | undefined,
): Promise<TripDistance | null> {
  if (!isValidPoint(from) || !isValidPoint(to)) return null;

  const provider = getMapsProvider();

  if (provider.configured) {
    try {
      const route = await provider.estimateRoute(from, to);
      if (route) {
        return {
          distanceKm: route.distanceKm,
          durationMinutes: route.durationMinutes,
          kind: route.kind,
          provider: route.provider,
          label: describeEstimate(route),
          approximate: route.kind !== "route",
        };
      }
    } catch {
      // Fournisseur injoignable : on retombe sur l'estimation géométrique.
    }
  }

  if (!DELIVERY_CONFIG.maps.allowStraightLineEstimate) return null;

  const estimate = straightLineEstimate(from, to);
  if (!estimate) return null;

  return {
    distanceKm: estimate.distanceKm,
    durationMinutes: estimate.durationMinutes,
    kind: estimate.kind,
    provider: estimate.provider,
    label: describeEstimate(estimate),
    approximate: true,
  };
}
