"use client";

/**
 * IBXpress – Live shopping : appels HTTP du navigateur.
 *
 * Un seul endroit pour les routes du live. Le jeton de session est renouvelle
 * s'il est sur le point d'expirer (`getFreshAccessToken`) : sans cela, un
 * vendeur qui ouvre son live apres une veille de telephone recevrait un 401
 * alors qu'il est bien connecte.
 *
 * Aucune cle LiveKit ne transite ici : le serveur renvoie uniquement un jeton
 * signe de courte duree.
 */

import { getFreshAccessToken } from "../auth/accessToken";
import { supabase } from "../supabaseClient";

export interface ApiResult<T> {
  ok: boolean;
  data?: T;
  reason?: string;
  status: number;
}

interface RequestOptions {
  method?: "GET" | "POST" | "PATCH" | "DELETE";
  body?: unknown;
  /** true = connexion obligatoire (aucune requete sans jeton). */
  auth?: boolean;
}

async function headersFor(auth: boolean): Promise<Record<string, string> | null> {
  const base: Record<string, string> = { "Content-Type": "application/json" };

  if (!supabase) return auth ? null : base;
  const token = await getFreshAccessToken();
  if (!token) return auth ? null : base;

  return { ...base, Authorization: `Bearer ${token}` };
}

export async function liveApi<T>(
  path: string,
  options: RequestOptions = {},
): Promise<ApiResult<T>> {
  const auth = options.auth === true;
  const headers = await headersFor(auth);
  if (!headers) {
    return {
      ok: false,
      status: 401,
      reason: "Connectez-vous pour continuer.",
    };
  }

  try {
    const response = await fetch(path, {
      method: options.method ?? "GET",
      headers,
      cache: "no-store",
      body: options.body === undefined ? undefined : JSON.stringify(options.body),
    });

    const payload = await response.json().catch(() => null);
    if (!response.ok || !payload?.ok) {
      return {
        ok: false,
        status: response.status,
        reason: payload?.error || `Erreur ${response.status}`,
      };
    }

    return { ok: true, status: response.status, data: (payload.data ?? null) as T };
  } catch {
    return {
      ok: false,
      status: 0,
      reason: "Serveur injoignable. Vérifiez votre connexion puis réessayez.",
    };
  }
}

/* ─────────────────────────────── Types ──────────────────────────────────── */

export interface LiveProduct {
  id: string;
  name: string;
  price: number;
  stock: number;
  imageUrl: string | null;
  isActive: boolean;
}

export interface LiveSession {
  id: string;
  title: string;
  status: "live" | "ended" | "blocked";
  roomName: string;
  productId: string | null;
  featured: LiveProduct | null;
  startedAt: string;
  endedAt: string | null;
  endedReason: string | null;
  viewerPeak: number;
  reportedCount: number;
  seller: { id: string; shopName: string; logoUrl: string | null };
  viewerCount?: number | null;
  /** Annonce mobile du vendeur (texte + position relative 0..1). */
  overlay?: LiveOverlay | null;
  /** Tableau de tailles du live (texte) et étiquettes fixes. */
  sizeGuide?: string;
  labels?: string[];
  /** Photo et clip choisis pour le direct (médias du produit présenté). */
  productImageUrl?: string | null;
  clipUrl?: string | null;
}

/** Annonce mobile du vendeur : texte déplaçable sur la vidéo. */
export interface LiveOverlay {
  text: string;
  x: number;
  y: number;
  visible: boolean;
}

export interface LiveChatEntry {
  id: string;
  liveId: string;
  authorId: string;
  authorName: string;
  isSeller: boolean;
  body: string;
  createdAt: string;
}

export interface LiveToken {
  token: string;
  url: string;
  role: "publisher" | "viewer";
  identity: string;
  displayName: string;
  expiresIn: number;
  isOwner: boolean;
  live: LiveSession;
}

export interface SellerProductRow {
  id: string;
  name: string;
  price: number;
  stock: number;
  is_active?: boolean;
  image_url?: string | null;
}

/* ─────────────────────────────── Routes ─────────────────────────────────── */

export function loadLives() {
  return liveApi<{ lives: LiveSession[] }>("/api/live");
}

export interface LiveProductMedia {
  images: string[];
  videoUrl: string | null;
}

export interface LiveCoupon {
  id: string;
  code: string;
  discount: number;
  minOrder: number;
  maxUses: number | null;
  maxUsesPerBuyer: number;
  usedCount: number;
  remaining: number | null;
  isActive: boolean;
  endsAt: string | null;
  /** Fin de validité à l'heure près (compte à rebours). */
  expiresAt: string | null;
}

