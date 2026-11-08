"use client";

/**
 * IBXpress – Stockage : téléversement depuis le navigateur (client).
 *
 * Flux (§12) — le fichier ne transite PAS par Next.js :
 *   1. POST /api/storage/uploads        → autorisation (URL présignée PUT)
 *   2. PUT  {uploadUrl}                 → envoi DIRECT vers Cloudflare R2
 *   3. POST {registerPath}              → le serveur relit la taille réelle et
 *                                         enregistre les métadonnées
 *
 * Aucun secret n'est présent côté client : les clés R2 restent sur le serveur.
 */

import { getFreshAccessToken } from "../auth/accessToken";
import { supabase } from "../supabaseClient";

async function authHeaders() {
  if (!supabase) return null;
  // Jeton FRAIS : un envoi de fichier refusé en 401 obligerait à tout reprendre.
  const token = await getFreshAccessToken();
  if (!token) return null;
  return { "Content-Type": "application/json", Authorization: `Bearer ${token}` };
}

/** Durée d'une vidéo côté navigateur (sert au contrôle des 30 secondes). */
export function readVideoDurationSeconds(file) {
  return new Promise((resolve) => {
    if (typeof document === "undefined") return resolve(null);
    const url = URL.createObjectURL(file);
    const video = document.createElement("video");
    video.preload = "metadata";
    video.onloadedmetadata = () => {
      const duration = Number.isFinite(video.duration) ? video.duration : null;
      URL.revokeObjectURL(url);
      resolve(duration);
    };
    video.onerror = () => {
      URL.revokeObjectURL(url);
      resolve(null);
    };
    video.src = url;
  });
}

/**
 * Envoie un fichier vers R2 puis l'enregistre côté serveur.
 *
 * @param {object} options
 * @param {string} options.scope       scope de stockage (product_image, shop_banner…)
 * @param {string} [options.productId] produit concerné (médias produit)
 * @param {string} [options.conversationId] conversation concernée (images de chat)
 * @param {string} [options.kind]      type de média de boutique (banner, logo, gallery)
 * @param {number} [options.replaceIndex] index remplacé (galerie)
 * @param {string} [options.registerPath] route d'enregistrement
 * @param {boolean} [options.skipRegister] vrai quand l'enregistrement se fait
 *        ailleurs (chat : c'est l'envoi du message qui référence l'image)
 * @param {File}   options.file
 * @returns {Promise<{ok: boolean, reason?: string, mediaList?: any, publicUrl?: string|null,
 *                    objectKey?: string, mimeType?: string, sizeBytes?: number}>}
 */
