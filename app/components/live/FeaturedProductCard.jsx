"use client";

/**
 * IBXpress – Live shopping : produit présenté.
 *
 * Les valeurs affichées viennent du serveur (relues en base a chaque reponse) :
 * une rupture de stock ou un changement de prix apparaît donc immediatement,
 * sans rechargement de la page.
 *
 * « Acheter » mene au tunnel existant : la fiche produit du catalogue.
 */

import Link from "next/link";

function formatPrice(value) {
  const amount = Number(value);
  if (!Number.isFinite(amount)) return "—";
  return `${amount.toLocaleString("fr-FR")} FCFA`;
}

export default function FeaturedProductCard({
  product,
  onClear,
  showBuy = true,
  className = "",
}) {
  if (!product) {
    return (
      <div
        className={`flex flex-col items-center justify-center gap-2 rounded-2xl border border-dashed border-zinc-300 bg-white p-6 text-center ${className}`}
      >
        <span className="material-icons text-3xl text-zinc-300">inventory_2</span>
        <p className="text-sm font-semibold text-zinc-600">Aucun produit présenté</p>
        <p className="text-xs text-zinc-400">
          Le vendeur choisira un produit à mettre en avant.
        </p>
      </div>
    );
  }

  const outOfStock = product.stock <= 0;
  const unavailable = outOfStock || product.isActive === false;

  return (
    <div className={`overflow-hidden rounded-2xl border border-zinc-200 bg-white ${className}`}>
      <div className="relative aspect-square w-full bg-zinc-50">
        {product.imageUrl ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={product.imageUrl}
            alt={product.name}
            className="h-full w-full object-contain"
          />
        ) : (
          <div className="flex h-full w-full items-center justify-center">
            <span className="material-icons text-5xl text-zinc-300">image</span>
          </div>
        )}

        {outOfStock && (
          <span className="absolute left-2 top-2 rounded-full bg-zinc-900 px-2 py-1 text-[10px] font-bold text-white">
            RUPTURE DE STOCK
          </span>
        )}
      </div>

      <div className="flex flex-col gap-2 p-3">
        <p className="line-clamp-2 text-sm font-bold text-zinc-900">{product.name}</p>

        <div className="flex items-center justify-between gap-2">
          <p className="text-lg font-extrabold text-orange-600">{formatPrice(product.price)}</p>
          <p className="text-[11px] font-semibold text-zinc-500">
            {outOfStock ? "0 en stock" : `${product.stock} en stock`}
          </p>
        </div>

        <div className="flex items-center gap-2">
          {showBuy && (
            <Link
              href={`/marketplace/product/${product.id}`}
              className={`flex-1 rounded-xl px-3 py-2.5 text-center text-sm font-bold text-white ${
                unavailable
                  ? "pointer-events-none bg-zinc-300"
                  : "bg-orange-500 hover:bg-orange-600"
              }`}
              aria-disabled={unavailable}
            >
              {unavailable ? "Indisponible" : "Acheter"}
            </Link>
          )}

          {typeof onClear === "function" && (
            <button
              type="button"
              onClick={onClear}
              className="rounded-xl border border-zinc-200 px-3 py-2.5 text-xs font-semibold text-zinc-600 hover:bg-zinc-50"
            >
              Retirer
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
