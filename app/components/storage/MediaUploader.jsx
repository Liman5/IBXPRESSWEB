"use client";

/**
 * IBXpress – Composant de téléversement vers Cloudflare R2.
 *
 * Utilisable pour tous les médias PUBLICS (produits, boutiques) : le fichier est
 * envoyé directement au stockage après autorisation du serveur, puis enregistré.
 *
 * Le composant n'affiche jamais de secret : il ne connaît que l'URL présignée
 * temporaire fournie par l'API.
 */

import { useRef, useState } from "react";

import { uploadToStorage } from "../../lib/storage/clientUpload";
import { uploadProductImage } from "../../lib/storage/productImages";

const MAX_LOCAL_BYTES = {
  product_image: 5 * 1024 * 1024,
  product_video: 60 * 1024 * 1024,
  shop_banner: 8 * 1024 * 1024,
  shop_logo: 4 * 1024 * 1024,
  shop_gallery: 8 * 1024 * 1024,
};

export default function MediaUploader({
  scope,
  productId = null,
  kind = null,
  replaceIndex = null,
  accept = "image/*",
  label = "Téléverser un fichier",
  hint = "",
  disabled = false,
  disabledReason = "",
  compact = false,
  onUploaded,
}) {
  const inputRef = useRef(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [info, setInfo] = useState("");
  const [preview, setPreview] = useState("");

  async function handleFile(file) {
    setError("");
    setInfo("");

    const limit = MAX_LOCAL_BYTES[scope] ?? 8 * 1024 * 1024;
    if (file.size > limit) {
      setError(
        `Fichier trop volumineux : ${(file.size / (1024 * 1024)).toFixed(1)} Mo (maximum ${(
          limit /
          (1024 * 1024)
        ).toFixed(0)} Mo).`,
      );
      return;
    }

    setBusy(true);
    const registerPath = productId ? `/api/seller/products/${productId}/media` : "/api/seller/shop/media";

    const result =
      scope === "product_image" && productId
        ? // Photos PRODUIT : compression navigateur (1600 px WebP + miniature
          // 400 px) puis envoi direct vers R2 via une route dédiée.
          await uploadProductImage({ file, productId, registerPath })
        : await uploadToStorage({
            file,
            scope,
            productId,
            kind,
            replaceIndex,
            registerPath,
          });

    setBusy(false);

    if (!result.ok) {
      setError(result.reason || "Téléversement impossible.");
      return;
    }

    setInfo(
      scope === "product_image"
        ? "Image compressée (WebP 1600 px + miniature 400 px) et enregistrée."
        : "Fichier téléversé et enregistré.",
    );
    if (result.publicUrl) setPreview(result.publicUrl);
    if (onUploaded) onUploaded(result);
  }

  return (
    <div className="flex flex-col gap-2">
      <input
        ref={inputRef}
        type="file"
        accept={accept}
        className="hidden"
        onChange={(event) => {
          const file = event.target.files?.[0];
          event.target.value = "";
          if (file) void handleFile(file);
        }}
      />

      <button
        type="button"
        disabled={disabled || busy}
        onClick={() => inputRef.current?.click()}
        className={`flex items-center justify-center gap-2 border border-dashed rounded-xl font-semibold transition-colors ${
          compact ? "px-3 py-2 text-xs" : "px-4 py-3 text-sm"
        } ${
          disabled
            ? "border-gray-200 text-gray-400 cursor-not-allowed"
            : "border-orange-300 text-orange-600 hover:bg-orange-50"
        }`}
      >
        <span className="material-icons text-base">{busy ? "cloud_upload" : "upload"}</span>
        {busy ? "Téléversement…" : label}
      </button>

      {hint && !error && <p className="text-[11px] text-gray-400">{hint}</p>}
      {disabled && disabledReason && (
        <p className="text-[11px] text-amber-600">{disabledReason}</p>
      )}
      {error && <p className="text-[11px] text-red-600">{error}</p>}
      {info && !error && <p className="text-[11px] text-green-600">{info}</p>}

      {preview && (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={preview}
          alt="aperçu"
          className="mt-1 h-20 w-full rounded-xl object-cover border border-gray-100"
        />
      )}
    </div>
  );
}