export interface LiveOrderItem {
  productId: string | null;
  name: string;
  quantity: number;
  unitPrice: number;
  totalPrice: number;
}

export interface LiveOrder {
  id: string;
  createdAt: string;
  status: string;
  totalAmount: number;
  discountAmount: number;
  currency: string;
  promoCode: string | null;
  buyerName: string;
  items: LiveOrderItem[];
}

export interface LiveOrderSummary {
  orderCount: number;
  itemCount: number;
  revenue: number;
  discountTotal: number;
  currency: string;
}

/** Coupon visible par les spectateurs (null si aucun coupon actif). */
export function loadLiveCoupon(liveId: string) {
  return liveApi<{ coupon: LiveCoupon | null }>(
    `/api/live/${encodeURIComponent(liveId)}/coupons`,
  );
}

/** Coupons du live avec compteurs (vendeur propriétaire). */
export function loadMyLiveCoupons(liveId: string) {
  return liveApi<{ coupons: LiveCoupon[] }>(
    `/api/live/${encodeURIComponent(liveId)}/coupons/mine`,
    { auth: true },
  );
}

export function createLiveCoupon(
  liveId: string,
  input: {
    code: string;
    discount: number;
    maxUses?: number | null;
    minOrder?: number;
    durationMinutes?: number | null;
  },
) {
  return liveApi<{ coupon: LiveCoupon }>(
    `/api/live/${encodeURIComponent(liveId)}/coupons`,
    { method: "POST", auth: true, body: input },
  );
}

export function disableLiveCoupon(liveId: string, couponId: string) {
  return liveApi<{ disabled: boolean }>(
    `/api/live/${encodeURIComponent(liveId)}/coupons/${encodeURIComponent(couponId)}`,
    { method: "DELETE", auth: true },
  );
}

/** Commandes passées pendant le live (vendeur propriétaire). */
export function loadLiveOrders(liveId: string) {
  return liveApi<{ orders: LiveOrder[]; summary: LiveOrderSummary }>(
    `/api/live/${encodeURIComponent(liveId)}/orders`,
    { auth: true },
  );
}

/** Total de « j'aime » d'un live (compteur en mémoire côté serveur). */
export function loadLiveLikes(liveId: string) {
  return liveApi<{ total: number }>(`/api/live/${encodeURIComponent(liveId)}/likes`);
}

/** Ajoute un « j'aime » (compte ou invité : `guestId` sert à la cadence). */
export function sendLiveLike(liveId: string, guestId?: string | null) {
  return liveApi<{ total: number }>(`/api/live/${encodeURIComponent(liveId)}/likes`, {
    method: "POST",
    body: guestId ? { guestId } : {},
  });
}

export function loadLive(liveId: string) {
  return liveApi<{ live: LiveSession; product: LiveProduct | null; media?: LiveProductMedia }>(
    `/api/live/${encodeURIComponent(liveId)}`,
  );
}

export function startLiveSession(title: string) {
  return liveApi<{ live: LiveSession; resumed: boolean }>("/api/live", {
    method: "POST",
    auth: true,
    body: { title },
  });
}

export function requestLiveToken(liveId: string, as: "publisher" | "viewer" = "viewer") {
  return liveApi<LiveToken>(`/api/live/${encodeURIComponent(liveId)}/token`, {
    method: "POST",
    auth: false,
    body: { as },
  });
}

export function endLiveSession(liveId: string, reason?: string) {
  return liveApi<{ live: LiveSession }>(`/api/live/${encodeURIComponent(liveId)}/end`, {
    method: "POST",
    auth: true,
    body: reason ? { reason } : {},
  });
}

export function featureLiveProduct(liveId: string, productId: string | null) {
  return liveApi<{ product: LiveProduct | null }>(
    `/api/live/${encodeURIComponent(liveId)}/featured`,
    { method: "POST", auth: true, body: { productId } },
  );
}

export function loadLiveMessages(liveId: string, after?: string) {
  const query = after ? `?after=${encodeURIComponent(after)}` : "";
  return liveApi<{ messages: LiveChatEntry[]; pinned: LiveChatEntry | null }>(
    `/api/live/${encodeURIComponent(liveId)}/messages${query}`,
  );
}

/** Épingle un message du chat (`null` retire l'épinglage). Vendeur uniquement. */
export function pinLiveMessage(liveId: string, messageId: string | null) {
  return liveApi<{ pinned: LiveChatEntry | null }>(
    `/api/live/${encodeURIComponent(liveId)}/pin`,
    { method: "POST", auth: true, body: { messageId } },
  );
}