export async function uploadToStorage(options) {
  const { file, scope, registerPath } = options;
  if (!file) return { ok: false, reason: "Aucun fichier sélectionné." };

  const headers = await authHeaders();
  if (!headers) return { ok: false, reason: "Connectez-vous pour téléverser un fichier." };

  let durationSeconds = null;
  if (scope === "product_video") {
    durationSeconds = await readVideoDurationSeconds(file);
    if (durationSeconds === null) {
      return { ok: false, reason: "Durée de la vidéo illisible : choisissez un autre fichier." };
    }
  }

  // 1) Autorisation (le serveur décide du chemin et vérifie les droits).
  let ticket = null;
  try {
    const response = await fetch("/api/storage/uploads", {
      method: "POST",
      headers,
      body: JSON.stringify({
        scope,
        productId: options.productId ?? null,
        conversationId: options.conversationId ?? null,
        kind: options.kind ?? null,
        mimeType: file.type,
        sizeBytes: file.size,
        durationSeconds,
      }),
    });
    const payload = await response.json().catch(() => null);
    if (!response.ok || !payload?.ok) {
      const details = Array.isArray(payload?.details) ? ` ${payload.details.join(" · ")}` : "";
      return { ok: false, reason: `${payload?.error || `HTTP ${response.status}`}${details}` };
    }
    ticket = payload.data?.ticket ?? null;
  } catch {
    return { ok: false, reason: "Serveur injoignable." };
  }

  if (!ticket?.uploadUrl) return { ok: false, reason: "Autorisation d'upload invalide." };

  // 2) Envoi DIRECT vers R2 (pas de transit complet par l'API).
  let directFailure = null;
  try {
    const put = await fetch(ticket.uploadUrl, {
      method: "PUT",
      headers: ticket.headers || { "Content-Type": file.type },
      body: file,
    });
    if (!put.ok) {
      directFailure = `Stockage : envoi refusé (HTTP ${put.status}).`;
    }
  } catch {
    directFailure =
      "Envoi direct bloqué par le navigateur (le bucket privé n'autorise pas le CORS).";
  }

  /**
   * 2 bis) RELAIS SERVEUR — indispensable pour le CHAT.
   *
   * Le bucket PRIVÉ n'envoie pas d'en-tête CORS (préflight `OPTIONS` → 403) :
   * le navigateur refuse le PUT direct, alors que le mobile y arrive. Le relais
   * fait passer les octets par l'API, qui écrit dans R2 avec les droits serveur.
   * Borné à 4 Mo (limite d'une fonction Vercel) ; au-delà, on explique quoi faire.
   */
  if (directFailure !== null && scope === "chat_attachment" && options.conversationId) {
    const relayed = await relayChatAttachment({
      file,
      conversationId: options.conversationId,
      headers,
    });

    if (relayed.ok) {
      return {
        ok: true,
        objectKey: relayed.objectKey ?? null,
        mimeType: relayed.mimeType ?? file.type,
        sizeBytes: relayed.sizeBytes ?? file.size,
        publicUrl: null,
      };
    }

    return {
      ok: false,
      reason:
        file.size > RELAY_MAX_BYTES
          ? `${directFailure} Le relais est limité à 4 Mo : envoyez une image plus légère (ou depuis l'application mobile).`
          : `${directFailure} ${relayed.reason ?? ""}`.trim(),
    };
  }

  if (directFailure !== null) {
    return { ok: false, reason: directFailure };
  }

  /**
   * Envoi sans enregistrement immédiat : le fichier est dans le stockage, c'est
   * l'appelant qui le référence (chat : la clé d'objet part dans le message, et
   * le serveur revérifie alors l'existence et le type du fichier).
   */
  if (options.skipRegister === true) {
    return {
      ok: true,
      objectKey: ticket.objectKey ?? null,
      mimeType: file.type,
      sizeBytes: file.size,
      publicUrl: ticket.publicUrl ?? null,
    };
  }

  // 3) Enregistrement vérifié côté serveur.
  const path = registerPath || "/api/seller/shop/media";
  try {
    const response = await fetch(path, {
      method: "POST",
      headers,
      body: JSON.stringify({
        objectKey: ticket.objectKey,
        mediaType: scope === "product_video" ? "video" : "image",
        durationSeconds,
        kind: options.kind ?? null,
        replaceIndex: options.replaceIndex ?? null,
      }),
    });
    const payload = await response.json().catch(() => null);
    if (!response.ok || !payload?.ok) {
      return { ok: false, reason: payload?.error || `Enregistrement refusé (HTTP ${response.status})` };
    }
    return {
      ok: true,
      mediaList: payload.data?.mediaList ?? null,
      publicUrl: payload.data?.publicUrl ?? ticket.publicUrl ?? null,
    };
  } catch {
    return { ok: false, reason: "Enregistrement du fichier impossible." };
  }
}

/**
 * Relais serveur d'une pièce jointe de chat (voir la route `/api/storage/relay`).
 *
 * Utilisé SEULEMENT quand l'envoi direct vers R2 a été bloqué par le navigateur.
 * Les octets partent tels quels (aucun encodage base64 : ni surpoids, ni perte).
 */
const RELAY_MAX_BYTES = 4 * 1024 * 1024;

async function relayChatAttachment({ file, conversationId, headers }) {
  if (!file || file.size > RELAY_MAX_BYTES) {
    return { ok: false, reason: "Fichier trop lourd pour le relais (4 Mo maximum)." };
  }

  try {
    const response = await fetch("/api/storage/relay", {
      method: "POST",
      headers: {
        Authorization: headers.Authorization,
        "Content-Type": file.type || "application/octet-stream",
        "x-ibx-scope": "chat_attachment",
        "x-ibx-conversation-id": conversationId,
        "x-ibx-name": file.name || "",
      },
      body: file,
    });

    const payload = await response.json().catch(() => null);
    if (!response.ok || !payload?.ok) {
      return { ok: false, reason: payload?.error || `Relais refusé (HTTP ${response.status}).` };
    }

    return {
      ok: true,
      objectKey: payload.data?.objectKey ?? null,
      mimeType: payload.data?.mimeType ?? file.type,
      sizeBytes: payload.data?.sizeBytes ?? file.size,
    };
  } catch {
    return { ok: false, reason: "Relais serveur injoignable." };
  }
}

