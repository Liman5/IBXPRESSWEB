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

function formatPrice(value) {
  const amount = Number(value);
  if (!Number.isFinite(amount)) return "—";
  return `${amount.toLocaleString("fr-FR")} FCFA`;
}

export default function FeaturedProductBar({ product, onClear }) {
  if (!product) return null;

  const outOfStock = Number(product.stock) <= 0;
  const unavailable = outOfStock || product.isActive === false;

  return (
    <div className="w-[118px] shrink-0 overflow-hidden rounded-2xl bg-white/95 shadow-lg shadow-black/40 backdrop-blur">
      <div className="relative aspect-square w-full bg-zinc-100">
        {product.imageUrl ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={product.imageUrl} alt={product.name} className="h-full w-full object-cover" />
        ) : (
          <span className="flex h-full w-full items-center justify-center text-zinc-400">
            <span className="material-icons text-2xl">image</span>
          </span>
        )}

        {outOfStock ? (
          <span className="absolute inset-x-0 bottom-0 bg-zinc-900/85 py-0.5 text-center text-[8px] font-bold text-white">
            RUPTURE
          </span>
        ) : null}
      </div>

      <div className="flex flex-col gap-0.5 px-2 py-1.5">
        <p className="line-clamp-1 text-[10px] font-bold text-zinc-900">{product.name}</p>
        <p className="text-[11px] font-extrabold text-orange-600">{formatPrice(product.price)}</p>
        <p className="text-[9px] font-semibold text-zinc-500">
          {outOfStock ? "0 en stock" : `${product.stock} en stock`}
        </p>

        <Link
          href={`/marketplace/product/${product.id}`}
          aria-disabled={unavailable}
          className={`mt-1 rounded-lg py-1 text-center text-[10px] font-extrabold text-white ${
            unavailable ? "pointer-events-none bg-zinc-300" : "bg-orange-500 hover:bg-orange-600"
          }`}
        >
          {unavailable ? "Indispo." : "Acheter"}
        </Link>

        {typeof onClear === "function" && (
          <button
            type="button"
            onClick={onClear}
            className="mt-0.5 text-[9px] font-semibold text-zinc-500 hover:text-zinc-700"
          >
            Retirer
          </button>
        )}
      </div>
    </div>
  );
}
