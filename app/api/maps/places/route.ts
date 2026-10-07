/**
 * IBXpress – suggestions d'adresse pendant la saisie (Places).
 *
 * `GET /api/maps/places?q=quartier&client=web|mobile&country=TG`
 * `GET /api/maps/places?placeId=…&client=web|mobile`
 *
 * Le paramètre `client` choisit L'API GOOGLE interrogée côté serveur :
 *   - `client=web`    → Places API (legacy) — utilisée par le site ;
 *   - `client=mobile` → Places API (New)    — utilisée par l'application.
 *
 * ⚠️ LA CLÉ GOOGLE RESTE SUR LE SERVEUR : le navigateur et le mobile ne
 * reçoivent que des suggestions de texte. Si Google refuse (API non activée,
 * facturation absente, quota) ou n'est pas configuré, la route ne casse pas :
 * elle renvoie `google.ok: false` avec la raison, et les suggestions internes
 * (villes desservies par IBXpress + adresses déjà enregistrées par le compte)
 * prennent le relais. Jamais d'adresse inventée.
 *
 * Authentification requise : la clé serveur ne doit pas être consommable par un
 * visiteur anonyme.
 */

import {
  buildCatalogCitySuggestions,
  buildSavedAddressSuggestions,
  mergeSuggestions,
  PLACES_MIN_QUERY_LENGTH,
  type CatalogCityRow,
  type PlaceDetails,
  type PlacesPlatform,
  type PlaceSuggestion,
  type PlaceSuggestionSource,
  type SavedAddressRow,
} from "../../../lib/delivery/maps/places";
import { getMapsProvider } from "../../../lib/delivery/maps";
import { handleApiError, jsonError, jsonOk } from "../../../lib/http";
import {
  assertDbOk,
  createServiceClient,
  requireUser,
} from "../../../lib/supabaseServer";

export const dynamic = "force-dynamic";

function readPlatform(value: string | null): PlacesPlatform {
  return value === "mobile" ? "mobile" : "web";
}

/** Longueur maximale acceptée : au-delà, ce n'est plus une recherche d'adresse. */
const MAX_QUERY_LENGTH = 120;

