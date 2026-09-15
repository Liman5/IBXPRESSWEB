"use client";

/**
 * IBXpress – Champ d'image d'un produit (remplace l'ancien champ « URL »).
 *
 * Un produit ne peut recevoir de vraies images et une vidéo que s'il existe en
 * base. Deux cas :
 *   1. le produit est déjà publié (identifiant UUID) → gestionnaire de médias R2
 *      (téléversement multiple + vidéo 30 s + suppression) ;
 *   2. le produit n'existe que dans le navigateur (démonstration) → le bouton
 *      « Publier dans ma boutique » le crée réellement, puis les téléversements
 *      deviennent disponibles.
 *
 * L'URL externe n'est plus le chemin normal : elle reste acceptée pour ne pas
 * casser un produit existant, mais elle est reléguée dans un champ facultatif.
 */

import { useEffect, useState } from "react";

import ProductMediaManager from "./ProductMediaManager";
import { getAccessToken } from "../../lib/delivery/clientApi";

const UUID_RE = /^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$/;

export default function ProductImageField({ product, onPublished, onFallbackUrl }) {
  const productRealId =
    product?.realId ?? (product?.id && UUID_RE.test(product.id) ? product.id : null);
  /** Un produit sans aucun identifiant est un nouveau produit pas encore enregistré. */
  const isNewProduct = !product?.id && !productRealId;

  const [realId, setRealId] = useState(productRealId);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [showUrl, setShowUrl] = useState(false);

  /**
   * Le produit est publié depuis cette même fenêtre : l'identifiant arrive par
   * les propriétés APRÈS le premier rendu. Sans cette synchronisation, le
   * gestionnaire d'images et de vidéo n'apparaîtrait jamais.
   */
  useEffect(() => {
    if (productRealId && productRealId !== realId) setRealId(productRealId);
  }, [productRealId, realId]);

  async function publish() {
    setBusy(true);
    setError("");
    try {
      // Le jeton est indispensable : l'API refuse toute publication anonyme.
      const token = await getAccessToken();
      if (!token) {
        setError("Connectez-vous avec votre compte vendeur pour publier ce produit.");
        return;
      }

      const response = await fetch("/api/seller/products", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify({
          name: product?.title ?? product?.name ?? "",
          category: product?.category ?? "Electronics",
          price: Number(product?.price) || 0,
          stock: Number(product?.stock) || 0,
          description: product?.description ?? null,
          isActive: (product?.status ?? "active") === "active",
        }),
      });
      const payload = await response.json().catch(() => null);

      if (!response.ok || !payload?.ok) {
        setError(payload?.error || `Publication refusée (HTTP ${response.status})`);
        return;
      }

      const productId = payload.data?.productId ?? null;
      if (!productId) {
        setError("La publication n'a pas renvoyé d'identifiant de produit.");
        return;
      }

      setRealId(productId);
      if (onPublished) onPublished(productId);
    } catch {
      setError("Serveur injoignable.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex flex-col gap-2">
      {realId ? (
        <ProductMediaManager product={{ id: realId, name: product?.title ?? "" }} />
      ) : isNewProduct ? (
        /* Nouveau produit : le bouton « Enregistrer » le publie déjà, puis le
           gestionnaire d'images et de vidéo apparaît dans cet même fenêtre. */
        <div className="border border-dashed border-gray-200 bg-gray-50 rounded-xl p-3">
          <p className="text-[11px] text-gray-600">
            <strong>Enregistrez d&apos;abord le produit</strong> (bouton orange en bas de cette
            fenêtre). Les images et la vidéo s&apos;ajouteront ici automatiquement, sans changer
            d&apos;écran.
          </p>
        </div>
      ) : (
        <div className="border border-dashed border-orange-200 bg-orange-50/50 rounded-xl p-3 flex flex-col gap-2">
          <p className="text-[11px] text-orange-800">
            Ce produit a été créé sur cet appareil uniquement : publiez-le pour pouvoir
            <strong> téléverser des images et une vidéo</strong> (stockage Cloudflare R2).
          </p>
          <button
            type="button"
            disabled={busy}
            onClick={() => void publish()}
            className="self-start text-xs font-bold px-3 py-2 rounded-xl bg-orange-500 text-white hover:bg-orange-600 disabled:opacity-50"
          >
            {busy ? "Publication…" : "Publier dans ma boutique"}
          </button>
          {error && <p className="text-[11px] text-red-600">{error}</p>}
        </div>
      )}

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
