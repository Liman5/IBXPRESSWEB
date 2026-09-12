/**
 * IBXpress – Livraison : sélection du fournisseur cartographique (§4).
 *
 * SERVEUR UNIQUEMENT. Aucune clé n'est exposée au navigateur.
 *
 * Variables d'environnement reconnues :
 *   DELIVERY_MAPS_PROVIDER = "google" | "none"   (défaut : "none")
 *   GOOGLE_MAPS_API_KEY    = clé serveur (jamais NEXT_PUBLIC_*)
 *
 * Sans fournisseur configuré, les services utilisent l'estimation géométrique
 * (./geo.ts) clairement étiquetée `straight_line` — jamais un faux itinéraire.
 */

import { DELIVERY_CONFIG } from "../config";
import { GoogleMapsProvider } from "./googleMapsProvider";
import type { MapsProvider, MapsStatus } from "./types";

/** Fournisseur neutre : aucune intégration, aucune requête réseau. */
class NoMapsProvider implements MapsProvider {
  readonly name = "none";
  readonly configured = false;

  async geocode(): Promise<null> {
    return null;
  }

  async reverseGeocode(): Promise<null> {
    return null;
  }

  async estimateRoute(): Promise<null> {
    return null;
  }
}

let cached: MapsProvider | null = null;

function readEnv(name: string): string {
  const value = process.env[name];
  return typeof value === "string" ? value.trim() : "";
}

export function getMapsProvider(): MapsProvider {
  if (cached) return cached;

  const requested = (readEnv("DELIVERY_MAPS_PROVIDER") || "none").toLowerCase();
  const apiKey = readEnv("GOOGLE_MAPS_API_KEY");

  if (requested === "google" && apiKey.length > 0) {
    cached = new GoogleMapsProvider(apiKey);
    return cached;
  }

  if (requested !== "none" && apiKey.length === 0) {
    console.warn(
      `[delivery-maps] fournisseur « ${requested} » demandé sans clé serveur : repli sur une estimation géométrique.`,
    );
  }

  cached = new NoMapsProvider();
  return cached;
}

/** Réinitialise le cache (utile aux tests). */
export function resetMapsProviderCache(): void {
  cached = null;
}

export function describeMapsStatus(): MapsStatus {
  const provider = getMapsProvider();

  if (provider.configured) {
    return {
      provider: provider.name,
      configured: true,
      usesStraightLineFallback: false,
      message: `Itinéraires réels fournis par « ${provider.name} ».`,
    };
  }

  return {
    provider: "none",
    configured: false,
    usesStraightLineFallback: DELIVERY_CONFIG.maps.allowStraightLineEstimate,
    message: DELIVERY_CONFIG.maps.allowStraightLineEstimate
      ? "Aucun fournisseur cartographique configuré : les distances sont des estimations à vol d'oiseau."
      : "Aucun fournisseur cartographique configuré : les distances réelles ne peuvent pas être calculées.",
  };
}
