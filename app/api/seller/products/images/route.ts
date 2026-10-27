/**
 * IBXpress – Images produits : autorisation d'envoi DIRECT vers R2.
 *
 * POST /api/seller/products/images
 *   { productId, variants: [
 *       { variant: "full",  mimeType: "image/webp", sizeBytes, hash },
 *       { variant: "thumb", mimeType: "image/webp", sizeBytes, hash }
 *   ] }
 *   → { tickets: [{ variant, objectKey, uploadUrl, headers, publicUrl, … }] }
 *
 * CE QUE LE SERVEUR VÉRIFIE (jamais le navigateur) :
 *   - l'utilisateur est un VENDEUR connecté et non suspendu (`requireSeller`) ;
 *   - le produit lui appartient (`loadOwnedProduct`) ;
 *   - le type est EXACTEMENT `image/webp` (image compressée côté navigateur) ;
 *   - la taille ne dépasse pas le plafond de la variante ;
 *   - l'empreinte SHA-256 est valide (nom de fichier unique) ;
 *   - le quota d'envois du vendeur n'est pas atteint (compteur PARTAGÉ en base).
 *
 * Le bucket est imposé par le serveur (`public`) : le client ne choisit ni le
 * bucket, ni le dossier, ni le nom final.
 */

import { randomUUID } from "node:crypto";

import { handleApiError, jsonError, jsonOk, readJsonBody } from "../../../../lib/http";
import { createServiceClient, requireSeller } from "../../../../lib/supabaseServer";
import { loadOwnedProduct } from "../../../../lib/products/productMediaService";
import { consumeRateLimit, rateLimitKey } from "../../../../lib/live/rateLimit";
import { isR2Configured, STORAGE_BUCKETS } from "../../../../lib/storage/config";
import { presignPut } from "../../../../lib/storage/r2Client";
import { publicUrlFor } from "../../../../lib/storage/service";
import {
  PRODUCT_IMAGE_CACHE_CONTROL,
  buildProductImageKey,
  isValidProductId,
  limitsForVariant,
  validateProductImageTicket,
  type ProductImageTicketRequest,
  type ProductImageVariant,
} from "../../../../lib/storage/productImageRules";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/** Deux fichiers (image + miniature) par photo, plafond raisonnable par heure. */
const MAX_TICKETS_PER_HOUR = 80;

export async function POST(request: Request): Promise<Response> {
  try {
    if (!isR2Configured()) {
      return jsonError(
        503,
        "Le stockage R2 n'est pas configuré : les images produits ne peuvent pas être envoyées.",
      );
    }

    const { sellerId } = await requireSeller(request);
    const payload = await readJsonBody(request);

    const productId = typeof payload.productId === "string" ? payload.productId : "";
    if (!isValidProductId(productId)) {
      return jsonError(400, "Identifiant de produit invalide.");
    }

    const rawVariants = Array.isArray(payload.variants) ? payload.variants : [];
    if (rawVariants.length === 0 || rawVariants.length > 2) {
      return jsonError(400, "Envoyez l'image principale et sa miniature (deux fichiers maximum).");
    }

    const validated: Array<{
      variant: ProductImageVariant;
      mimeType: "image/webp";
      sizeBytes: number;
      hash: string;
    }> = [];

    for (const raw of rawVariants) {
      const result = validateProductImageTicket(
        (typeof raw === "object" && raw !== null ? raw : {}) as ProductImageTicketRequest,
      );
      if (!result.ok || !result.value) {
        return jsonError(400, result.errors[0] ?? "Image invalide.", result.errors);
      }
      if (validated.some((item) => item.variant === result.value?.variant)) {
        return jsonError(400, "Variante d'image envoyée deux fois.");
      }
      validated.push(result.value);
    }

    if (!validated.some((item) => item.variant === "full")) {
      return jsonError(400, "L'image principale est obligatoire.");
    }

    const supabase = createServiceClient();
    await loadOwnedProduct(supabase, { productId, sellerId });

    // Quota PARTAGÉ (base) : 80 autorisations/heure ≈ 40 photos.
    const allowed = await consumeRateLimit(
      supabase,
      rateLimitKey("product-image", sellerId),
      MAX_TICKETS_PER_HOUR,
      60 * 60 * 1000,
    );
    if (!allowed) {
      return jsonError(
        429,
        "Trop d'images envoyées en une heure. Patientez un peu avant de réessayer.",
      );
    }

    const tickets = [];
    for (const variant of validated) {
      const nonce = randomUUID().replace(/-/g, "").slice(0, 8);
      const objectKey = buildProductImageKey({
        productId,
        hash: variant.hash,
        variant: variant.variant,
        nonce,
      });

      const { uploadUrl, expiresInSeconds } = await presignPut({
        bucket: STORAGE_BUCKETS.PUBLIC,
        objectKey,
        mimeType: variant.mimeType,
        cacheControl: PRODUCT_IMAGE_CACHE_CONTROL,
      });

      tickets.push({
        variant: variant.variant,
        objectKey,
        uploadUrl,
        expiresInSeconds,
        // Le client DOIT envoyer exactement ces en-têtes (ils sont signés).
        headers: {
          "Content-Type": variant.mimeType,
          "Cache-Control": PRODUCT_IMAGE_CACHE_CONTROL,
        },
        publicUrl: publicUrlFor(STORAGE_BUCKETS.PUBLIC, objectKey),
        maxBytes: limitsForVariant(variant.variant).maxBytes,
      });
    }

    return jsonOk({ tickets }, 201);
  } catch (error) {
    return handleApiError(error);
  }
}