export async function GET(request: Request): Promise<Response> {
  try {
    const user = await requireUser(request);

    const url = new URL(request.url);
    const platform = readPlatform(url.searchParams.get("client"));
    const countryCode = (url.searchParams.get("country") ?? "").trim().toUpperCase();
    const placeId = (url.searchParams.get("placeId") ?? "").trim();

    const provider = getMapsProvider();

    /* ── 1) Détails d'un lieu choisi : coordonnées + adresse décomposée ── */
    if (placeId.length > 0) {
      // Suggestion interne déjà porteuse de coordonnées (adresse du compte) :
      // inutile d'appeler Google.
      if (placeId.startsWith("address:")) {
        const addressId = placeId.slice("address:".length);
        const { data, error } = await createServiceClient()
          .from("addresses")
          .select("id, label, street, city, state, country, postal_code, lat, lng, formatted_address")
          .eq("id", addressId)
          .eq("user_id", user.id)
          .maybeSingle();

        assertDbOk(error, "addresses");

        if (!data) {
          return jsonOk({
            provider: provider.name,
            place: null,
            parts: null,
            reason: "Adresse introuvable.",
          });
        }

        if (data.lat === null || data.lng === null) {
          return jsonOk({
            provider: provider.name,
            place: null,
            parts: null,
            reason:
              "Cette adresse enregistrée n'a pas de position GPS : mesurez-la avec « Ma position exacte ».",
          });
        }

        const place: PlaceDetails = {
          formattedAddress:
            data.formatted_address ?? [data.street, data.city].filter(Boolean).join(", "),
          lat: Number(data.lat),
          lng: Number(data.lng),
          precision: "rooftop",
          provider: "account",
          parts: {
            street: data.street ?? "",
            city: data.city ?? "",
            state: data.state ?? "",
            country: data.country ?? "",
            postalCode: data.postal_code ?? "",
          },
        };

        return jsonOk({ provider: provider.name, place, parts: place.parts, reason: null });
      }

      // Suggestion interne de ville : le catalogue IBXpress ne porte pas de
      // coordonnées — on remplit la ville et on le dit, au lieu d'inventer une position.
      if (placeId.startsWith("city:")) {
        const cityId = placeId.slice("city:".length);
        const { data, error } = await createServiceClient()
          .from("delivery_cities")
          .select("id, name, region, country_code")
          .eq("id", cityId)
          .maybeSingle();

        assertDbOk(error, "delivery_cities");

        if (!data) {
          return jsonOk({
            provider: provider.name,
            place: null,
            parts: null,
            reason: "Ville introuvable.",
          });
        }

        return jsonOk({
          provider: provider.name,
          place: null,
          parts: {
            street: "",
            city: data.name ?? "",
            state: data.region ?? "",
            country: data.country_code ?? "",
            postalCode: "",
          },
          reason:
            `Ville desservie : ${data.name}. IBXpress ne dispose pas de sa position exacte : ` +
            "mesurez la vôtre avec « Ma position exacte ».",
        });
      }

      if (!provider.placeDetails) {
        return jsonOk({
          provider: provider.name,
          place: null,
          parts: null,
          reason: "Fournisseur cartographique non configuré : position exacte non résolue.",
        });
      }

      const place = await provider.placeDetails(placeId, platform);

      return jsonOk({
        provider: provider.name,
        place,
        parts: place?.parts ?? null,
        reason: place ? null : "Google n'a pas renvoyé les détails de ce lieu.",
      });
    }

    /* ── 2) Suggestions pendant la saisie ── */
    const query = (url.searchParams.get("q") ?? "").trim().slice(0, MAX_QUERY_LENGTH);

    if (query.length < PLACES_MIN_QUERY_LENGTH) {
      return jsonOk({
        query,
        client: platform,
        minLength: PLACES_MIN_QUERY_LENGTH,
        google: { attempted: false, ok: false, reason: null },
        sources: [] as PlaceSuggestionSource[],
        suggestions: [] as PlaceSuggestion[],
      });
    }

    // 2a) Google Places — l'API dépend de la plateforme appelante.
    let googleOk = false;
    let googleAttempted = false;
    let googleSuggestions: PlaceSuggestion[] = [];

    if (provider.suggestPlaces) {
      googleAttempted = true;
      const result = await provider.suggestPlaces(query, countryCode || null, platform);
      if (result !== null) {
        googleOk = true;
        googleSuggestions = result;
      }
    }

    // 2b) Repli interne : villes desservies + adresses du compte (les siennes).
    // Une panne de base ne doit PAS priver l'utilisateur des suggestions Google.
    let localSuggestions: PlaceSuggestion[] = [];

    try {
      const service = createServiceClient();

      const [citiesRes, addressesRes] = await Promise.all([
        service
          .from("delivery_cities")
          .select("id, name, country_code, region, zone_code")
          .eq("is_active", true),
        service
          .from("addresses")
          .select("id, label, street, city, country, formatted_address, lat, lng")
          .eq("user_id", user.id),
      ]);

      assertDbOk(citiesRes.error, "delivery_cities");
      assertDbOk(addressesRes.error, "addresses");

      // Lignes SQL (snake_case) → objets attendus par les constructeurs (camelCase).
      const cities: CatalogCityRow[] = (citiesRes.data ?? []).map((row) => ({
        id: String(row.id),
        name: String(row.name),
        countryCode: String(row.country_code),
        region: row.region === null ? null : String(row.region),
        zoneCode: row.zone_code === null ? null : String(row.zone_code),
      }));

      const savedAddresses: SavedAddressRow[] = (addressesRes.data ?? []).map((row) => ({
        id: String(row.id),
        label: row.label === null ? null : String(row.label),
        street: row.street === null ? null : String(row.street),
        city: row.city === null ? null : String(row.city),
        country: row.country === null ? null : String(row.country),
        formatted_address: row.formatted_address === null ? null : String(row.formatted_address),
        lat: row.lat === null || row.lat === undefined ? null : Number(row.lat),
        lng: row.lng === null || row.lng === undefined ? null : Number(row.lng),
      }));

      localSuggestions = mergeSuggestions(
        buildSavedAddressSuggestions(savedAddresses, query),
        buildCatalogCitySuggestions(cities, query, countryCode || null),
      );
    } catch (error) {
      console.error(
        "[delivery-places] suggestions internes indisponibles:",
        error instanceof Error ? error.message : error,
      );
    }

    const suggestions = mergeSuggestions(googleSuggestions, localSuggestions);
    const sources = [...new Set(suggestions.map((suggestion) => suggestion.source))];

    return jsonOk({
      query,
      client: platform,
      minLength: PLACES_MIN_QUERY_LENGTH,
      configured: provider.configured,
      provider: provider.name,
      google: {
        attempted: googleAttempted,
        ok: googleOk,
        reason: googleOk
          ? null
          : provider.configured
            ? platform === "mobile"
              ? "Places API (New) indisponible ou refusée : suggestions IBXpress uniquement."
              : "Places API (web) indisponible ou refusée : suggestions IBXpress uniquement."
            : "Aucun fournisseur cartographique configuré : suggestions IBXpress uniquement.",
      },
      sources,
      suggestions,
    });
  } catch (error) {
    return handleApiError(error);
  }
}

/** Refus explicite si la méthode n'est pas GET. */
export async function POST(): Promise<Response> {
  return jsonError(405, "Méthode non autorisée : utilisez GET.");
}
