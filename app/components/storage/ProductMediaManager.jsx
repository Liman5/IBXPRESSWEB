"use client";

/**
 * IBXpress – Gestion des médias d'un produit (Cloudflare R2).
 *
 * Affiche les images et la vidéo de démonstration RÉELLEMENT stockées pour les
 * produits publiés du vendeur, et permet de les ajouter ou de les retirer.
 *
 * Le bucket utilisé est le bucket PUBLIC `IBXpress Storage`
 * (`products/{productId}/images|videos/…`). La vidéo est limitée à 30 secondes,
 * contrôlées côté navigateur puis revérifiées par le serveur.
 */

import { useCallback, useEffect, useState } from "react";

import MediaUploader from "./MediaUploader";
import { deleteProductMediaFile, fetchProductMedia } from "../../lib/storage/clientUpload";

function mediaUrl(item) {
  return item?.public_url ?? item?.publicUrl ?? null;
}

/**
 * Les grilles affichent la MINIATURE 400 px quand elle existe (migration 92) :
 * économie de données pour les acheteurs en 3G, et aperçu plus rapide.
 */
function thumbUrl(item) {
  return item?.thumbnail_url ?? item?.thumbnailUrl ?? mediaUrl(item);
}

export default function ProductMediaManager({ product, refreshKey = 0 }) {
  const productId = product?.id ?? null;
  const [media, setMedia] = useState([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    if (!productId) return;
    setLoading(true);
    setError("");
    try {
      const result = await fetchProductMedia(productId);
      if (!result.ok) {
        setError(
          result.reason === "signed_out"
            ? "Connectez-vous avec votre compte vendeur pour gérer les médias."
            : `Lecture impossible : ${result.reason}`,
        );
        setMedia([]);
        return;
      }
      setMedia(result.media ?? []);
    } catch {
      setError("Serveur injoignable.");
    } finally {
      setLoading(false);
    }
  }, [productId]);

  useEffect(() => {
    void load();
    // `refreshKey` permet de recharger la galerie après un téléversement différé
    // (images choisies avant l'enregistrement du produit).
  }, [load, refreshKey]);

  async function remove(mediaId) {
    const result = await deleteProductMediaFile(productId, mediaId);
    if (!result.ok) {
      setError(result.reason || "Suppression impossible.");
      return;
    }
    setMedia(result.mediaList ?? []);
  }

  const images = media.filter((item) => item.mediaType === "image");
  const videos = media.filter((item) => item.mediaType === "video");

  return (
    <div className="border border-gray-100 rounded-2xl p-4 bg-gray-50/60 flex flex-col gap-3">
      <div className="flex items-center justify-between gap-2">
        <div>
          <p className="text-xs font-bold text-gray-800 flex items-center gap-1">
            <span className="material-icons text-orange-500 text-base">cloud_upload</span>
            Médias stockés (Cloudflare R2)
          </p>
          <p className="text-[11px] text-gray-400">
            Images et vidéo de démonstration — bucket public IBXpress Storage
          </p>
        </div>
        <button
          type="button"
          onClick={() => void load()}
          className="text-[11px] font-semibold text-gray-500 hover:text-gray-800"
        >
          Actualiser
        </button>
      </div>

      {error && <p className="text-[11px] text-red-600">{error}</p>}
      {loading && <p className="text-[11px] text-gray-400">Chargement…</p>}

      {images.length > 0 && (
        <div className="grid grid-cols-3 sm:grid-cols-4 gap-2">
          {images.map((item) => (
            <div key={item.id} className="relative group">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={thumbUrl(item) || ""}
                alt="image produit"
                className="h-20 w-full rounded-xl object-cover border border-gray-100 bg-white"
              />
              <button
                type="button"
                onClick={() => void remove(item.id)}
                title="Supprimer cette image"
                className="absolute top-1 right-1 bg-white/90 rounded-lg px-1.5 py-0.5 text-[10px] font-bold text-red-600 opacity-0 group-hover:opacity-100 transition-opacity"
              >
                ✕
              </button>
            </div>
          ))}
        </div>
      )}

      {videos.length > 0 && (
        <div className="flex flex-col gap-2">
          {videos.map((item) => (
            <div key={item.id} className="flex items-center gap-2">
              <video
                src={mediaUrl(item) || ""}
                controls
                className="h-24 rounded-xl border border-gray-100 bg-black/5"
              />
              <div className="text-[11px] text-gray-500">
                <p>Vidéo de démonstration</p>
                <p>{item.durationSeconds ? `${Math.round(item.durationSeconds)} s` : ""}</p>
                <button
                  type="button"
                  onClick={() => void remove(item.id)}
                  className="text-red-600 font-semibold mt-1"
                >
                  Supprimer
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      {!loading && media.length === 0 && (
        <p className="text-[11px] text-gray-400">
          Aucun média stocké pour ce produit. Ajoutez une image ou une vidéo ci-dessous.
        </p>
      )}

      <div className="flex flex-col gap-2">
        <MediaUploader
          scope="product_image"
          productId={productId}
          accept="image/*"
          compact
          label={images.length === 0 ? "Ajouter une image" : "Ajouter une autre image"}
          hint="JPEG, PNG, WEBP ou AVIF — 5 Mo maximum. Compression automatique en WebP 1600 px (≈300 Ko) + miniature 400 px. 8 images par produit."
          onUploaded={(result) => setMedia(result.mediaList ?? media)}
        />
        <MediaUploader
          scope="product_video"
          productId={productId}
          accept="video/*"
          compact
          label={videos.length === 0 ? "Ajouter une vidéo (30 s max)" : "Remplacer la vidéo"}
          hint="MP4, MOV ou WEBM — 60 Mo maximum, 30 secondes maximum."
          onUploaded={(result) => setMedia(result.mediaList ?? media)}
        />
      </div>
    </div>
  );
}
