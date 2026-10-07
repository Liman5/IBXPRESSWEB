"use client";

/**
 * IBXpress – client de la boutique du vendeur (`/my-shop`).
 *
 * Ces réglages vivaient uniquement dans le `localStorage` du navigateur : la
 * vitrine était perdue au vidage du cache et invisible depuis l'application
 * mobile. Ils sont maintenant synchronisés avec `seller_shop_settings` et
 * `seller_promos` (migrations 28 et 32) via les routes serveur :
 *   GET/POST   /api/seller/shop
 *   GET/POST   /api/seller/promos   (DELETE ?promoId=…)
 *
 * Le `localStorage` reste utilisé comme cache local : si le vendeur n'est pas
 * connecté, la page fonctionne exactement comme avant (et le signale).
 */

import { getFreshAccessToken } from "../auth/accessToken";
import { supabase } from "../supabaseClient";

const UUID_RE = /^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$/;

async function authHeaders() {
  if (!supabase) return null;
  // Jeton FRAIS : même correctif que partout (voir lib/auth/accessToken.ts).
  const token = await getFreshAccessToken();
  if (!token) return null;
  return { "Content-Type": "application/json", Authorization: `Bearer ${token}` };
}

async function call(path, options = {}) {
  const headers = await authHeaders();
  if (!headers) return { ok: false, reason: "signed_out" };

  try {
    const response = await fetch(path, { ...options, headers });
    const payload = await response.json().catch(() => null);
    if (!response.ok || !payload?.ok) {
      return { ok: false, reason: payload?.error || `HTTP ${response.status}` };
    }
    // `data` contient les DONNÉES de la réponse ({ shop }, { promos }, { promoId }…),
    // pas l'enveloppe { ok, data, error } : sans ce déballage, les appelants
    // lisaient `result.data.shop` = undefined et écrasaient leur liste par du vide.
    return { ok: true, data: payload.data };
  } catch {
    return { ok: false, reason: "Serveur injoignable" };
  }
}

/* ───────────────────────── Vitrine : correspondance ───────────────────────── */

export function shopToPayload({ shop, settings, delivery }) {
  const photos = (shop.shopPhotos || []).filter(
    (item) => typeof item === "string" && item.length > 0,
  );

  return {
    bannerUrl: shop.banner || null,
  logoUrl: shop.logo || null,
    tagline: shop.tagline || "Bienvenue dans ma boutique",
    theme: shop.theme || "orange",
    tiktokUrl: shop.tiktokUrl || null,
    isLive: shop.isLive === true,
    location: shop.location || null,
    locationUrl: shop.locationUrl || null,
    shopPhotos: photos.slice(0, 6),
    payments: shop.payments || {},
    responseTime: shop.responseTime || null,
    country: shop.country || settings?.country || null,
    countryCode: (settings?.countryCode || "TG").toUpperCase(),
    // Les identifiants NON UUID (produits de démonstration locaux) sont ignorés
    // par le serveur : ils restent visibles localement, jamais inventés en base.
    featuredIds: (shop.featured || []).filter((id) => UUID_RE.test(id)),
    collections: (shop.collections || []).map((collection) => ({
      name: collection.name,
      productIds: (collection.productIds || []).filter((id) => UUID_RE.test(id)),
    })),
    deliveryMinDays: delivery?.minDays ?? null,
    deliveryMaxDays: delivery?.maxDays ?? null,
    deliveryZones: delivery?.zones || null,
    freeDeliveryAbove:
      delivery?.freeAbove === "" || delivery?.freeAbove === undefined
        ? null
        : Number(delivery.freeAbove),
  };
}

/**
 * Réglages serveur → objet `shop` local (l'interface n'a pas besoin de changer).
 */
export function payloadToShop(remote, defaults) {
  return {
    ...defaults,
    banner: remote.bannerUrl || "",
    logo: remote.logoUrl || "",
    tagline: remote.tagline || defaults.tagline,
    theme: remote.theme || defaults.theme,
    featured: remote.featuredIds || [],
    collections: remote.collections || [],
    tiktokUrl: remote.tiktokUrl || "",
    isLive: remote.isLive === true,
    location: remote.location || "",
    locationUrl: remote.locationUrl || "",
    shopPhotos:
      Array.isArray(remote.shopPhotos) && remote.shopPhotos.length > 0
        ? remote.shopPhotos
        : defaults.shopPhotos,
    payments:
      remote.payments && Object.keys(remote.payments).length > 0
        ? remote.payments
        : defaults.payments,
    responseTime: remote.responseTime || defaults.responseTime,
    country: remote.country || "",
    verified: remote.verified === true,
  };
}

