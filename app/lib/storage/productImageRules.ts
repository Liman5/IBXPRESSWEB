/**
 * IBXpress – Images produits : règles PARTAGÉES navigateur / serveur.
 *
 * Ce module ne touche ni au DOM ni à la base : il peut donc être testé
 * directement (tests/storage/productImageRules.test.ts) et utilisé des deux
 * côtés avec les MÊMES limites.
 *
 * CIBLE : image principale 1600 px max, WebP, ~300 Ko ;
 *         miniature 400 px max, WebP, ~60 Ko.
 * Le serveur applique un plafond dur légèrement supérieur (marge d'encodage),
 * mais refuse tout ce qui n'est pas WebP : la conversion est faite AVANT l'envoi.
 */

export const PRODUCT_IMAGE_MIME = "image/webp";
export const PRODUCT_IMAGE_MAX_DIMENSION = 1600;
export const PRODUCT_IMAGE_TARGET_BYTES = 300 * 1024;
export const PRODUCT_IMAGE_MAX_BYTES = 400 * 1024;
export const PRODUCT_THUMB_MAX_DIMENSION = 400;
export const PRODUCT_THUMB_TARGET_BYTES = 60 * 1024;
export const PRODUCT_THUMB_MAX_BYTES = 80 * 1024;

/** Cache long : le nom contient un hash, l'objet ne change donc jamais. */
export const PRODUCT_IMAGE_CACHE_CONTROL = "public, max-age=31536000, immutable";

/** Types acceptés EN ENTRÉE (avant conversion en WebP). */
export const PRODUCT_IMAGE_SOURCE_TYPES = [
  "image/jpeg",
  "image/png",
  "image/webp",
  "image/avif",
] as const;

export type ProductImageVariant = "full" | "thumb";

const UUID_RE = /^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$/;
const HASH_RE = /^[a-f0-9]{64}$/;
const NONCE_RE = /^[a-f0-9]{8}$/;

export function isCompressibleImageType(mimeType: unknown): boolean {
  return (
    typeof mimeType === "string" &&
    (PRODUCT_IMAGE_SOURCE_TYPES as readonly string[]).includes(mimeType.toLowerCase())
  );
}

export function isValidImageHash(value: unknown): boolean {
  return typeof value === "string" && HASH_RE.test(value);
}

/**
 * Dimensions cibles en conservant le rapport d'image.
 * Une image plus petite que la limite n'est JAMAIS agrandie.
 */
export function computeTargetDimensions(
  width: number,
  height: number,
  maxDimension: number,
): { width: number; height: number } {
  const safeWidth = Number.isFinite(width) && width > 0 ? Math.floor(width) : 1;
  const safeHeight = Number.isFinite(height) && height > 0 ? Math.floor(height) : 1;
  const max = Number.isFinite(maxDimension) && maxDimension > 0 ? Math.floor(maxDimension) : 1;

  if (safeWidth <= max && safeHeight <= max) {
    return { width: safeWidth, height: safeHeight };
  }

  const ratio = Math.min(max / safeWidth, max / safeHeight);
  return {
    width: Math.max(1, Math.round(safeWidth * ratio)),
    height: Math.max(1, Math.round(safeHeight * ratio)),
  };
}

export function limitsForVariant(variant: ProductImageVariant): {
  maxDimension: number;
  targetBytes: number;
  maxBytes: number;
} {
  return variant === "thumb"
    ? {
        maxDimension: PRODUCT_THUMB_MAX_DIMENSION,
        targetBytes: PRODUCT_THUMB_TARGET_BYTES,
        maxBytes: PRODUCT_THUMB_MAX_BYTES,
      }
    : {
        maxDimension: PRODUCT_IMAGE_MAX_DIMENSION,
        targetBytes: PRODUCT_IMAGE_TARGET_BYTES,
        maxBytes: PRODUCT_IMAGE_MAX_BYTES,
      };
}

export interface ProductImageTicketRequest {
  variant?: unknown;
  mimeType?: unknown;
  sizeBytes?: unknown;
  hash?: unknown;
}

/** Validation SERVEUR d'une demande d'URL signée. */
export function validateProductImageTicket(input: ProductImageTicketRequest): {
  ok: boolean;
  value?: {
    variant: ProductImageVariant;
    mimeType: typeof PRODUCT_IMAGE_MIME;
    sizeBytes: number;
    hash: string;
  };
  errors: string[];
} {
  const errors: string[] = [];

  const variant = input.variant === "thumb" ? "thumb" : input.variant === "full" ? "full" : null;
  if (!variant) errors.push("Type d'image inconnu (full ou thumb attendu).");

  const mimeType =
    typeof input.mimeType === "string" ? input.mimeType.trim().toLowerCase() : "";
  if (mimeType !== PRODUCT_IMAGE_MIME) {
    errors.push("Seules les images WebP optimisées sont acceptées après compression.");
  }

  const sizeBytes = Number(input.sizeBytes);
  const limits = limitsForVariant(variant ?? "full");
  if (!Number.isFinite(sizeBytes) || sizeBytes <= 0) {
    errors.push("Taille d'image invalide.");
  } else if (sizeBytes > limits.maxBytes) {
    errors.push(
      `Image trop lourde après compression (${Math.round(sizeBytes / 1024)} Ko, maximum ${
        limits.maxBytes / 1024
      } Ko).`,
    );
  }

  if (!isValidImageHash(input.hash)) {
    errors.push("Empreinte SHA-256 invalide : renvoyez l'image compressée.");
  }

  if (errors.length > 0 || !variant) return { ok: false, errors };

  return {
    ok: true,
    value: {
      variant,
      mimeType: PRODUCT_IMAGE_MIME,
      sizeBytes: Math.trunc(sizeBytes),
      hash: String(input.hash),
    },
    errors: [],
  };
}

export function isValidProductId(value: unknown): boolean {
  return typeof value === "string" && UUID_RE.test(value);
}

/**
 * Clé d'objet R2 : dossier produit imposé + hash + nonce.
 * Le nonce évite qu'un même fichier envoyé deux fois écrase le premier.
 */
export function buildProductImageKey(params: {
  productId: string;
  hash: string;
  variant: ProductImageVariant;
  nonce: string;
}): string {
  if (!isValidProductId(params.productId)) throw new Error("Produit invalide.");
  if (!isValidImageHash(params.hash)) throw new Error("Empreinte invalide.");
  if (!NONCE_RE.test(params.nonce)) throw new Error("Nonce invalide.");
  if (params.variant !== "full" && params.variant !== "thumb") {
    throw new Error("Variante invalide.");
  }

  return `products/${params.productId.toLowerCase()}/images/${params.hash}-${params.nonce}-${
    params.variant
  }.webp`;
}
