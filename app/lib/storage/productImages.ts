"use client";

/**
 * IBXpress – Images produits : envoi direct vers Cloudflare R2.
 *
 * FLUX (aucun fichier ne transite par Next.js) :
 *   1. compression navigateur (1600 px WebP + miniature 400 px) ;
 *   2. POST /api/seller/products/images → URL signées PUT (le serveur vérifie
 *      la session vendeur, le produit, le type MIME, la taille et le quota) ;
 *   3. PUT direct vers R2 avec `Cache-Control: immutable` ;
 *   4. POST /api/seller/products/{id}/media → le serveur relit les objets dans
 *      R2, puis enregistre l'image ET sa miniature.
 */

import { getFreshAccessToken } from "../auth/accessToken";
import { supabase } from "../supabaseClient";
import { compressProductImage } from "./productImageCompression";

export interface ProductImageUploadOptions {
  file: File;
  productId: string;
  registerPath?: string;
}

export interface ProductImageTicket {
  variant: "full" | "thumb";
  objectKey: string;
  uploadUrl: string;
  headers: Record<string, string>;
  publicUrl: string | null;
  expiresInSeconds: number;
  maxBytes: number;
}

export interface ProductImageUploadResult {
  ok: boolean;
  reason?: string;
  status?: number;
  mediaList?: unknown;
  publicUrl?: string | null;
  thumbnailUrl?: string | null;
  objectKey?: string | null;
  sizeBytes?: number;
  thumbnailSizeBytes?: number;
  width?: number;
  height?: number;
}

interface TicketResponse {
  ok?: boolean;
  error?: string;
  data?: {
    tickets?: ProductImageTicket[];
    media?: { publicUrl?: string | null; thumbnailUrl?: string | null } | null;
    mediaList?: unknown;
  } | null;
}

async function authHeaders(): Promise<Record<string, string> | null> {
  if (!supabase) return null;
  const token = await getFreshAccessToken();
  if (!token) return null;
  return { "Content-Type": "application/json", Authorization: `Bearer ${token}` };
}

export async function uploadProductImage(
  options: ProductImageUploadOptions,
): Promise<ProductImageUploadResult> {
  const { file, productId, registerPath } = options;

  if (!file) return { ok: false, reason: "Aucune image sélectionnée." };
  if (!productId) return { ok: false, reason: "Produit introuvable." };

  const headers = await authHeaders();
  if (!headers) return { ok: false, reason: "Connectez-vous pour envoyer une image." };

  // 1) Compression AVANT tout appel réseau.
  let compressed;
  try {
    compressed = await compressProductImage(file);
  } catch (error) {
    return {
      ok: false,
      reason: error instanceof Error ? error.message : "Compression de l'image impossible.",
    };
  }

  // 2) Autorisations d'écriture (URL signées).
  let tickets: ProductImageTicket[] = [];
  try {
    const response = await fetch("/api/seller/products/images", {
      method: "POST",
      headers,
      body: JSON.stringify({
        productId,
        variants: [
          {
            variant: "full",
            mimeType: "image/webp",
            sizeBytes: compressed.full.size,
            hash: compressed.fullHash,
          },
          {
            variant: "thumb",
            mimeType: "image/webp",
            sizeBytes: compressed.thumb.size,
            hash: compressed.thumbHash,
          },
        ],
      }),
    });

    const payload = (await response.json().catch(() => null)) as TicketResponse | null;
    if (!response.ok || !payload?.ok) {
      return {
        ok: false,
        status: response.status,
        reason: payload?.error || `Autorisation d'envoi refusée (HTTP ${response.status}).`,
      };
    }
    tickets = payload.data?.tickets ?? [];
  } catch {
    return { ok: false, reason: "Serveur injoignable. Vérifiez votre connexion." };
  }

  const byVariant = new Map<string, ProductImageTicket>(
    tickets.map((ticket) => [ticket.variant, ticket]),
  );

  // 3) Envoi DIRECT des deux fichiers à R2.
  const uploads: Array<[string, File]> = [
    ["full", compressed.full],
    ["thumb", compressed.thumb],
  ];

  for (const [variant, blob] of uploads) {
    const ticket = byVariant.get(variant);
    if (!ticket?.uploadUrl) {
      return { ok: false, reason: "Autorisation d'envoi incomplète. Réessayez." };
    }

    try {
      const put = await fetch(ticket.uploadUrl, {
        method: "PUT",
        headers: ticket.headers || { "Content-Type": "image/webp" },
        body: blob,
      });
      if (!put.ok) {
        return {
          ok: false,
          reason: `Stockage : envoi refusé (HTTP ${put.status}). Vérifiez le CORS du bucket R2.`,
        };
      }
    } catch {
      return {
        ok: false,
        reason: "Envoi vers le stockage impossible. Vérifiez votre connexion et le CORS R2.",
      };
    }
  }

  // 4) Enregistrement vérifié (le serveur relit taille et type réels dans R2).
  const path = registerPath || `/api/seller/products/${productId}/media`;
  try {
    const response = await fetch(path, {
      method: "POST",
      headers,
      body: JSON.stringify({
        objectKey: byVariant.get("full")?.objectKey,
        thumbnailObjectKey: byVariant.get("thumb")?.objectKey,
        mediaType: "image",
      }),
    });

    const payload = (await response.json().catch(() => null)) as TicketResponse | null;
    if (!response.ok || !payload?.ok) {
      return {
        ok: false,
        reason: payload?.error || `Enregistrement refusé (HTTP ${response.status}).`,
      };
    }

    return {
      ok: true,
      mediaList: payload.data?.mediaList ?? null,
      publicUrl: payload.data?.media?.publicUrl ?? byVariant.get("full")?.publicUrl ?? null,
      thumbnailUrl: payload.data?.media?.thumbnailUrl ?? byVariant.get("thumb")?.publicUrl ?? null,
      objectKey: byVariant.get("full")?.objectKey ?? null,
      sizeBytes: compressed.full.size,
      thumbnailSizeBytes: compressed.thumb.size,
      width: compressed.width,
      height: compressed.height,
    };
  } catch {
    return {
      ok: false,
      reason:
        "Image envoyée mais non enregistrée. Réessayez : si le problème persiste, contactez le support.",
    };
  }
}

