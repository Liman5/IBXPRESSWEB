"use client";

import Link from "next/link";
import { useMemo, useState } from "react";

import MainLayout from "../components/layout/MainLayout";
import { useAllFavoriteProducts, toggleFavorite } from "../lib/products/favorites";
import { blockerLabels } from "../lib/products/visibility";
import { useDisplayCurrency } from "../lib/useDisplayCurrency";

/**
 * IBXpress – « Mes favoris » (page dédiée, ouverte par « Voir tout »).
 *
 * Le profil n'affiche que 2 favoris ; cette page liste TOUS les favoris de la
 * personne, dans l'ordre où ils ont été ajoutés (le plus récent en tête).
 *
 * Règles de visibilité (voir `lib/products/visibility.js`) : un favori devenu
 * rupture de stock / sans image / d'une boutique suspendue RESTE dans la liste,
 * avec un badge « Indisponible » et la raison — il ne disparaît jamais sans
 * explication. Un produit réellement supprimé apparaît comme « Produit retiré ».
 */
export default function FavoritesPage() {
  const favorites = useAllFavoriteProducts();
  const { money } = useDisplayCurrency();
  /** Favori en cours de retrait (retour visuel immédiat). */
  const [removing, setRemoving] = useState("");

  const categories = useMemo(() => {
    const counts = new Map();
    for (const item of favorites.items) {
      const category = item.product?.category;
      if (!category) continue;
      counts.set(category, (counts.get(category) ?? 0) + 1);
    }
    return [...counts.entries()].sort((a, b) => b[1] - a[1]).slice(0, 6);
  }, [favorites.items]);

  const remove = (id) => {
    setRemoving(String(id));
    toggleFavorite(id);
    setTimeout(() => setRemoving(""), 400);
  };

  return (
    <MainLayout>
      <div className="mx-auto max-w-7xl px-4 py-8">
        <nav className="mb-4 flex items-center gap-1 text-xs text-gray-400">
          <Link href="/profile" className="transition-colors hover:text-orange-500">
            Mon compte
          </Link>
          <span aria-hidden="true" className="material-icons text-xs">
            chevron_right
          </span>
          <span className="font-medium text-gray-600">Mes favoris</span>
        </nav>

        <div className="mb-6 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <span aria-hidden="true" className="material-icons text-3xl text-red-500">
              favorite
            </span>
            <div>
              <h1 className="text-2xl font-extrabold text-gray-900">Mes favoris</h1>
              <p className="text-sm text-gray-500">
                {favorites.ids.length === 0
                  ? "Aucun produit enregistré pour le moment."
                  : `${favorites.ids.length} produit${favorites.ids.length > 1 ? "s" : ""} enregistré${favorites.ids.length > 1 ? "s" : ""}`}
              </p>
            </div>
          </div>
          <Link
            href="/dashboard"
            className="flex items-center gap-1 rounded-xl border border-gray-200 px-4 py-2 text-sm font-semibold text-gray-700 transition-colors hover:bg-gray-50"
          >
            <span aria-hidden="true" className="material-icons text-base">
              storefront
            </span>
            Continuer mes achats
          </Link>
        </div>

        {/* Catégories représentées (repère de lecture, aucun filtre imposé). */}
        {categories.length > 0 ? (
          <div className="mb-5 flex flex-wrap gap-2">
            {categories.map(([category, count]) => (
              <span
                key={category}
                className="rounded-full bg-orange-50 px-3 py-1 text-[11px] font-semibold text-orange-600"
              >
                {category} · {count}
              </span>
            ))}
          </div>
        ) : null}

        {favorites.loading ? (
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
            {Array.from({ length: 4 }).map((_, index) => (
              <div
                key={index}
                className="h-48 animate-pulse rounded-2xl border border-gray-100 bg-white"
              />
            ))}
          </div>
        ) : favorites.error ? (
          <div className="rounded-2xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
            {favorites.error}
          </div>
        ) : favorites.items.length === 0 ? (
          <div className="rounded-2xl border border-gray-100 bg-white px-6 py-12 text-center">
            <span aria-hidden="true" className="material-icons text-4xl text-gray-300">
              favorite_border
            </span>
            <p className="mt-3 text-sm font-bold text-gray-700">Aucun favori pour le moment</p>
            <p className="mt-1 text-xs text-gray-500">
              Ouvrez un produit et touchez le cœur : il apparaîtra ici.
            </p>
            <Link
              href="/dashboard"
              className="mt-4 inline-flex items-center gap-1 rounded-xl bg-orange-500 px-4 py-2 text-sm font-bold text-white hover:bg-orange-600"
            >
              Découvrir les produits
            </Link>
          </div>
        ) : (
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
            {favorites.items.map((item) => {
              const product = item.product;
              const unavailable = !item.available;
              const reasons = blockerLabels(item.blockers);

              return (
                <div
                  key={item.id}
                  className={`group relative overflow-hidden rounded-2xl border bg-white ${
                    unavailable ? "border-red-100" : "border-gray-100"
                  }`}
                >
                  <Link
                    href={`/marketplace/product/${item.id}`}
                    className="block"
                    aria-label={product ? product.name : "Produit retiré"}
                  >
                    <span className="block aspect-square overflow-hidden bg-gray-50">
                      {product && (product.images?.[0] || product.image) ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img
                          src={product.images?.[0] || product.image}
                          alt={product.name}
                          className={`h-full w-full object-cover transition-transform group-hover:scale-105 ${
                            unavailable ? "opacity-60" : ""
                          }`}
                        />
                      ) : (
                        <span className="flex h-full w-full items-center justify-center text-gray-300">
                          <span className="material-icons text-3xl" aria-hidden="true">
                            image
                          </span>
                        </span>
                      )}
                    </span>
                    <span className="block p-3">
                      <span className="block truncate text-xs font-semibold text-gray-800">
                        {product?.name ?? "Produit retiré"}
                      </span>
                      {product?.category ? (
                        <span className="mt-0.5 block truncate text-[10px] text-gray-400">
                          {product.category}
                        </span>
                      ) : null}
                      {unavailable ? (
                        <span className="mt-1 flex flex-wrap items-center gap-1">
                          <span className="rounded-full bg-red-50 px-2 py-0.5 text-[10px] font-bold text-red-600">
                            Indisponible
                          </span>
                          {reasons.length > 0 && reasons[0] !== "missing" ? (
                            <span className="text-[10px] text-red-500">{reasons[0]}</span>
                          ) : null}
                        </span>
                      ) : (
                        <span className="mt-1 block text-xs font-extrabold text-orange-600">
                          {money(product.price, product.currency)}
                        </span>
                      )}
                    </span>
                  </Link>

                  <button
                    type="button"
                    onClick={() => remove(item.id)}
                    title="Retirer des favoris"
                    aria-label={`Retirer ${product?.name ?? "ce produit"} des favoris`}
                    className="absolute right-2 top-2 flex h-7 w-7 items-center justify-center rounded-full bg-white/95 text-red-500 shadow-sm"
                    disabled={removing === item.id}
                  >
                    <span aria-hidden="true" className="material-icons" style={{ fontSize: "16px" }}>
                      favorite
                    </span>
                  </button>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </MainLayout>
  );
}
