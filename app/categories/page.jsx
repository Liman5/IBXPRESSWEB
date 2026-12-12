"use client";

import Link from "next/link";
import { useMemo, useState } from "react";

import MainLayout from "../components/layout/MainLayout";
import ExplorerHeader from "../components/marketplace/ExplorerHeader";
import { CATEGORIES } from "../lib/mockMarketplace";
import { useCategoryTree } from "../lib/marketplace/categoryImages";
import { useMarketplaceCatalog } from "../lib/products/useMarketplaceCatalog";
import { useDisplayCurrency } from "../lib/useDisplayCurrency";

export default function CategoriesPage() {
  const catalog = useMarketplaceCatalog();
  const { money } = useDisplayCurrency();

  const tree = useCategoryTree();
  const [selected, setSelected] = useState(null);
  const routes = {
    computers: "electronics",
    "womens-fashion": "fashion",
    "mens-fashion": "fashion",
    shoes: "fashion",
    bags: "accessories",
    beauty: "cosmetics",
    health: "beauty-health",
    home: "home-furniture",
    kitchen: "home-furniture",
    appliances: "home-furniture",
    tools: "home-garden",
    jewelry: "accessories",
    office: "accessories",
  };
  const main = tree.map((c) => {
    const target = CATEGORIES.find(
      (item) => item.slug === (routes[c.id] ?? c.id),
    );
    return {
      ...c,
      label: c.name,
      value: c.id,
      slug: target?.slug ?? c.id,
      productValue: target?.value ?? c.name,
    };
  });
  const activeCategory = main.find((c) => c.id === selected) ?? main[0];
  const activeValue = activeCategory?.id;
  const productValue = activeCategory?.productValue;
  const ofCategory = useMemo(
    () =>
      catalog.products.filter(
        (product) =>
          product.category === productValue || product.category === activeValue,
      ),
    [catalog.products, activeValue, productValue],
  );

  const highlight = useMemo(
    () =>
      [...ofCategory].sort((a, b) => (b.sold || 0) - (a.sold || 0)).slice(0, 8),
    [ofCategory],
  );

  const subcategories = activeCategory?.subcategories ?? [];
  return (
    <MainLayout>
      <ExplorerHeader
        title="Catégories"
        subtitle={`${main.length} rayons · ${catalog.products.length} produit(s) publié(s)`}
        variant="blue"
        active="categories"
      />

      <div className="mx-auto flex max-w-7xl gap-3 px-2 py-3 sm:px-4">
        {/* RAIL DES RAYONS */}
        <aside className="w-[132px] shrink-0 overflow-hidden rounded-2xl border border-gray-100 bg-white shadow-sm sm:w-44">
          <ul className="divide-y divide-gray-50">
            {main.map((category) => {
              const active = category.value === activeValue;
              return (
                <li key={category.value}>
                  <button
                    type="button"
                    onClick={() => setSelected(category.value)}
                    aria-current={active ? "true" : undefined}
                    className={`w-full px-3 py-3 text-left text-[12px] leading-tight transition ${
                      active
                        ? "border-l-[3px] border-orange-500 bg-[#EFF5FF] font-extrabold text-gray-900"
                        : "font-semibold text-gray-600 hover:bg-gray-50"
                    }`}
                  >
                    {category.label}
                  </button>
                </li>
              );
            })}
          </ul>
        </aside>

        {/* PANNEAU DE DROITE */}
        <section className="min-w-0 flex-1">
          <div className="rounded-2xl border border-gray-100 bg-white p-3 shadow-sm sm:p-4">
            <div className="flex items-baseline gap-2">
              <h2 className="text-[13.5px] font-extrabold text-orange-600">
                À la une
              </h2>
              <p className="text-[10.5px] text-gray-500">
                Sélections, tendances et plus encore
              </p>
            </div>

            {highlight.length > 0 ? (
              <div className="mt-2 flex gap-3 overflow-x-auto pb-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
                {highlight.map((product) => (
                  <Link
                    key={product.id}
                    href={`/marketplace/product/${product.id}`}
                    className="group w-[96px] shrink-0 sm:w-[112px]"
                  >
                    <span className="block aspect-square w-full overflow-hidden rounded-xl bg-gray-100">
                      {product.image ? (
                        /* eslint-disable-next-line @next/next/no-img-element */
                        <img
                          src={product.image}
                          alt=""
                          loading="lazy"
                          className="h-full w-full object-cover transition group-hover:scale-105"
                        />
                      ) : null}
                    </span>
                    <span className="mt-1 block truncate text-[10.5px] font-semibold text-gray-700">
                      {product.name}
                    </span>
                    <span className="block text-[11px] font-extrabold text-gray-900">
                      {money ? money(product.price) : `${product.price} FCFA`}
                    </span>
                  </Link>
                ))}
              </div>
            ) : (
              <p className="mt-2 text-[11px] text-gray-500">
                Aucun produit dans ce rayon pour le moment.
              </p>
            )}
          </div>

          <div className="mt-3 rounded-2xl border border-gray-100 bg-white p-3 shadow-sm sm:p-4">
            <div className="flex items-center">
              <h2 className="flex-1 text-[13px] font-extrabold text-gray-900">
                Sous-catégories
              </h2>
              <Link
                href={`/category/${activeCategory?.slug ?? "all"}`}
                className="text-[11px] font-extrabold text-orange-600 hover:underline"
              >
                Tout voir
              </Link>
            </div>

            <div className="mt-2 grid grid-cols-3 gap-2 sm:grid-cols-4 lg:grid-cols-6">
              {subcategories.map((sub) => {
                const url = sub.image;
                return (
                  <Link
                    key={sub.id}
                    href={`/category/${activeCategory?.slug ?? "all"}`}
                    className="group text-center"
                  >
                    <span className="block aspect-square w-full overflow-hidden rounded-full bg-gray-100 p-[8%]">
                      {url ? (
                        /* eslint-disable-next-line @next/next/no-img-element */
                        <img
                          key={url}
                          src={url}
                          onError={(event) => {
                            event.currentTarget.hidden = true;
                          }}
                          alt=""
                          loading="lazy"
                          className="h-full w-full object-contain transition group-hover:scale-105"
                        />
                      ) : (
                        <span className="flex h-full w-full items-center justify-center">
                          <span
                            className="font-semibold text-gray-500"
                            aria-hidden="true"
                          >
                            {sub.name.slice(0, 2)}
                          </span>
                        </span>
                      )}
                    </span>
                    <span className="mt-1 block text-[10.5px] font-semibold leading-tight text-gray-700">
                      {sub.name}
                    </span>
                  </Link>
                );
              })}

              <Link
                href={`/category/${activeCategory?.slug ?? "all"}`}
                className="text-center"
              >
                <span className="flex aspect-square w-full items-center justify-center rounded-xl border border-dashed border-gray-300 bg-gray-50">
                  <span
                    className="material-icons text-gray-500"
                    aria-hidden="true"
                  >
                    more_horiz
                  </span>
                </span>
                <span className="mt-1 block text-[10.5px] font-semibold text-gray-700">
                  Tout voir
                </span>
              </Link>
            </div>
          </div>
        </section>
      </div>
    </MainLayout>
  );
}
