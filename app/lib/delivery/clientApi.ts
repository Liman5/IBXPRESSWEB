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

import { getFreshAccessToken, refreshAccessToken } from "../auth/accessToken";
import type {
  ApiEnvelope,
  DeliveryApiResult,
  LocationDeclarationResponse,
  MissionRouteResponse,
  MissionTrackingResponse,
  RecordLocationResponse,
} from "./apiTypes";

/**
 * Jeton de session UTILISABLE MAINTENANT (renouvelé s'il était sur le point
 * d'expirer). Voir `lib/auth/accessToken.ts` : c'est ce qui évite d'envoyer un
 * jeton périmé après une mise en veille de l'onglet — la cause des
 * « Connectez-vous » injustifiés alors que la personne EST connectée.
 */
export async function getAccessToken(): Promise<string | null> {
  return getFreshAccessToken();
}

export async function deliveryApiFetch<T>(
  path: string,
  init: RequestInit = {},
): Promise<DeliveryApiResult<T>> {
  let token = await getAccessToken();

  const send = async (authToken: string | null): Promise<Response> => {
    const headers = new Headers(init.headers);
    if(!(init.body instanceof FormData))headers.set("Content-Type", "application/json");
    if (authToken) headers.set("Authorization", `Bearer ${authToken}`);
    return fetch(path, { ...init, headers, cache: "no-store" });
  };

  let response: Response;
  try {
    response = await send(token);

    /*
     * 401 alors qu'une session existe : le jeton a expiré pendant que l'onglet
     * dormait. On renouvelle UNE fois et on rejoue la requête — l'utilisateur ne
     * voit plus « connectez-vous » sans raison.
     */
    if (response.status === 401 && token) {
      const refreshed = await refreshAccessToken();
      if (refreshed && refreshed !== token) {
        token = refreshed;
        response = await send(token);
      }
    }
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

/** Itinéraire d'une mission (mêmes données que le mobile, §4/§16). */
export interface MissionRouteRequestOptions {
  leg?: "pickup" | "dropoff";
  /**
   * `false` = rafraîchir les POSITIONS sans calculer de trajet : aucun appel
   * Google n'est effectué (économie de quota, §13).
   */
  withRoute?: boolean;
}

/** Statuts pour lesquels le colis est déjà collecté : l'étape utile est le client. */
const ROUTE_COLLECTED_STATUSES = new Set([
  "picked_up",
  "in_transit",
  "driver_arrived_delivery",
  "delivery_verification",
  "delivered",
]);

/** Étape pertinente selon le statut (règle identique côté mobile). */
export function defaultRouteLegForStatus(status: string): "pickup" | "dropoff" {
  return ROUTE_COLLECTED_STATUSES.has(status) ? "dropoff" : "pickup";
}

/**
 * Itinéraire + positions d'une expédition (§4, §16).
 *
 * Le tracé est calculé par le SERVEUR (Routes API) puis transmis DÉJÀ DÉCODÉ :
 * le navigateur n'embarque aucune clé Google, aucune bibliothèque de géométrie,
 * et le Web comme le mobile consomment ce même endpoint.
 */
export async function fetchMissionRoute(
  missionId: string,
  options: MissionRouteRequestOptions = {},
): Promise<DeliveryApiResult<MissionRouteResponse>> {
  const leg = options.leg === "pickup" ? "pickup" : "dropoff";
  const withRoute = options.withRoute === false ? "0" : "1";
  return deliveryApiFetch<MissionRouteResponse>(
    `/api/delivery/missions/${missionId}/route?leg=${leg}&route=${withRoute}`,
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

/* ───────────────────── Options de livraison (checkout) ───────────────────── */

export interface DeliveryOptionView {
  sellerId: string;
  mode: string;
  rateId: string | null;
  rateModel: string;
  priceKind: "fixed" | "estimated" | "quote";
  amount: number | null;
  currency: string;
  breakdown: { label: string; amount: number }[];
  free: boolean;
  distanceKm: number | null;
  distanceLabel: string | null;
  durationMinutes: number | null;
  approximateDistance: boolean;
  available: boolean;
  label: string;
  details: string;
}

export interface SellerDeliveryOptionsView {
  sellerId: string;
  /** Produits du panier appartenant à ce vendeur (regroupement par vendeur). */
  productIds?: string[];
  shopName: string | null;
  currency: string;
  /** Pays d'expédition du vendeur : proposé comme pays de livraison possible. */
  countryCode?: string;
  pickupCity: string | null;
  /** Le vendeur accepte-t-il le paiement à la livraison ? */
  acceptsCod?: boolean;
  /** Le vendeur préfère-t-il donner son prix lui-même ? */
  requiresQuote?: boolean;
  /** Zones desservies AVEC leur tarif : le client voit et choisit la sienne. */
  zones?: {
    id: string;
    name: string;
    amount: number | null;
    currency: string;
    priceKind: "fixed" | "estimated" | "quote";
    matched: boolean;
  }[];
  distance: { distanceKm: number; durationMinutes: number | null; label: string; approximate: boolean } | null;
  servesDestination: boolean;
  reason: string | null;
  options: DeliveryOptionView[];
}

export interface DeliveryCountryView {
  countryCode: string;
  name: string;
  currency: string;
  isActive: boolean;
}

/**
 * Pays que l'application dessert réellement (`delivery_countries`). Route
 * publique, en lecture seule : on n'invente jamais une liste de pays.
 */
export async function fetchDeliveryCountries(): Promise<
  DeliveryApiResult<{ countries: DeliveryCountryView[]; activeCountries: string[] }>
> {
  return deliveryApiFetch<{ countries: DeliveryCountryView[]; activeCountries: string[] }>(
    "/api/delivery/catalog",
  );
}

/**
 * Options de livraison des vendeurs du panier, pour l'adresse choisie.
 * Le serveur relit les prix des articles et les tarifs : le navigateur ne
 * fournit aucun montant.
 */
export async function fetchDeliveryOptions(params: {
  items: { productId: string; quantity: number }[];
  addressId: string;
  /** Pays de livraison choisi par le client, vendeur par vendeur (spec §6). */
  countryBySeller?: Record<string, string>;
}): Promise<DeliveryApiResult<{ destination: unknown; sellers: SellerDeliveryOptionsView[] }>> {
  return deliveryApiFetch<{ destination: unknown; sellers: SellerDeliveryOptionsView[] }>(
    "/api/delivery/options",
    { method: "POST", body: JSON.stringify(params) },
  );
}

/* ─────────────── Devis de livraison (proposition / acceptation) ─────────────── */

/**
 * Prix de livraison « sur devis » :
 *   * `propose` — le vendeur propose un montant ;
 *   * `accept`  — le client accepte (c'est alors que le montant est facturé) ;
 *   * `decline` — le client refuse : le devis repart en attente.
 */
export async function orderDeliveryQuoteAction(
  orderId: string,
  payload:
    | { action: "propose"; sellerId: string; amount: number }
    | { action: "accept"; sellerId: string }
    | { action: "decline"; sellerId: string; reason?: string | null },
): Promise<
  DeliveryApiResult<{
    amount: number | null;
    currency: string;
    status?: string;
    totalAmount?: number;
  }>
> {
  return deliveryApiFetch<{
    amount: number | null;
    currency: string;
    status?: string;
    totalAmount?: number;
  }>(`/api/orders/${encodeURIComponent(orderId)}/delivery`, {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

/* ───────────────── Checkout multi-vendeurs (paiement global) ───────────────── */

export interface CheckoutOrderView {
  id: string;
  sellerId?: string;
  totalAmount: number;
  currency: string;
  status: string;
  items: { id: string; productId: string; productName: string; quantity: number; unitPrice: number; lineTotal: number; sellerId?: string | null; imageUrl?: string | null }[];
  delivery?: {
    sellerId: string;
    mode: string;
    label: string;
    priceKind: string;
    amount: number | null;
    currency: string;
    status: string;
    details: string;
  } | null;
}

export interface CheckoutResultView {
  group: {
    id: string;
    currency: string;
    totalAmount: number;
    discountAmount: number;
    promoCode: string | null;
    status: string;
    paymentMethod: string | null;
  } | null;
  orders: CheckoutOrderView[];
  paymentStatus: string;
  deliveryQuotePending: boolean;
  /**
   * Paiement par le SOLDE IBX (moyen `wallet`) : état renvoyé par le serveur.
   *
   *   * `paid: true`  → le solde a été débité EXACTEMENT du total du panier ;
   *   * `paid: false` → rien n'a été débité, et `shortfall` indique le montant
   *     qui manque au client (les commandes restent à régler).
   *
   * `null` quand un autre moyen de paiement a été choisi.
   */
  wallet: {
    ok: boolean;
    paid: boolean;
    errors: string[];
    available: number;
    needed: number;
    shortfall: number;
  } | null;
}

import { currentCheckoutKey, resetCheckoutKey } from "../orders/clientCheckoutKey";

/**
 * Checkout : UN paiement global, UNE commande par vendeur.
 * Le serveur recalcule tout (articles, livraisons, remise).
 *
 * IDEMPOTENCE : la clé est stable pendant toute l'opération (double clic,
 * timeout, réponse perdue) et renouvelée après un succès confirmé.
 */
export async function createCheckout(payload: {
  items: { productId: string; quantity: number; variantId?: string | null }[];
  addressId: string;
  deliveries: { sellerId: string; mode: string }[];
  paymentMethod?: string | null;
  promoCode?: string | null;
  note?: string | null;
  idempotencyKey?: string;
}): Promise<DeliveryApiResult<CheckoutResultView>> {
  const result = await deliveryApiFetch<CheckoutResultView>("/api/checkout", {
    method: "POST",
    body: JSON.stringify({
      ...payload,
      idempotencyKey: payload.idempotencyKey ?? currentCheckoutKey(),
    }),
  });

  /* Succès confirmé : le prochain achat repartira avec une clé neuve. */
  if (result.ok) resetCheckoutKey();
  return result;
}

export async function locateForDeparture(id:string){
 if(!navigator.geolocation)return false;
 const point=await new Promise<GeolocationPosition|null>(resolve=>navigator.geolocation.getCurrentPosition(resolve,()=>resolve(null),{enableHighAccuracy:true,timeout:15000,maximumAge:0}));
 if(!point||point.coords.accuracy>100||Date.now()-point.timestamp>30000)return false;
 return (await postDriverLocation(id,{lat:point.coords.latitude,lng:point.coords.longitude,accuracy:point.coords.accuracy})).ok
}
