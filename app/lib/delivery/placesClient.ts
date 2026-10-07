"use client";

/**
 * IBXpress – client des suggestions d'adresse (`/api/maps/places`).
 *
 * Le navigateur n'appelle JAMAIS Google : il interroge le serveur IBXpress, qui
 * choisit l'API (Places API legacy pour le web, Places API (New) pour le mobile)
 * et garde la clé. Ce module ne fait que transporter et normaliser.
 *
 * Aucune exception n'est levée : une panne renvoie `ok: false` avec un message
 * affichable — le formulaire reste utilisable en saisie libre.
 */

import { getAccessToken } from "./clientApi";
import type { PlaceAddressParts, PlaceSuggestion } from "./maps/places";

export type { PlaceAddressParts, PlaceSuggestion };

/**
 * Longueur minimale d'une recherche. Miroir de la constante serveur
 * (`maps/places.ts`) : l'interface évite ainsi d'appeler pour rien.
 */
export const PLACES_MIN_QUERY_LENGTH = 3;

export interface PlacesSuggestionsResult {
  ok: boolean;
  suggestions: PlaceSuggestion[];
  /** Google a-t-il répondu ? (false = suggestions IBXpress seulement) */
  googleOk: boolean;
  /** Explication affichable quand `googleOk` est faux. */
  reason: string | null;
  error: string | null;
}

export interface PlacesDetailsResult {
  ok: boolean;
  /** Coordonnées + adresse complète (null si l'API n'a rien donné). */
  place: {
    formattedAddress: string;
    lat: number;
    lng: number;
    precision: string;
    parts: PlaceAddressParts;
  } | null;
  /** Champs à remplir même sans coordonnées (ville desservie, par exemple). */
  parts: PlaceAddressParts | null;
  reason: string | null;
  error: string | null;
}

const EMPTY_SUGGESTIONS: PlacesSuggestionsResult = {
  ok: false,
  suggestions: [],
  googleOk: false,
  reason: null,
  error: null,
};

async function authorizedFetch(path: string, signal?: AbortSignal): Promise<Response | null> {
  const token = await getAccessToken();
  if (!token) return null;
  return fetch(path, { headers: { Authorization: `Bearer ${token}` }, signal });
}

function messageFrom(payload: unknown, fallback: string): string {
  if (typeof payload === "object" && payload !== null) {
    const error = (payload as { error?: unknown }).error;
    if (typeof error === "string" && error.length > 0) return error;
  }
  return fallback;
}

/** Suggestions pendant la saisie. `platform` = "web" ici (le mobile a son propre client). */
export async function fetchPlaceSuggestions(params: {
  query: string;
  country?: string | null;
  platform?: "web" | "mobile";
  signal?: AbortSignal;
}): Promise<PlacesSuggestionsResult> {
  const search = new URLSearchParams({
    q: params.query.trim(),
    client: params.platform ?? "web",
  });
  if (params.country) search.set("country", params.country.trim().toUpperCase());

  try {
    const response = await authorizedFetch(`/api/maps/places?${search.toString()}`, params.signal);
    if (!response) {
      return { ...EMPTY_SUGGESTIONS, error: "Connectez-vous pour rechercher une adresse." };
    }

    const payload = await response.json().catch(() => null);
    const data = (payload as { data?: Record<string, unknown> } | null)?.data;

    if (!response.ok || !data) {
      return { ...EMPTY_SUGGESTIONS, error: messageFrom(payload, "Recherche indisponible.") };
    }

    const google = data.google as { ok?: boolean; reason?: string | null } | undefined;

    return {
      ok: true,
      suggestions: Array.isArray(data.suggestions)
        ? (data.suggestions as PlaceSuggestion[])
        : [],
      googleOk: google?.ok === true,
      reason: typeof google?.reason === "string" ? google.reason : null,
      error: null,
    };
  } catch {
    return { ...EMPTY_SUGGESTIONS, error: "Serveur injoignable : recherche indisponible." };
  }
}

/** Détails d'une suggestion choisie : coordonnées exactes + champs à remplir. */
export async function fetchPlaceDetails(params: {
  placeId: string;
  platform?: "web" | "mobile";
}): Promise<PlacesDetailsResult> {
  const search = new URLSearchParams({
    placeId: params.placeId,
    client: params.platform ?? "web",
  });

  try {
    const response = await authorizedFetch(`/api/maps/places?${search.toString()}`);
    if (!response) {
      return {
        ok: false,
        place: null,
        parts: null,
        reason: null,
        error: "Connectez-vous pour utiliser cette suggestion.",
      };
    }

    const payload = await response.json().catch(() => null);
    const data = (payload as { data?: Record<string, unknown> } | null)?.data;

    if (!response.ok || !data) {
      return {
        ok: false,
        place: null,
        parts: null,
        reason: null,
        error: messageFrom(payload, "Détails indisponibles."),
      };
    }

    const place = (data.place ?? null) as PlacesDetailsResult["place"];
    const parts = (data.parts ?? place?.parts ?? null) as PlaceAddressParts | null;

    return {
      ok: true,
      place,
      parts: parts ?? null,
      reason: typeof data.reason === "string" ? data.reason : null,
      error: null,
    };
  } catch {
    return {
      ok: false,
      place: null,
      parts: null,
      reason: null,
      error: "Serveur injoignable : détails indisponibles.",
    };
  }
}
