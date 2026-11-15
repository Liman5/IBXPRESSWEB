/**
 * IBXpress – Cartes : client partagé web / mobile (AUCUNE clé ici).
 *
 * Le web et le mobile n'appellent QUE le backend IBXpress. La clé du
 * fournisseur d'itinéraire reste sur le serveur.
 *
 * Économie de requêtes (exigence forte) :
 *   * `createDebouncer` : ≥ 400 ms par défaut ;
 *   * `createAbortableAutocomplete` : annule la requête précédente dès qu'une
 *     nouvelle frappe arrive (aucune réponse obsolète, aucune requête inutile) ;
 *   * `MIN_QUERY_LENGTH = 3` : rien n'est envoyé en dessous.
 */

import type { AutocompleteSuggestion, GeoPoint, RouteResult } from "./types";

export const MIN_QUERY_LENGTH = 3;
export const AUTOCOMPLETE_DEBOUNCE_MS = 400;

export interface ApiError {
  code: string;
  message: string;
  status: number;
}

async function readJson(response: Response): Promise<Record<string, unknown>> {
  try {
    return (await response.json()) as Record<string, unknown>;
  } catch {
    return {};
  }
}

function errorFrom(response: Response, body: Record<string, unknown>): ApiError {
  const message = typeof body.message === "string" ? body.message : "Service de carte indisponible.";
  const code = typeof body.code === "string" ? body.code : "upstream";
  return { code, message, status: response.status };
}

/** Itinéraire entre deux points (résultat mis en cache côté serveur). */
export async function requestRoute(
  origin: GeoPoint,
  destination: GeoPoint,
  options: { leg?: "pickup" | "dropoff"; signal?: AbortSignal } = {},
): Promise<RouteResult> {
  const response = await fetch("/api/maps/route", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ origin, destination, leg: options.leg ?? null }),
    signal: options.signal,
    cache: "no-store",
  });

  const body = await readJson(response);
  if (!response.ok) throw errorFrom(response, body);
  return body as unknown as RouteResult;
}

export async function requestGeocode(query: string, signal?: AbortSignal): Promise<{ label: string; lat: number; lng: number }[]> {
  const response = await fetch(`/api/maps/geocode?q=${encodeURIComponent(query)}`, { signal, cache: "no-store" });
  const body = await readJson(response);
  if (!response.ok) throw errorFrom(response, body);
  return (body.results as { label: string; lat: number; lng: number }[]) ?? [];
}

export async function requestAutocomplete(query: string, signal?: AbortSignal): Promise<AutocompleteSuggestion[]> {
  if (query.trim().length < MIN_QUERY_LENGTH) return [];
  const response = await fetch(`/api/maps/autocomplete?q=${encodeURIComponent(query.trim())}`, { signal, cache: "no-store" });
  const body = await readJson(response);
  if (!response.ok) return [];
  return (body.suggestions as AutocompleteSuggestion[]) ?? [];
}

/** Debounce générique (wrapper d'horloge injectable → testable). */
export function createDebouncer<T extends unknown[]>(
  fn: (...args: T) => void,
  delayMs: number = AUTOCOMPLETE_DEBOUNCE_MS,
): { call: (...args: T) => void; cancel: () => void } {
  let timer: ReturnType<typeof setTimeout> | null = null;

  return {
    call: (...args: T) => {
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => {
        timer = null;
        fn(...args);
      }, delayMs);
    },
    cancel: () => {
      if (timer) clearTimeout(timer);
      timer = null;
    },
  };
}

/**
 * Autocomplétion protégée : annule la requête précédente, ignore les réponses
 * obsolètes et n'envoie rien sous 3 caractères.
 */
export function createAbortableAutocomplete(
  onResults: (suggestions: AutocompleteSuggestion[]) => void,
  onError?: (error: ApiError) => void,
) {
  let controller: AbortController | null = null;
  let seq = 0;

  return {
    async run(query: string): Promise<void> {
      const text = query.trim();
      if (text.length < MIN_QUERY_LENGTH) {
        controller?.abort();
        controller = null;
        onResults([]);
        return;
      }

      controller?.abort();
      controller = new AbortController();
      const current = ++seq;

      try {
        const suggestions = await requestAutocomplete(text, controller.signal);
        if (current !== seq) return; /* réponse obsolète */
        onResults(suggestions);
      } catch (error) {
        const aborted = error instanceof Error && error.name === "AbortError";
        if (aborted || current !== seq) return;
        onError?.({ code: "upstream", message: "Suggestions indisponibles.", status: 0 });
        onResults([]);
      }
    },
    cancel(): void {
      controller?.abort();
      controller = null;
    },
  };
}
