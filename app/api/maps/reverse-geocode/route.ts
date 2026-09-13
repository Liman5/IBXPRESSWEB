/**
 * IBXpress – géocodage inverse (coordonnées → adresse textuelle).
 *
 * `GET /api/maps/reverse-geocode?lat=…&lng=…`
 *
 * Utilisé par l'application mobile après une mesure GPS, pour afficher une
 * adresse lisible à côté des coordonnées exactes.
 *
 * ⚠️ LA CLÉ GOOGLE RESTE SUR LE SERVEUR : aucune clé n'est envoyée au client
 * (§4 et §33). Sans clé configurée, la réponse est honnête : `configured: false`
 * et l'application affiche les coordonnées brutes au lieu d'inventer une adresse.
 */

import { getMapsProvider } from "../../../lib/delivery/maps";
import { handleApiError, jsonError, jsonOk } from "../../../lib/http";
import { requireUser } from "../../../lib/supabaseServer";

export const dynamic = "force-dynamic";

export async function GET(request: Request): Promise<Response> {
  try {
    await requireUser(request);

    const url = new URL(request.url);
    const lat = Number(url.searchParams.get("lat"));
    const lng = Number(url.searchParams.get("lng"));

    if (!Number.isFinite(lat) || lat < -90 || lat > 90) {
      return jsonError(400, "Latitude invalide.");
    }
    if (!Number.isFinite(lng) || lng < -180 || lng > 180) {
      return jsonError(400, "Longitude invalide.");
    }

    const provider = getMapsProvider();

    if (!provider.configured) {
      return jsonOk({
        configured: false,
        provider: provider.name,
        lat,
        lng,
        formattedAddress: null,
        message:
          "Aucun fournisseur cartographique configuré : les coordonnées sont enregistrées telles quelles.",
      });
    }

    const result = await provider.reverseGeocode({ lat, lng });

    if (!result) {
      return jsonOk({
        configured: true,
        provider: provider.name,
        lat,
        lng,
        formattedAddress: null,
        message: "Adresse non résolue par le fournisseur cartographique.",
      });
    }

    return jsonOk({
      configured: true,
      provider: result.provider,
      lat: result.lat,
      lng: result.lng,
      precision: result.precision,
      formattedAddress: result.formattedAddress,
    });
  } catch (error) {
    return handleApiError(error);
  }
}
