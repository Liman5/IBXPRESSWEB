/**
 * IBXpress – Livraison : suggestions d'adresse (Google Places) — SERVEUR UNIQUEMENT.
 *
 * DEUX APIs Google distinctes, une par plateforme (§3 du README_MOBILE_MAPS.md) :
 *   - Web    → Places API « legacy » (`place/autocomplete/json` + `place/details/json`)
 *   - Mobile → Places API (New) (`places:autocomplete` + `places/{id}`)
 *
 * Elles sont appelées par le SERVEUR IBXpress : aucune clé Google n'est exposée
 * au navigateur ni à l'application mobile. Le web et le mobile interrogent le
 * même endpoint (`/api/maps/places`) : seul le paramètre `client` change l'API
 * réellement utilisée côté serveur.
 *
 * RÈGLE DE ROBUSTESSE : rien ici ne lève d'exception. Une API refusée (403,
 * « enable Billing », clé absente) produit `null` — l'appelant le dit
 * honnêtement et bascule sur les suggestions internes (villes desservies,
 * adresses déjà enregistrées par le compte). Jamais de fausse adresse.
 */

import type { GeocodePrecision } from "./types";

/** Plateforme appelante : choisit l'API Google interrogée. */
export type PlacesPlatform = "web" | "mobile";

/** Provenance d'une suggestion — affichée telle quelle par l'interface. */
export type PlaceSuggestionSource = "places_new" | "places" | "saved_address" | "catalog_city";

export interface PlaceSuggestion {
  /** `placeId` Google, ou identifiant interne pour les suggestions IBXpress. */
  id: string;
  /** Ligne principale : « Quartier Bè », « Rue 12 »… */
  primary: string;
  /** Contexte : « Lomé, Togo », ou vide. */
  secondary: string;
  source: PlaceSuggestionSource;
  /** Coordonnées déjà connues (adresses du compte) — sinon null. */
  lat: number | null;
  lng: number | null;
}

/** Adresse décomposée, prête à remplir le formulaire. */
export interface PlaceAddressParts {
  street: string;
  city: string;
  state: string;
  country: string;
  postalCode: string;
}

/** Lieu résolu (coordonnées + adresse + composants) transmis à l'interface. */
export interface PlaceDetails {
  formattedAddress: string;
  lat: number;
  lng: number;
  precision: GeocodePrecision;
  provider: string;
  parts: PlaceAddressParts;
}

/** Longueur minimale demandée aux APIs Google (et donc à l'interface). */
export const PLACES_MIN_QUERY_LENGTH = 3;

const EMPTY_PARTS: PlaceAddressParts = {
  street: "",
  city: "",
  state: "",
  country: "",
  postalCode: "",
};

