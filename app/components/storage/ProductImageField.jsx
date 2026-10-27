"use client";

/**
 * IBXpress – Images et vidéo d'un produit (Cloudflare R2, bucket public).
 *
 * TÉLÉVERSEMENT INTÉGRÉ À LA CRÉATION : le vendeur choisit ses images et sa
 * vidéo AVANT même que le produit existe.
 *   1. les fichiers choisis sont gardés en mémoire et affichés en aperçu ;
 *   2. dès que le produit est enregistré, ils sont envoyés automatiquement
 *      (aucun écran intermédiaire, aucune action supplémentaire) ;
 *   3. sur un produit déjà publié, l'envoi est immédiat.
 *
 * La vidéo est limitée à 30 secondes : la durée est lue dans le navigateur puis
 * revérifiée par le serveur. Le composant ne connaît aucun secret : il n'utilise
 * que les URL présignées temporaires fournies par l'API.
 */

import { useEffect, useRef, useState } from "react";

import ProductMediaManager from "./ProductMediaManager";
import { uploadToStorage } from "../../lib/storage/clientUpload";
import { uploadProductImage } from "../../lib/storage/productImages";

const UUID_RE = /^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$/;
const MAX_IMAGES = 6;
const MAX_IMAGE_BYTES = 5 * 1024 * 1024;
const MAX_VIDEO_BYTES = 60 * 1024 * 1024;

