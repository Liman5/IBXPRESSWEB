/**
 * IBXpress – Livraison : COHÉRENCE entre la ville déclarée et la position GPS.
 *
 * Constat en base (commande cf95fff5 / mission 1d5b7ab2) : l'adresse du client
 * porte `city = « Aného »` mais `lat/lng` à Lomé (Aného est à ~40 km à l'est).
 * La mission a correctement RECOPIÉ l'adresse : aucune erreur au moment de la
 * création. C'est la donnée saisie qui est incohérente — et, sans alerte, le
 * livreur part au mauvais endroit et le prix au kilomètre est faux.
 *
 * Ce module ne corrige RIEN : il SIGNALE, à partir des seules données déjà
 * présentes (villes + coordonnées). Aucun géocodage, aucun appel réseau.
 *
 * Couvert par tests/delivery/locationCoherence.test.ts.
 */

import { haversineKm } from "./driverPreview";

/** Deux points plus proches que ce seuil sont considérés au même endroit. */
export const SAME_PLACE_KM = 1;

/** Au-delà de cette distance, deux points de même ville sont suspects. */
export const FAR_FOR_SAME_CITY_KM = 40;

function normalizeCity(city: string | null | undefined): string {
  if (!city) return "";
  return city
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9 ]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function usable(point: { lat: number | null; lng: number | null }): boolean {
  return (
    typeof point.lat === "number" &&
    typeof point.lng === "number" &&
    Number.isFinite(point.lat) &&
    Number.isFinite(point.lng) &&
    !(Math.abs(point.lat) < 1e-6 && Math.abs(point.lng) < 1e-6)
  );
}

/**
 * Message à afficher quand la ville annoncée et la position ne racontent pas la
 * même chose. `null` = aucune incohérence détectable.
 */
export function describeLocationIncoherence(params: {
  pickup: { city: string | null; lat: number | null; lng: number | null };
  dropoff: { city: string | null; lat: number | null; lng: number | null };
}): string | null {
  if (!usable(params.pickup) || !usable(params.dropoff)) return null;

  const pickupCity = normalizeCity(params.pickup.city);
  const dropoffCity = normalizeCity(params.dropoff.city);
  if (pickupCity.length === 0 || dropoffCity.length === 0) return null;

  const distanceKm = haversineKm(
    { lat: params.pickup.lat as number, lng: params.pickup.lng as number },
    { lat: params.dropoff.lat as number, lng: params.dropoff.lng as number },
  );

  /* Villes différentes mais points confondus : la ville saisie est douteuse. */
  if (pickupCity !== dropoffCity && distanceKm <= SAME_PLACE_KM) {
    return (
      `Ville de livraison annoncée « ${params.dropoff.city} » mais position quasi identique ` +
      `à celle de la collecte (${(distanceKm * 1000).toFixed(0)} m) : vérifiez la destination ` +
      "avant de partir."
    );
  }

  /* Même ville mais points très éloignés : position probablement erronée. */
  if (pickupCity === dropoffCity && distanceKm > FAR_FOR_SAME_CITY_KM) {
    return (
      `Les deux points sont annoncés à « ${params.dropoff.city} » mais sont distants de ` +
      `${distanceKm.toFixed(0)} km : vérifiez la destination avant de partir.`
    );
  }

  return null;
}
