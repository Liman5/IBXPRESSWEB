"use client";

/**
 * IBXpress – Régie publicitaire : préparation du VISUEL (navigateur).
 *
 * Le vendeur ne connaît jamais un nombre de pixels : il importe SA photo, la
 * recadre, zoome et déplace, et IBXpress produit AUTOMATIQUEMENT la version
 * finale au format exact de l'emplacement (1200×400, 1000×250…).
 *
 * Pourquoi un canvas plutôt qu'un simple `object-fit` CSS : le fichier envoyé au
 * stockage doit DÉJÀ être au bon format. On évite ainsi qu'une bannière déformée
 * se retrouve en base, et la vitrine n'a rien à recalculer.
 *
 * Aucune donnée ne quitte le navigateur : l'image est décodée, dessinée, puis
 * exportée en WebP/JPEG avant d'être téléversée.
 */

const MAX_OUTPUT_QUALITY = 0.9;

/** Charge un fichier (ou une URL) en image exploitable par le canvas. */
export function loadImage(source) {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.crossOrigin = "anonymous";

    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error("Image illisible : choisissez un autre fichier."));

    if (typeof source === "string") image.src = source;
    else image.src = URL.createObjectURL(source);
  });
}

/**
 * Reproduit EXACTEMENT ce que voit le vendeur :
 *   * l'image couvre d'abord tout le cadre (« cover »), donc aucun bord blanc ;
 *   * le zoom agrandit autour du centre ;
 *   * le déplacement décale horizontalement et verticalement.
 * Les décalages sont exprimés en PIXELS de prévisualisation, on les ramène donc
 * à l'échelle réelle du format (`width`/`height` du cadre).
 */
export function computeDrawRect({
  imageWidth,
  imageHeight,
  width,
  height,
  zoom = 1,
  offsetX = 0,
  offsetY = 0,
  previewWidth = width,
}) {
  const scaleFactor = previewWidth > 0 ? width / previewWidth : 1;
  const safeZoom = Math.min(4, Math.max(1, Number(zoom) || 1));

  const cover = Math.max(width / imageWidth, height / imageHeight);
  const scale = cover * safeZoom;

  const drawWidth = imageWidth * scale;
  const drawHeight = imageHeight * scale;

  const dx = (width - drawWidth) / 2 + (Number(offsetX) || 0) * scaleFactor;
  const dy = (height - drawHeight) / 2 + (Number(offsetY) || 0) * scaleFactor;

  return { dx, dy, drawWidth, drawHeight };
}

/**
 * Produit la version FINALE de la bannière, au format exact demandé.
 * `type` : "image/webp" quand le navigateur le gère, sinon "image/jpeg".
 */
export async function cropBannerToBlob(
  source,
  {
    width,
    height,
    zoom = 1,
    offsetX = 0,
    offsetY = 0,
    previewWidth = width,
    type = "image/webp",
    quality = MAX_OUTPUT_QUALITY,
  },
) {
  if (!Number.isFinite(width) || !Number.isFinite(height) || width < 1 || height < 1) {
    throw new Error("Format de bannière invalide.");
  }

  const image = await loadImage(source);

  const canvas = document.createElement("canvas");
  canvas.width = Math.round(width);
  canvas.height = Math.round(height);

  const context = canvas.getContext("2d");
  if (!context) throw new Error("Ce navigateur ne peut pas préparer l'image.");

  context.fillStyle = "#ffffff";
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.imageSmoothingEnabled = true;
  context.imageSmoothingQuality = "high";

  const rect = computeDrawRect({
    imageWidth: image.naturalWidth || image.width,
    imageHeight: image.naturalHeight || image.height,
    width: canvas.width,
    height: canvas.height,
    zoom,
    offsetX,
    offsetY,
    previewWidth,
  });

  context.drawImage(image, rect.dx, rect.dy, rect.drawWidth, rect.drawHeight);

  const blob = await new Promise((resolve) => canvas.toBlob(resolve, type, quality));
  if (blob) return blob;

  // Repli JPEG : certains navigateurs refusent le WebP au moment de l'export.
  const fallback = await new Promise((resolve) => canvas.toBlob(resolve, "image/jpeg", quality));
  if (fallback) return fallback;

  throw new Error("L'image n'a pas pu être préparée.");
}
