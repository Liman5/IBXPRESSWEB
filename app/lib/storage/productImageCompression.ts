"use client";

/**
 * IBXpress – Images produits : COMPRESSION DANS LE NAVIGATEUR.
 *
 * Pourquoi ici et pas sur le serveur : envoyer une photo de téléphone de 5 Mo
 * depuis une connexion 3G coûte cher à l'acheteur ET au vendeur. On redimensionne
 * et on convertit AVANT l'envoi :
 *   - image principale : 1600 px maximum, WebP, visée 300 Ko (plafond 400 Ko) ;
 *   - miniature : 400 px maximum, WebP, visée 60 Ko (plafond 80 Ko).
 *
 * Si la cible n'est pas atteinte à qualité raisonnable, l'image est réduite par
 * paliers. En cas d'échec, un message clair est renvoyé — jamais un fichier
 * silencieusement dégradé au-delà du plafond.
 */

import {
  PRODUCT_IMAGE_MAX_DIMENSION,
  PRODUCT_THUMB_MAX_DIMENSION,
  computeTargetDimensions,
  isCompressibleImageType,
  limitsForVariant,
  type ProductImageVariant,
} from "./productImageRules";

const QUALITY_STEPS = [0.9, 0.82, 0.74, 0.66, 0.58, 0.5, 0.42];

type ImageSource = ImageBitmap | HTMLImageElement;

export interface CompressedProductImage {
  full: File;
  thumb: File;
  fullHash: string;
  thumbHash: string;
  width: number;
  height: number;
  thumbWidth: number;
  thumbHeight: number;
}

export interface Rendition {
  blob: Blob;
  width: number;
  height: number;
}

function toBlob(canvas: HTMLCanvasElement, quality: number): Promise<Blob | null> {
  return new Promise((resolve) => {
    canvas.toBlob((blob) => resolve(blob), "image/webp", quality);
  });
}

async function loadBitmap(file: File): Promise<ImageSource> {
  if (typeof createImageBitmap === "function") {
    return createImageBitmap(file);
  }

  // Repli pour les navigateurs anciens : balise <img> + URL temporaire.
  const url = URL.createObjectURL(file);
  try {
    const image = new Image();
    await new Promise<void>((resolve, reject) => {
      image.onload = () => resolve();
      image.onerror = () => reject(new Error("Image illisible."));
      image.src = url;
    });
    return image;
  } finally {
    // L'URL est révoquée après le dessin (voir compressProductImage).
    setTimeout(() => URL.revokeObjectURL(url), 0);
  }
}

function sourceDimensions(source: ImageSource): { width: number; height: number } {
  if (source instanceof HTMLImageElement) {
    return { width: source.naturalWidth, height: source.naturalHeight };
  }
  return { width: source.width, height: source.height };
}

function draw(source: CanvasImageSource, width: number, height: number): HTMLCanvasElement {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext("2d");
  if (!context) throw new Error("Ce navigateur ne peut pas traiter les images.");
  context.imageSmoothingEnabled = true;
  context.imageSmoothingQuality = "high";
  context.drawImage(source, 0, 0, width, height);
  return canvas;
}

/**
 * Produit un WebP sous le plafond dur, en baissant la qualité puis les
 * dimensions. Retourne aussi les dimensions finales réellement encodées.
 */
async function compressRendition(
  source: ImageSource,
  sourceWidth: number,
  sourceHeight: number,
  variant: ProductImageVariant,
): Promise<Rendition> {
  const { maxDimension, targetBytes, maxBytes } = limitsForVariant(variant);
  let dimensions = computeTargetDimensions(sourceWidth, sourceHeight, maxDimension);
  let lastBlob: Blob | null = null;

  for (let attempt = 0; attempt < 4; attempt += 1) {
    const canvas = draw(source, dimensions.width, dimensions.height);

    for (const quality of QUALITY_STEPS) {
      const blob = await toBlob(canvas, quality);
      if (!blob) {
        throw new Error(
          "Ce navigateur ne sait pas convertir en WebP. Utilisez Chrome, Edge, Firefox ou Safari récent.",
        );
      }
      lastBlob = blob;
      if (blob.size <= targetBytes) {
        return { blob, width: dimensions.width, height: dimensions.height };
      }
      if (blob.size <= maxBytes && quality === QUALITY_STEPS[QUALITY_STEPS.length - 1]) {
        // Sous le plafond dur mais au-dessus de la cible : acceptable.
        return { blob, width: dimensions.width, height: dimensions.height };
      }
    }

    // Toujours au-dessus du plafond dur : on réduit de 20 % et on réessaie.
    dimensions = {
      width: Math.max(1, Math.round(dimensions.width * 0.8)),
      height: Math.max(1, Math.round(dimensions.height * 0.8)),
    };
  }

  if (lastBlob && lastBlob.size <= maxBytes) {
    return { blob: lastBlob, width: dimensions.width, height: dimensions.height };
  }

  throw new Error(
    `Impossible de compresser cette image sous ${Math.round(
      maxBytes / 1024,
    )} Ko. Essayez une photo plus simple ou de meilleure lumière.`,
  );
}

/** SHA-256 hexadécimal du fichier (nom unique côté R2). */
export async function sha256Hex(blob: Blob): Promise<string> {
  if (!globalThis.crypto?.subtle) {
    throw new Error(
      "Le calcul d'empreinte nécessite une connexion sécurisée (HTTPS). Ouvrez le site en HTTPS puis réessayez.",
    );
  }
  const buffer = await blob.arrayBuffer();
  const digest = await crypto.subtle.digest("SHA-256", buffer);
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

/** Compresse une photo en image principale + miniature. */
export async function compressProductImage(file: File): Promise<CompressedProductImage> {
  if (!file) throw new Error("Aucune image sélectionnée.");
  if (!isCompressibleImageType(file.type)) {
    throw new Error("Format non pris en charge. Choisissez une photo JPEG, PNG, WebP ou AVIF.");
  }

  const source = await loadBitmap(file);
  const { width: sourceWidth, height: sourceHeight } = sourceDimensions(source);

  if (!sourceWidth || !sourceHeight) {
    throw new Error("Dimensions de l'image illisibles.");
  }

  try {
    const main = await compressRendition(source, sourceWidth, sourceHeight, "full");
    const thumb = await compressRendition(source, sourceWidth, sourceHeight, "thumb");

    const fullHash = await sha256Hex(main.blob);
    const thumbHash = await sha256Hex(thumb.blob);

    return {
      full: new File([main.blob], `${fullHash}.webp`, { type: "image/webp" }),
      thumb: new File([thumb.blob], `${thumbHash}.webp`, { type: "image/webp" }),
      fullHash,
      thumbHash,
      width: main.width,
      height: main.height,
      thumbWidth: thumb.width,
      thumbHeight: thumb.height,
    };
  } finally {
    if ("close" in source && typeof source.close === "function") source.close();
  }
}

export { PRODUCT_IMAGE_MAX_DIMENSION, PRODUCT_THUMB_MAX_DIMENSION };