/**
 * Envoie un message. `guestId` est fourni quand la personne n'est PAS connectée :
 * le serveur applique alors une cadence plus stricte (1 message / 5 s).
 */
export function sendLiveMessage(liveId: string, body: string, guestId?: string | null) {
  return liveApi<{ message: LiveChatEntry }>(
    `/api/live/${encodeURIComponent(liveId)}/messages`,
    { method: "POST", body: guestId ? { body, guestId } : { body } },
  );
}

/**
 * Publie / déplace l'annonce mobile du vendeur, ou la retire (`null`).
 * Réservé au propriétaire du live (vérifié côté serveur).
 */
export function setLiveOverlay(liveId: string, overlay: LiveOverlay | null) {
  return liveApi<{ overlay: LiveOverlay | null }>(
    `/api/live/${encodeURIComponent(liveId)}/overlay`,
    { method: "POST", auth: true, body: overlay === null ? { overlay: null } : overlay },
  );
}

/** Fiche produit du live : tailles + étiquettes (vendeur propriétaire). */
export function setLivePresentation(
  liveId: string,
  presentation: {
    sizeGuide: string;
    labels: string[];
    productImageUrl?: string | null;
    clipUrl?: string | null;
  },
) {
  return liveApi<{
    sizeGuide: string;
    labels: string[];
    productImageUrl: string | null;
    clipUrl: string | null;
  }>(`/api/live/${encodeURIComponent(liveId)}/presentation`, {
    method: "POST",
    auth: true,
    body: presentation,
  });
}

export function removeLiveMessage(liveId: string, messageId: string) {
  return liveApi<{ messageId: string }>(
    `/api/live/${encodeURIComponent(liveId)}/messages/${encodeURIComponent(messageId)}`,
    { method: "DELETE", auth: true },
  );
}

export function blockLiveViewer(liveId: string, userId: string, reason?: string) {
  return liveApi<{ banned: boolean }>(`/api/live/${encodeURIComponent(liveId)}/ban`, {
    method: "POST",
    auth: true,
    body: { userId, reason },
  });
}

export function reportCurrentLive(
  liveId: string,
  reason: "contenu" | "arnaque" | "mineur" | "autre",
  details?: string,
) {
  return liveApi<{ reported: boolean }>(`/api/live/${encodeURIComponent(liveId)}/report`, {
    method: "POST",
    body: { reason, details },
  });
}

/** Produits de la boutique du vendeur connecte (memes donnees que « Ma boutique »). */
export function loadSellerProducts() {
  return liveApi<{ products: SellerProductRow[] }>("/api/seller/products?withMedia=1", {
    auth: true,
  });
}

/* ─────────────────── Administration : clusters média ─────────────────────── */

export interface AdminLiveCluster {
  id: string;
  name: string;
  slug: string;
  provider: string;
  region: string | null;
  status: "ACTIVE" | "DRAINING" | "MAINTENANCE" | "UNAVAILABLE" | "DISABLED";
  selectionMode: "AUTO" | "MANUAL";
  livekitUrl: string | null;
  isEnabled: boolean;
  isDefault: boolean;
  priority: number;
  capacityWeight: number;
  activeLives: number;
}

export function loadAdminLiveClusters() {
  return liveApi<{ clusters: AdminLiveCluster[]; available: boolean }>("/api/admin/live/clusters", {
    auth: true,
  });
}

export function updateAdminLiveCluster(
  clusterId: string,
  patch: Partial<{
    status: AdminLiveCluster["status"];
    isEnabled: boolean;
    isDefault: boolean;
    priority: number;
    capacityWeight: number;
    name: string;
    livekitUrl: string | null;
    region: string | null;
  }>,
) {
  return liveApi<{ cluster: AdminLiveCluster }>(
    `/api/admin/live/clusters/${encodeURIComponent(clusterId)}`,
    { method: "PATCH", auth: true, body: patch },
  );
}

/* ─────────────────────────── Administration ─────────────────────────────── */

export function loadAdminLives() {
  return liveApi<{ live: LiveSession[]; recent: LiveSession[] }>("/api/admin/live", {
    auth: true,
  });
}

export function adminStopLive(liveId: string, reason?: string) {
  return liveApi<{ live: LiveSession }>(
    `/api/admin/live/${encodeURIComponent(liveId)}/stop`,
    { method: "POST", auth: true, body: reason ? { reason } : {} },
  );
}


