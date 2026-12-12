"use client";

/**
 * IBXpress – grille de produits compacte du profil (Favoris / Recommandations).
 *
 * Un seul rendu pour les deux sections : image, nom, prix, et un cœur de retrait
 * quand `onRemove` est fourni (section Favoris).
 */

import ProductCard from "../marketplace/ProductCard";

export default function ProfileProductGrid({ products, emptyLabel, onRemove }) {
  if (!products || products.length === 0) {
    return <p className="text-xs text-gray-400">{emptyLabel}</p>;
  }

  return (
    <div className={onRemove?"flex gap-2 overflow-x-auto pb-2":"grid grid-cols-2 gap-2 sm:grid-cols-4"}>
      {products.map((product) => (
        <div
          key={product.id}
          className={onRemove?"relative w-32 shrink-0":"relative min-w-0"}
        >
          <ProductCard compact minimal product={product} />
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
