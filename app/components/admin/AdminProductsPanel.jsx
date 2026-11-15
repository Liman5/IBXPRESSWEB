"use client";

/**
 * IBXpress – Admin : CATALOGUE PRODUITS RANGÉ PAR CATÉGORIE.
 *
 * Objectif : que l'administration voie les produits de TOUS les vendeurs,
 * regroupés par catégorie, avec recherche et compteurs — au lieu d'une liste
 * plate impossible à ranger.
 *
 * Lecture seule : la modification d'un produit reste du ressort du vendeur.
 */

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";

import { liveApi } from "../../lib/live/client";

export default function AdminProductsPanel() {
  const [products, setProducts] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState("all");

  const refresh = useCallback(async () => {
    const result = await liveApi("/api/admin/products", { auth: true });
    if (!result.ok) {
      setError(result.reason || "Impossible de charger les produits.");
      setLoading(false);
      return;
    }
    setProducts(result.data?.products ?? []);
    setError("");
    setLoading(false);
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  /** Compteurs par catégorie (calculés une seule fois). */
  const counts = useMemo(() => {
    const map = new Map();
    for (const product of products) {
      map.set(product.category, (map.get(product.category) ?? 0) + 1);
    }
    return map;
  }, [products]);

  /** Filtrage puis REGROUPEMENT par catégorie. */
  const groups = useMemo(() => {
    const needle = query.trim().toLowerCase();
    const filtered = products.filter((product) => {
      if (category !== "all" && product.category !== category) return false;
      if (!needle) return true;
      return (
        product.name.toLowerCase().includes(needle) ||
        product.shopName.toLowerCase().includes(needle)
      );
    });

    const byCategory = new Map();
    for (const product of filtered) {
      const list = byCategory.get(product.category) ?? [];
      list.push(product);
      byCategory.set(product.category, list);
    }

    return [...byCategory.entries()]
      .sort((a, b) => a[0].localeCompare(b[0]))
      .map(([name, items]) => ({ name, items }));
  }, [products, query, category]);

  const activeCount = products.filter((product) => product.isActive).length;
  const outOfStock = products.filter((product) => product.stock <= 0).length;

  if (loading) {
    return <div className="h-24 animate-pulse rounded-2xl bg-zinc-100" />;
  }

  return (
    <div className="flex flex-col gap-4">
      <div className="rounded-2xl border border-gray-100 bg-white p-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="flex items-center gap-2 font-bold text-gray-900">
              <span className="material-icons text-red-600">inventory_2</span>
              Catalogue produits
            </h2>
            <p className="mt-1 text-xs text-gray-500">
              {products.length} produit(s) · {activeCount} en vente · {outOfStock} en rupture —
              classés par catégorie.
            </p>
          </div>
          <button
            type="button"
            onClick={() => void refresh()}
            className="flex items-center gap-1.5 rounded-xl border border-zinc-200 px-3 py-2 text-xs font-semibold text-zinc-600 hover:bg-zinc-50"
          >
            <span className="material-icons text-base">refresh</span>
            Actualiser
          </button>
        </div>

        <div className="mt-3">
          <input
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Rechercher un produit ou une boutique…"
            className="w-full rounded-xl border border-zinc-200 px-3 py-2 text-xs focus:outline-none focus:ring-2 focus:ring-red-300"
          />
        </div>

        {/* Filtres par catégorie : c'est le « rangement » demandé. */}
        <div className="mt-2 flex flex-wrap gap-1.5">
          <button
            type="button"
            onClick={() => setCategory("all")}
            className={`rounded-full px-2.5 py-1 text-[11px] font-bold ${
              category === "all" ? "bg-red-500 text-white" : "bg-zinc-100 text-zinc-600"
            }`}
          >
            Toutes ({products.length})
          </button>
          {[...counts.entries()]
            .sort((a, b) => a[0].localeCompare(b[0]))
            .map(([name, total]) => (
              <button
                key={name}
                type="button"
                onClick={() => setCategory(name)}
                className={`rounded-full px-2.5 py-1 text-[11px] font-bold ${
                  category === name ? "bg-red-500 text-white" : "bg-zinc-100 text-zinc-600"
                }`}
              >
                {name} ({total})
              </button>
            ))}
        </div>
      </div>

      {error ? (
        <p className="rounded-xl bg-red-50 px-3 py-2 text-sm font-semibold text-red-600">{error}</p>
      ) : null}

      {groups.length === 0 ? (
        <p className="rounded-2xl border border-dashed border-zinc-300 bg-white px-4 py-8 text-center text-sm text-zinc-500">
          Aucun produit ne correspond à ce filtre.
        </p>
      ) : (
        groups.map((group) => (
          <section key={group.name} className="rounded-2xl border border-gray-100 bg-white p-4">
            <h3 className="mb-2 flex items-center gap-2 text-sm font-bold uppercase tracking-wide text-zinc-500">
              <span className="material-icons text-base text-zinc-400">category</span>
              {group.name}
              <span className="rounded-full bg-zinc-100 px-2 py-0.5 text-[10px] font-bold text-zinc-600">
                {group.items.length}
              </span>
            </h3>

            <div className="flex flex-col gap-1.5">
              {group.items.map((product) => (
                <article
                  key={product.id}
                  className="flex flex-wrap items-center gap-2 rounded-xl border border-zinc-100 px-3 py-2"
                >
                  <span
                    className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                      !product.isActive
                        ? "bg-zinc-100 text-zinc-500"
                        : product.stock <= 0
                          ? "bg-rose-100 text-rose-700"
                          : "bg-emerald-100 text-emerald-700"
                    }`}
                  >
                    {!product.isActive ? "MASQUÉ" : product.stock <= 0 ? "RUPTURE" : "EN VENTE"}
                  </span>

                  <p className="min-w-0 flex-1 truncate text-sm font-semibold text-zinc-800">
                    {product.name}
                  </p>
                  <p className="truncate text-[11px] text-zinc-500">{product.shopName}</p>
                  {product.subcategory ? (
                    <span className="rounded bg-zinc-50 px-1.5 py-0.5 text-[10px] text-zinc-500">
                      {product.subcategory}
                    </span>
                  ) : null}
                  <p className="text-[11px] font-bold text-orange-600">
                    {Number(product.price).toLocaleString("fr-FR")} {product.currency ?? "XOF"}
                  </p>
                  <p className="text-[11px] text-zinc-500">{product.stock} en stock</p>
                  <Link
                    href={`/marketplace/product/${product.id}`}
                    className="rounded-lg border border-zinc-200 px-2 py-1 text-[10px] font-bold text-zinc-600 hover:bg-zinc-50"
                  >
                    Voir
                  </Link>
                </article>
              ))}
            </div>
          </section>
        ))
      )}
    </div>
  );
}
