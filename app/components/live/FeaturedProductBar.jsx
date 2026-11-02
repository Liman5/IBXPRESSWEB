"use client";

/**
 * IBXpress – Live shopping : carte produit du plein écran.
 *
 * Format CARRÉ (photo carrée) + bouton « Acheter », pensé pour être posé sur la
 * vidéo sans la masquer : largeur fixe, texte court, taille réduite.
 *
 * Le prix, le stock et la disponibilité viennent du serveur (relus en base à
 * chaque réponse) : une rupture de stock apparaît donc immédiatement.
 */

import Link from "next/link";
import { useState } from "react";

function formatPrice(value) {
  const amount = Number(value);
  if (!Number.isFinite(amount)) return "—";
  return `${amount.toLocaleString("fr-FR")} FCFA`;
}

export default function FeaturedProductBar({
  product,
  onClear,
  onOpenImage,
  labels = [],
  imageUrl,
  clipUrl = null,
  lowData = false,
}) {
  const [collapsed, setCollapsed] = useState(false);
  if (!product) return null;

  const picture = imageUrl || product.imageUrl;

  const outOfStock = Number(product.stock) <= 0;
  const unavailable = outOfStock || product.isActive === false;

  return (
    <div
      className={`shrink-0 overflow-hidden rounded-xl bg-white/95 shadow-lg shadow-black/40 backdrop-blur transition-all ${
        collapsed ? "w-[64px]" : "w-[96px]"
      }`}
    >
      <button
        type="button"
        onClick={onOpenImage}
        disabled={typeof onOpenImage !== "function"}
        aria-label={typeof onOpenImage === "function" ? "Agrandir la photo du produit" : undefined}
        className="relative block aspect-square w-full bg-zinc-100 text-left disabled:cursor-default"
      >
        {clipUrl && !lowData ? (
          /*
           * CLIP DANS LA CARTE : muet + boucle, donc la lecture automatique est
           * autorisée par les navigateurs (un `<video>` avec son est bloqué).
           */
          <video
            key={clipUrl}
            src={clipUrl}
            muted
            loop
            autoPlay
            playsInline
            className="h-full w-full object-cover"
          />
        ) : picture ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={picture} alt={product.name} className="h-full w-full object-cover" />
        ) : (
          <span className="flex h-full w-full items-center justify-center text-zinc-400">
            <span className="material-icons text-lg">image</span>
          </span>
        )}

        {clipUrl ? (
          <span className="absolute left-1 top-1 flex items-center gap-0.5 rounded-full bg-black/60 px-1 py-[1px] text-[7px] font-black text-white">
            <span className="material-icons text-[9px]">play_arrow</span>
            CLIP
          </span>
        ) : null}

        {outOfStock ? (
          <span className="absolute inset-x-0 bottom-0 bg-zinc-900/85 py-0.5 text-center text-[7px] font-bold text-white">
            RUPTURE
          </span>
        ) : null}

        {typeof onOpenImage === "function" ? (
          <span className="absolute right-1 top-1 flex h-4 w-4 items-center justify-center rounded-full bg-black/50 text-white">
            <span className="material-icons text-[10px]">zoom_out_map</span>
          </span>
        ) : null}
      </button>

      {collapsed ? (
        <button
          type="button"
          onClick={() => setCollapsed(false)}
          aria-label="Agrandir la carte produit"
          className="flex w-full items-center justify-center py-1 text-zinc-600"
        >
          <span className="material-icons text-[13px]">open_in_full</span>
        </button>
      ) : (
        <div className="flex flex-col gap-0.5 px-1.5 py-1">
          {labels.length > 0 ? (
            <div className="flex flex-wrap gap-0.5">
              {labels.map((label) => (
                <span
                  key={label}
                  className="rounded bg-orange-100 px-1 py-0.5 text-[7px] font-bold text-orange-700"
                >
                  {label}
                </span>
              ))}
            </div>
          ) : null}
          <p className="line-clamp-1 text-[9px] font-bold text-zinc-900">{product.name}</p>
          <p className="text-[10px] font-extrabold text-orange-600">{formatPrice(product.price)}</p>
          <p className="text-[8px] font-semibold text-zinc-500">
            {outOfStock ? "0 en stock" : `${product.stock} en stock`}
          </p>

          <Link
            href={`/marketplace/product/${product.id}`}
            aria-disabled={unavailable}
            className={`mt-0.5 rounded-md py-1 text-center text-[9px] font-extrabold text-white ${
              unavailable ? "pointer-events-none bg-zinc-300" : "bg-orange-500 hover:bg-orange-600"
            }`}
          >
            {unavailable ? "Indispo." : "Acheter"}
          </Link>

          <div className="mt-0.5 flex items-center justify-between">
            <button
              type="button"
              onClick={() => setCollapsed(true)}
              className="text-[8px] font-semibold text-zinc-400 hover:text-zinc-600"
            >
              Réduire
            </button>
            {typeof onClear === "function" && (
              <button
                type="button"
                onClick={onClear}
                className="text-[8px] font-semibold text-zinc-500 hover:text-zinc-700"
              >
                Retirer
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