function asRecord(value: unknown): Record<string, unknown> | null {
  return typeof value === "object" && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function asArray(value: unknown): unknown[] {
  return Array.isArray(value) ? value : [];
}

function readText(value: unknown): string {
  if (typeof value === "string") return value;
  const record = asRecord(value);
  const text = record?.text;
  return typeof text === "string" ? text : "";
}

function readNumber(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

/** Minuscules sans accents : « Bè » et « be » se comparent pareil. */
export function normalizeText(value: string): string {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .trim();
}

/** Types de composants Google → précision IBXpress (jamais devinée au-delà). */
export function precisionFromTypes(types: readonly string[]): GeocodePrecision {
  if (types.includes("street_number") || types.includes("premise")) return "rooftop";
  if (types.includes("route")) return "street";
  if (types.includes("locality") || types.includes("postal_town")) return "city";
  if (types.includes("administrative_area_level_1")) return "approximate";
  return "unknown";
}

/* ─────────────────────────── Suggestions ─────────────────────────── */

/** Places API (New) : `suggestions[].placePrediction`. */
export function parsePlacesNewSuggestions(payload: unknown): PlaceSuggestion[] {
  const root = asRecord(payload);
  const suggestions = asArray(root?.suggestions);

  const parsed: PlaceSuggestion[] = [];
  for (const item of suggestions) {
    const prediction = asRecord(asRecord(item)?.placePrediction);
    if (!prediction) continue;

    const placeId = typeof prediction.placeId === "string" ? prediction.placeId : "";
    const structured = asRecord(prediction.structuredFormat);
    const primary = readText(structured?.mainText) || readText(prediction.text);
    const secondary = readText(structured?.secondaryText);
    if (placeId.length === 0 || primary.length === 0) continue;

    parsed.push({
      id: placeId,
      primary,
      secondary,
      source: "places_new",
      lat: null,
      lng: null,
    });
  }
  return parsed;
}

/** Places API (legacy) : `predictions[].structured_formatting`. */
export function parseLegacyPredictions(payload: unknown): PlaceSuggestion[] {
  const root = asRecord(payload);
  if (typeof root?.status === "string" && root.status !== "OK" && root.status !== "ZERO_RESULTS") {
    return [];
  }

  const parsed: PlaceSuggestion[] = [];
  for (const item of asArray(root?.predictions)) {
    const prediction = asRecord(item);
    if (!prediction) continue;

    const placeId = typeof prediction.place_id === "string" ? prediction.place_id : "";
    const formatting = asRecord(prediction.structured_formatting);
    const primary =
      (typeof formatting?.main_text === "string" ? formatting.main_text : "") ||
      (typeof prediction.description === "string" ? prediction.description : "");
    const secondary = typeof formatting?.secondary_text === "string" ? formatting.secondary_text : "";
    if (placeId.length === 0 || primary.length === 0) continue;

    parsed.push({
      id: placeId,
      primary,
      secondary,
      source: "places",
      lat: null,
      lng: null,
    });
  }
  return parsed;
}

/** Fusionne plusieurs sources en gardant l'ordre et sans doublon visible. */
export function mergeSuggestions(
  ...lists: readonly PlaceSuggestion[][]
): PlaceSuggestion[] {
  const seen = new Set<string>();
  const merged: PlaceSuggestion[] = [];

  for (const list of lists) {
    for (const suggestion of list) {
      const key = `${normalizeText(suggestion.primary)}|${normalizeText(suggestion.secondary)}`;
      if (key === "|") continue;
      if (seen.has(key)) continue;
      seen.add(key);
      merged.push(suggestion);
    }
  }
  return merged;
}

/* ───────────────────── Suggestions internes (repli) ───────────────────── */

export interface CatalogCityRow {
  id: string;
  name: string;
  countryCode: string;
  region: string | null;
  zoneCode: string | null;
}

/** Villes desservies par IBXpress (`delivery_cities`) correspondant à la saisie. */
export function buildCatalogCitySuggestions(
  cities: readonly CatalogCityRow[],
  query: string,
  countryCode?: string | null,
): PlaceSuggestion[] {
  const needle = normalizeText(query);
  if (needle.length === 0) return [];

  const wanted = (countryCode ?? "").trim().toUpperCase();

  return cities
    .filter((city) => {
      if (wanted.length > 0 && city.countryCode.toUpperCase() !== wanted) return false;
      const haystack = normalizeText(`${city.name} ${city.region ?? ""} ${city.zoneCode ?? ""}`);
      return haystack.includes(needle);
    })
    .slice(0, 6)
    .map((city) => ({
      id: `city:${city.id}`,
      primary: city.name,
      secondary: [city.region, city.countryCode].filter((part) => (part ?? "").length > 0).join(", "),
      source: "catalog_city" as const,
      lat: null,
      lng: null,
    }));
}

export interface SavedAddressRow {
  id: string;
  label: string | null;
  street: string | null;
  city: string | null;
  country: string | null;
  formatted_address: string | null;
  lat: number | null;
  lng: number | null;
}

/** Adresses déjà enregistrées par l'utilisateur (les siennes uniquement). */
export function buildSavedAddressSuggestions(
  rows: readonly SavedAddressRow[],
  query: string,
): PlaceSuggestion[] {
  const needle = normalizeText(query);
  if (needle.length === 0) return [];

  return rows
    .filter((row) => {
      const haystack = normalizeText(
        [row.label, row.street, row.city, row.country, row.formatted_address]
          .filter((part): part is string => typeof part === "string" && part.length > 0)
          .join(" "),
      );
      return haystack.includes(needle);
    })
    .slice(0, 4)
    .map((row) => ({
      id: `address:${row.id}`,
      primary: row.street ?? row.label ?? "Adresse",
      secondary: [row.city, row.country].filter((part) => (part ?? "").length > 0).join(", "),
      source: "saved_address" as const,
      lat: row.lat,
      lng: row.lng,
    }));
}

/* ─────────────────────────── Détails d'un lieu ─────────────────────────── */

/** Places API (New) : `GET places/{placeId}`. */
export function parsePlacesNewDetails(payload: unknown): PlaceDetails | null {
  const root = asRecord(payload);
  if (!root) return null;

  const formattedAddress = typeof root.formattedAddress === "string" ? root.formattedAddress : "";
  const location = asRecord(root.location);
  const lat = readNumber(location?.latitude);
  const lng = readNumber(location?.longitude);
  if (formattedAddress.length === 0 || lat === null || lng === null) return null;

  const parts = { ...EMPTY_PARTS };
  const types: string[] = [];

  for (const component of asArray(root.addressComponents)) {
    const record = asRecord(component);
    if (!record) continue;
    const long = typeof record.longText === "string" ? record.longText : "";
    const short = typeof record.shortText === "string" ? record.shortText : "";
    const componentTypes = asArray(record.types).filter(
      (type): type is string => typeof type === "string",
    );
    types.push(...componentTypes);

    if (componentTypes.includes("street_number")) parts.street = [long, parts.street].filter(Boolean).join(" ");
    else if (componentTypes.includes("route")) parts.street = [parts.street, long].filter(Boolean).join(" ");
    else if (componentTypes.includes("locality") || componentTypes.includes("postal_town")) parts.city = parts.city || long;
    else if (componentTypes.includes("administrative_area_level_1")) parts.state = parts.state || long;
    else if (componentTypes.includes("country")) parts.country = parts.country || short || long;
    else if (componentTypes.includes("postal_code")) parts.postalCode = parts.postalCode || long;
  }

  return {
    formattedAddress,
    lat,
    lng,
    precision: precisionFromTypes(types),
    provider: "google",
    parts,
  };
}

/** Places API (legacy) : `GET place/details/json`. */
export function parseLegacyPlaceDetails(payload: unknown): PlaceDetails | null {
  const root = asRecord(payload);
  if (typeof root?.status === "string" && root.status !== "OK") return null;

  const result = asRecord(root?.result);
  if (!result) return null;

  const formattedAddress =
    typeof result.formatted_address === "string" ? result.formatted_address : "";
  const location = asRecord(asRecord(result.geometry)?.location);
  const lat = readNumber(location?.lat);
  const lng = readNumber(location?.lng);
  if (formattedAddress.length === 0 || lat === null || lng === null) return null;

  const parts = { ...EMPTY_PARTS };
  const types: string[] = [];

  for (const component of asArray(result.address_components)) {
    const record = asRecord(component);
    if (!record) continue;
    const long = typeof record.long_name === "string" ? record.long_name : "";
    const short = typeof record.short_name === "string" ? record.short_name : "";
    const componentTypes = asArray(record.types).filter(
      (type): type is string => typeof type === "string",
    );
    types.push(...componentTypes);

    if (componentTypes.includes("street_number")) parts.street = [long, parts.street].filter(Boolean).join(" ");
    else if (componentTypes.includes("route")) parts.street = [parts.street, long].filter(Boolean).join(" ");
    else if (componentTypes.includes("locality") || componentTypes.includes("postal_town")) parts.city = parts.city || long;
    else if (componentTypes.includes("administrative_area_level_1")) parts.state = parts.state || long;
    else if (componentTypes.includes("country")) parts.country = parts.country || short || long;
    else if (componentTypes.includes("postal_code")) parts.postalCode = parts.postalCode || long;
  }

  return {
    formattedAddress,
    lat,
    lng,
    precision: precisionFromTypes(types),
    provider: "google",
    parts,
  };
}

/** Raison lisible d'un refus Google (jamais de clé ni de payload brut). */
export function describePlacesFailure(payload: unknown, status: number): string {
  const root = asRecord(payload);
  const error = asRecord(root?.error);

  // Places API (New) → error.status ; Places API (legacy) → status racine.
  const apiStatus =
    (typeof error?.status === "string" ? error.status : "") ||
    (typeof root?.status === "string" ? root.status : "");

  const message =
    (typeof error?.message === "string" ? error.message : "") ||
    (typeof root?.error_message === "string" ? root.error_message : "");

  const clean = [apiStatus, message]
    .filter((part) => part.length > 0)
    .join(" — ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 160);

  return clean.length > 0 ? `HTTP ${status} — ${clean}` : `HTTP ${status}`;
}