export default function ProductImageField({ product, onPublished, onFallbackUrl }) {
  const productRealId =
    product?.realId ?? (product?.id && UUID_RE.test(product.id) ? product.id : null);

  const [realId, setRealId] = useState(productRealId);
  const [pendingImages, setPendingImages] = useState([]);
  const [pendingVideo, setPendingVideo] = useState(null);
  const [previewUrls, setPreviewUrls] = useState([]);
  const [progress, setProgress] = useState({ busy: false, done: 0, total: 0 });
  const [error, setError] = useState("");
  const [showUrl, setShowUrl] = useState(false);
  const [refreshKey, setRefreshKey] = useState(0);

  const imagesInput = useRef(null);
  const videoInput = useRef(null);

  /** Le produit peut être publié depuis cette fenêtre : l'identifiant arrive après. */
  useEffect(() => {
    if (productRealId && productRealId !== realId) setRealId(productRealId);
  }, [productRealId, realId]);

  function addImages(files) {
    setError("");
    const accepted = [];
    const urls = [];
    for (const file of files) {
      if (file.size > MAX_IMAGE_BYTES) {
        setError(`« ${file.name} » dépasse 5 Mo : choisissez une image plus légère.`);
        continue;
      }
      accepted.push(file);
      urls.push(URL.createObjectURL(file));
    }
    setPendingImages((current) => [...current, ...accepted].slice(0, MAX_IMAGES));
    setPreviewUrls((current) => [...current, ...urls].slice(0, MAX_IMAGES));
  }

  function addVideo(file) {
    setError("");
    if (file.size > MAX_VIDEO_BYTES) {
      setError("La vidéo dépasse 60 Mo : choisissez un fichier plus léger.");
      return;
    }
    setPendingVideo(file);
  }

  /**
   * Envoi automatique dès que le produit possède un identifiant : c'est ce qui
   * rend le téléversement réellement intégré au formulaire de création.
   */
  useEffect(() => {
    if (!realId) return;
    if (pendingImages.length === 0 && !pendingVideo) return;

    let cancelled = false;

    (async () => {
      const total = pendingImages.length + (pendingVideo ? 1 : 0);
      setProgress({ busy: true, done: 0, total });
      setError("");

      let done = 0;
      const registerPath = `/api/seller/products/${realId}/media`;
      const failures = [];

      for (const file of pendingImages) {
        // Compression AVANT l'envoi : 1600 px WebP (≈300 Ko) + miniature 400 px.
        const result = await uploadProductImage({
          file,
          productId: realId,
          registerPath,
        });
        if (cancelled) return;
        if (result.ok) {
          done += 1;
          setProgress({ busy: true, done, total });
        } else {
          failures.push(result.reason);
        }
      }

      if (pendingVideo) {
        const result = await uploadToStorage({
          file: pendingVideo,
          scope: "product_video",
          productId: realId,
          registerPath,
        });
        if (cancelled) return;
        if (result.ok) {
          done += 1;
        } else {
          failures.push(result.reason);
        }
      }

      setPendingImages([]);
      setPendingVideo(null);
      setPreviewUrls((current) => {
        current.forEach((url) => URL.revokeObjectURL(url));
        return [];
      });
      setProgress({ busy: false, done: 0, total: 0 });
      setRefreshKey((key) => key + 1);

      if (failures.length > 0) {
        setError(`Téléversement incomplet : ${failures.join(" · ")}`);
      } else if (total > 0) {
        setError(`${total} fichier(s) ajouté(s) au produit.`);
      }
    })();

    return () => {
      cancelled = true;
    };
    // Déclenché uniquement quand le produit devient disponible.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [realId]);

  return (
    <div className="flex flex-col gap-3">
      {/* Produit publié : galerie complète (voir, ajouter, supprimer). */}
      {realId && (
        <ProductMediaManager
          product={{ id: realId, name: product?.title ?? "" }}
          refreshKey={refreshKey}
        />
      )}

      {/* Sélection AVANT enregistrement : les fichiers partent automatiquement. */}
      {!realId && (
        <div className="border border-dashed border-orange-200 bg-orange-50/40 rounded-xl p-3 flex flex-col gap-2">
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => imagesInput.current?.click()}
              className="text-xs font-bold px-3 py-2 rounded-xl bg-white border border-orange-200 text-orange-700 hover:bg-orange-50"
            >
              Ajouter des images
            </button>
            <button
              type="button"
              onClick={() => videoInput.current?.click()}
              className="text-xs font-bold px-3 py-2 rounded-xl bg-white border border-orange-200 text-orange-700 hover:bg-orange-50"
            >
              Ajouter une vidéo (30 s)
            </button>
          </div>

          <input
            ref={imagesInput}
            type="file"
            accept="image/jpeg,image/png,image/webp,image/avif"
            multiple
            className="hidden"
            onChange={(event) => {
              addImages(Array.from(event.target.files ?? []));
              event.target.value = "";
            }}
          />
          <input
            ref={videoInput}
            type="file"
            accept="video/mp4,video/webm,video/quicktime"
            className="hidden"
            onChange={(event) => {
              const file = event.target.files?.[0];
              if (file) addVideo(file);
              event.target.value = "";
            }}
          />

          {(pendingImages.length > 0 || pendingVideo) && (
            <div className="flex flex-wrap items-center gap-2">
              {pendingImages.map((file, index) => (
                <div key={`${file.name}-${index}`} className="relative">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={previewUrls[index] ?? ""}
                    alt={file.name}
                    className="w-14 h-14 rounded-lg object-cover border border-orange-100"
                  />
                  <button
                    type="button"
                    onClick={() => {
                      setPendingImages((current) => current.filter((_, i) => i !== index));
                      setPreviewUrls((current) => current.filter((_, i) => i !== index));
                    }}
                    className="absolute -top-2 -right-2 w-5 h-5 rounded-full bg-white border border-gray-200 text-gray-500 text-[10px] font-bold"
                  >
                    ×
                  </button>
                </div>
              ))}
              {pendingVideo && (
                <span className="text-[11px] font-semibold text-orange-700 bg-white border border-orange-200 rounded-lg px-2 py-1">
                  Vidéo : {pendingVideo.name}
                  <button
                    type="button"
                    onClick={() => setPendingVideo(null)}
                    className="ml-2 text-gray-400 hover:text-red-500"
                  >
                    ×
                  </button>
                </span>
              )}
            </div>
          )}

          <p className="text-[11px] text-orange-800">
            {pendingImages.length > 0 || pendingVideo
              ? "Ces fichiers seront envoyés automatiquement dès l'enregistrement du produit."
              : `Jusqu'à ${MAX_IMAGES} images (5 Mo chacune, compressées automatiquement en WebP 1600 px ≈ 300 Ko + miniature 400 px) et une vidéo de 30 secondes maximum. Envoyées automatiquement à l'enregistrement.`}
          </p>
        </div>
      )}

      {progress.busy && (
        <p className="text-[11px] font-semibold text-orange-700">
          Téléversement : {progress.done}/{progress.total}…
        </p>
      )}
      {error && <p className="text-[11px] font-semibold text-orange-700">{error}</p>}

      <button
        type="button"
        onClick={() => setShowUrl((current) => !current)}
        className="self-start text-[11px] font-semibold text-gray-400 hover:text-gray-700"
      >
        {showUrl ? "Masquer l'URL externe" : "Utiliser une URL externe (avancé)"}
      </button>

      {showUrl && (
        <input
          type="url"
          value={product?.image ?? ""}
          onChange={(event) => onFallbackUrl && onFallbackUrl(event.target.value)}
          placeholder="https://…"
          className="w-full border border-gray-200 rounded-xl px-3 py-2 text-xs focus:outline-none focus:ring-2 focus:ring-orange-400"
        />
      )}
    </div>
  );
}