export function payloadToDelivery(remote, defaults) {
  return {
    minDays: remote.deliveryMinDays ?? defaults.minDays,
    maxDays: remote.deliveryMaxDays ?? defaults.maxDays,
    zones: remote.deliveryZones || "",
    freeAbove: remote.freeDeliveryAbove === null ? "" : String(remote.freeDeliveryAbove),
  };
}

/**
 * Différentiel entre l'état local et l'état serveur connu.
 *
 * CAUSE DU BUG « la bannière disparaît » : `saveShop` envoyait TOUTE la charge
 * utile, dont `bannerUrl: shop.banner || null`. Si l'état local était encore vide
 * (lecture serveur asynchrone non terminée, ou édition hors session), le serveur
 * écrivait `null` et EFFAÇAIT la bannière en base. On n'envoie désormais que les
 * champs réellement modifiés : une valeur locale vide n'écrase plus jamais le
 * serveur.
 */
/** Champs média : une valeur locale vide ne doit JAMAIS écraser la base. */
const MEDIA_KEYS = ["bannerUrl", "logoUrl", "shopPhotos"];

/**
 * Charge utile à envoyer au serveur.
 *
 * Deux situations distinctes :
 *
 * 1. `reference === null` → la vitrine n'a PAS encore été relue depuis le serveur.
 *    L'état local est incomplet (bannière, logo et photos peuvent être vides alors
 *    qu'ils existent en base). On retire donc les champs média vides : c'est ce qui
 *    corrige « la bannière disparaît après enregistrement ».
 *
 * 2. `reference` existe → l'état local reflète la base. On n'envoie que les champs
 *    réellement modifiés ; vider un champ est alors une action volontaire et elle
 *    est bien transmise (`null`).
 */
export function diffShopPayload(payload, reference) {
  if (!reference) {
    const safe = { ...payload };
    for (const key of MEDIA_KEYS) {
      const value = safe[key];
      const isEmpty =
        value === null ||
        value === undefined ||
        (Array.isArray(value) && value.length === 0);
      if (isEmpty) delete safe[key];
    }
    return safe;
  }

  const changed = {};
  for (const [key, value] of Object.entries(payload)) {
    const before = reference[key];

    const same =
      Array.isArray(value) && Array.isArray(before)
        ? JSON.stringify(value) === JSON.stringify(before)
        : value !== null && typeof value === "object"
          ? JSON.stringify(value) === JSON.stringify(before ?? {})
          : value === before;

    if (!same) changed[key] = value;
  }
  return changed;
}


/* ─────────────────────────── Promotions ─────────────────────────── */

export function promoToPayload(promo) {
  return {
    promoType: promo.type || "flash",
    label: promo.label || "",
    discount: Number(promo.discount) || 0,
    code: promo.code ? String(promo.code).toUpperCase() : null,
    minOrder: Number(promo.minOrder) || 0,
    productIds: (promo.productIds || []).filter((id) => UUID_RE.test(id)),
    endDate: promo.endDate || null,
    isActive: promo.active !== false,
  };
}

export function payloadToPromo(row) {
  return {
    id: row.id,
    remoteId: row.id,
    type: row.promoType || "flash",
    label: row.label || "",
    discount: row.discount ?? 0,
    code: row.code || "",
    minOrder: row.minOrder ?? 0,
    productIds: row.productIds || [],
    endDate: row.endDate || "",
    active: row.isActive !== false,
  };
}

export async function loadShop() {
  return call("/api/seller/shop", { method: "GET" });
}

export async function saveShop(payload) {
  return call("/api/seller/shop", { method: "POST", body: JSON.stringify(payload) });
}

export async function loadPromos() {
  return call("/api/seller/promos", { method: "GET" });
}

/**
 * Synchronise la liste locale avec le serveur : créations, mises à jour et
 * suppressions. La liste locale est enrichie des identifiants serveur, pour que
 * les enregistrements suivants soient des mises à jour (jamais des doublons).
 */
export async function pushPromos(previous, next) {
  const keptRemoteIds = new Set();

  for (const promo of next) {
    const result = await call("/api/seller/promos", {
      method: "POST",
      body: JSON.stringify({ ...promoToPayload(promo), promoId: promo.remoteId ?? null }),
    });

    if (!result.ok) return { ok: false, reason: result.reason };
    const promoId = result.data?.promoId ?? promo.remoteId ?? null;
    if (promoId) {
      promo.remoteId = promoId;
      keptRemoteIds.add(promoId);
    }
  }

  for (const promo of previous) {
    if (promo.remoteId && !keptRemoteIds.has(promo.remoteId)) {
      await call(`/api/seller/promos?promoId=${encodeURIComponent(promo.remoteId)}`, {
        method: "DELETE",
      });
    }
  }

  return { ok: true };
}
