"use client";

/**
 * IBXpress – grille de produits compacte du profil (Favoris / Recommandations).
 *
 * Un seul rendu pour les deux sections : image, nom, prix, et un cœur de retrait
 * quand `onRemove` est fourni (section Favoris).
 */

import Link from "next/link";

export default function ProfileProductGrid({ products, emptyLabel, onRemove }) {
  if (!products || products.length === 0) {
    return <p className="text-xs text-gray-400">{emptyLabel}</p>;
  }

  return (
    <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
      {products.map((product) => (
        <div
          key={product.id}
          className="group relative overflow-hidden rounded-xl border border-gray-100 bg-white"
        >
          <Link href={`/marketplace/product/${product.id}`} className="block">
            <span className="block h-24 overflow-hidden bg-gray-50">
              {product.image ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={product.image}
                  alt={product.name}
                  className={`h-full w-full object-cover transition-transform group-hover:scale-105 ${
                    product.unavailable ? "opacity-60" : ""
                  }`}
                />
              ) : (
                <span className="flex h-full w-full items-center justify-center text-gray-300">
                  <span className="material-icons" aria-hidden="true">
                    image
                  </span>
                </span>
              )}
            </span>
            <span className="block p-2">
              <span className="block truncate text-[11px] font-semibold text-gray-800">
                {product.name}
              </span>
              {product.unavailable ? (
                <span className="mt-0.5 block text-[10px] font-bold text-red-500">Indisponible</span>
              ) : (
                <span className="mt-0.5 block text-[11px] font-bold text-orange-600">
                  {Number(product.price || 0).toLocaleString("fr-FR")}
                </span>
              )}
            </span>
          </Link>
          {onRemove ? (
            <button
              type="button"
              onClick={() => onRemove(product.id)}
              title="Retirer des favoris"
              aria-label={`Retirer ${product.name} des favoris`}
              className="absolute right-1.5 top-1.5 flex h-6 w-6 items-center justify-center rounded-full bg-white/95 text-red-500 shadow-sm"
            >
              <span className="material-icons" style={{ fontSize: "14px" }}>
                favorite
              </span>
            </button>
          ) : null}
        </div>
      ))}
    </div>
  );
}
