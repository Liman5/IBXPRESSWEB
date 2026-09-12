"use client";

/**
 * IBXpress – Livraison : client HTTP des composants vendeur.
 *
 * Toutes les requêtes ajoutent le jeton de session Supabase en en-tête
 * `Authorization: Bearer <token>`. Le serveur vérifie ce jeton : si le
 * composant est utilisé hors connexion, l'appel échoue en 401 et l'interface
 * bascule en mode dégradé (localStorage) — jamais en écriture silencieuse.
 *
 * Aucune clé secrète n'est utilisée ici : seul le jeton de l'utilisateur.
 */

import { supabase } from "../supabaseClient";
import type {
  ApiEnvelope,
  DeliveryApiResult,
  LocationDeclarationResponse,
  MissionTrackingResponse,
  RecordLocationResponse,
} from "./apiTypes";

export async function getAccessToken(): Promise<string | null> {
  if (!supabase) return null;
  try {
    const { data } = await supabase.auth.getSession();
    return data?.session?.access_token ?? null;
  } catch {
    return null;
  }
}

export async function deliveryApiFetch<T>(
  path: string,
  init: RequestInit = {},
): Promise<DeliveryApiResult<T>> {
  const token = await getAccessToken();
  const headers = new Headers(init.headers);
  headers.set("Content-Type", "application/json");
  if (token) headers.set("Authorization", `Bearer ${token}`);

  let response: Response;
  try {
    response = await fetch(path, { ...init, headers, cache: "no-store" });
  } catch {
    return { ok: false, status: 0, error: "Réseau indisponible." };
  }

  let payload: ApiEnvelope<T> | null = null;
  try {
    payload = (await response.json()) as ApiEnvelope<T>;
  } catch {
    payload = null;
  }

  if (!response.ok || !payload || payload.ok !== true) {
    return {
      ok: false,
      status: response.status,
      error: payload?.error ?? `Erreur ${response.status}`,
      details: payload?.details,
    };
  }

  return { ok: true, data: payload.data as T };
}

/** Extrait un message lisible d'une liste d'erreurs de validation. */
export function formatApiDetails(details: unknown): string {
  if (Array.isArray(details)) {
    return details.filter((item) => typeof item === "string").join(" · ");
  }
  return "";
}

/* ─────────────────── Suivi de position (§15, §16) ───────────────────────── */

export interface DriverCoordinates {
  lat: number;
  lng: number;
  accuracy?: number | null;
  speed?: number | null;
  heading?: number | null;
}

/** Transmet un point de position pour une mission ACTIVE du livreur. */
export async function postDriverLocation(
  missionId: string,
  coords: DriverCoordinates,
): Promise<DeliveryApiResult<RecordLocationResponse>> {
  return deliveryApiFetch<RecordLocationResponse>("/api/delivery/driver/locations", {
    method: "POST",
    body: JSON.stringify({ missionId, ...coords }),
  });
}

/**
 * Déclare la localisation perdue (`unavailable: true`) ou rétablie
 * (`unavailable: false`, avec un point frais NON stocké côté serveur).
 */
export async function declareDriverLocation(
  missionId: string,
  payload:
    | { unavailable: true; reason?: string | null }
    | { unavailable: false; lat: number; lng: number; accuracy?: number | null },
): Promise<DeliveryApiResult<LocationDeclarationResponse>> {
  return deliveryApiFetch<LocationDeclarationResponse>(
    `/api/delivery/driver/missions/${missionId}/location`,
    { method: "POST", body: JSON.stringify(payload) },
  );
}

/** Suivi d'une mission (position arrondie pour les clients, exacte pour l'admin). */
export async function fetchMissionTracking(
  missionId: string,
): Promise<DeliveryApiResult<MissionTrackingResponse>> {
  return deliveryApiFetch<MissionTrackingResponse>(
    `/api/delivery/missions/${missionId}/location`,
  );
}

/**
 * Envoi d'un fichier (multipart). On ne fixe PAS `Content-Type` : le navigateur
 * doit générer la frontière multipart lui-même.
 */
export async function deliveryApiUpload<T>(
  path: string,
  formData: FormData,
): Promise<DeliveryApiResult<T>> {
  const token = await getAccessToken();
  const headers = new Headers();
  if (token) headers.set("Authorization", `Bearer ${token}`);

  let response: Response;
  try {
    response = await fetch(path, { method: "POST", body: formData, headers, cache: "no-store" });
  } catch {
    return { ok: false, status: 0, error: "Réseau indisponible." };
  }

  let payload: ApiEnvelope<T> | null = null;
  try {
    payload = (await response.json()) as ApiEnvelope<T>;
  } catch {
    payload = null;
  }

  if (!response.ok || !payload || payload.ok !== true) {
    return {
      ok: false,
      status: response.status,
      error: payload?.error ?? `Erreur ${response.status}`,
      details: payload?.details,
    };
  }

  return { ok: true, data: payload.data as T };
}