/**
 * RETIRE un fichier déjà envoyé au stockage (par la même personne).
 *
 * Sert à écarter une photo importée puis abandonnée : sans cette suppression, le
 * fichier resterait dans R2 sans que personne ne le référence. Le serveur
 * vérifie que le fichier appartient bien à la personne connectée.
 */
export async function deleteFromStorage({ objectKey, scope }) {
  if (!objectKey) return { ok: false, reason: "Fichier non précisé." };

  const headers = await authHeaders();
  if (!headers) return { ok: false, reason: "Connectez-vous." };

  try {
    const response = await fetch("/api/storage/uploads", {
      method: "DELETE",
      headers,
      body: JSON.stringify({ scope, objectKey }),
    });
    const payload = await response.json().catch(() => null);
    if (!response.ok || !payload?.ok) {
      return { ok: false, reason: payload?.error || `HTTP ${response.status}` };
    }
    return { ok: true };
  } catch (error) {
    return { ok: false, reason: error?.message || "Suppression impossible." };
  }
}

/** Suppression d'un média produit (ligne en base + fichier du bucket). */
/**
 * Liste des médias d'un produit : la route serveur exige le jeton du vendeur,
 * il faut donc l'envoyer explicitement (une requête anonyme reçoit 401).
 */
export async function fetchProductMedia(productId) {
  const headers = await authHeaders();
  if (!headers) return { ok: false, reason: "signed_out", media: [] };

  try {
    const response = await fetch(`/api/seller/products/${productId}/media`, { headers });
    const payload = await response.json().catch(() => null);
    if (!response.ok || !payload?.ok) {
      return { ok: false, reason: payload?.error || `HTTP ${response.status}`, media: [] };
    }
    return { ok: true, media: payload.data?.media ?? [] };
  } catch {
    return { ok: false, reason: "Serveur injoignable.", media: [] };
  }
}

/**
 * Produits publiés du vendeur connecté + leurs médias (jeton obligatoire).
 * Une requête anonyme reçoit 401 : c'est justement ce qui empêchait la section
 * « Médias des produits publiés » de s'afficher.
 */
export async function fetchSellerProductsWithMedia() {
  const headers = await authHeaders();
  if (!headers) return { ok: false, reason: "signed_out", products: [], media: {} };

  try {
    const response = await fetch("/api/seller/products?withMedia=1", { headers });
    const payload = await response.json().catch(() => null);
    if (!response.ok || !payload?.ok) {
      return { ok: false, reason: payload?.error || `HTTP ${response.status}`, products: [], media: {} };
    }
    return {
      ok: true,
      products: payload.data?.products ?? [],
      media: payload.data?.media ?? {},
    };
  } catch {
    return { ok: false, reason: "Serveur injoignable.", products: [], media: {} };
  }
}

export async function deleteProductMediaFile(productId, mediaId) {
  const headers = await authHeaders();
  if (!headers) return { ok: false, reason: "Connectez-vous." };

  try {
    const response = await fetch(
      `/api/seller/products/${productId}/media?mediaId=${encodeURIComponent(mediaId)}`,
      { method: "DELETE", headers },
    );
    const payload = await response.json().catch(() => null);
    if (!response.ok || !payload?.ok) {
      return { ok: false, reason: payload?.error || `HTTP ${response.status}` };
    }
    return { ok: true, mediaList: payload.data?.mediaList ?? [] };
  } catch {
    return { ok: false, reason: "Serveur injoignable." };
  }
}

/**
 * Suppression complète d'un produit : la ligne en base ET ses fichiers dans le
 * bucket public R2 (aucun fichier orphelin). Un produit déjà commandé est refusé
 * par le serveur avec un message explicite.
 */
export async function deleteProductFile(productId) {
  const headers = await authHeaders();
  if (!headers) return { ok: false, reason: "Connectez-vous." };

  try {
    const response = await fetch(`/api/seller/products/${productId}`, {
      method: "DELETE",
      headers,
    });
    const payload = await response.json().catch(() => null);
    if (!response.ok || !payload?.ok) {
      return {
        ok: false,
        reason: payload?.error || `Suppression refusée (HTTP ${response.status})`,
      };
    }
    return {
      ok: true,
      filesRemoved: payload.data?.filesRemoved ?? 0,
      warning: payload.data?.warning ?? null,
    };
  } catch {
    return { ok: false, reason: "Serveur injoignable." };
  }
}
