"use client";
import { useState } from "react";
import Link from "next/link";
import MainLayout from "../components/layout/MainLayout";
import { useDisplayCurrency } from "../lib/useDisplayCurrency";
import { mockProducts } from "../lib/mockMarketplace";

const GLOBAL_SOURCES = ["Tous", "AliExpress", "Amazon", "Jumia", "Cdiscount"];

export default function GlobalProductsPage() {
  /** Produits enregistrés en FCFA : affichés dans la devise choisie. */
  const { money } = useDisplayCurrency();
  const [source, setSource] = useState("Tous");
  const [search, setSearch] = useState("");

  const products = mockProducts
    .filter((p) => {
      const matchSearch = !search || p.title.toLowerCase().includes(search.toLowerCase());
      return matchSearch;
    })
    .map((p, i) => ({
      ...p,
      source: GLOBAL_SOURCES[1 + (i % (GLOBAL_SOURCES.length - 1))],
      originalPrice: (p.price * 1.25).toFixed(2),
    }));

  const filtered = source === "Tous" ? products : products.filter((p) => p.source === source);

  return (
    <MainLayout>
      {/* Hero */}
      <div className="bg-gradient-to-r from-blue-600 to-indigo-600 py-14 text-center text-white">
        <div className="max-w-3xl mx-auto px-4">
          <span className="material-icons text-4xl text-blue-200 mb-3 block" aria-hidden="true">language</span>
          <h1 className="text-3xl font-extrabold mb-2">Produits Mondiaux</h1>
          <p className="text-blue-100">Découvrez des produits du monde entier à prix compétitifs</p>
        </div>
      </div>

      <div className="max-w-7xl mx-auto px-4 py-8">
        {/* Search + filters */}
        <div className="flex flex-col sm:flex-row gap-4 mb-8">
          <div className="relative flex-1">
            <span className="material-icons absolute left-3 top-2.5 text-gray-400" aria-hidden="true">search</span>
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Rechercher parmi les produits mondiaux..."
              className="w-full pl-10 pr-4 py-2.5 rounded-xl border border-gray-200 focus:outline-none focus:ring-2 focus:ring-blue-400 text-sm"
            />
          </div>
          <div className="flex gap-2 flex-wrap">
            {GLOBAL_SOURCES.map((s) => (
              <button
                key={s}
                onClick={() => setSource(s)}
                className={`px-4 py-2 rounded-full text-sm font-semibold transition-colors ${
                  source === s ? "bg-blue-600 text-white" : "bg-white border border-gray-200 text-gray-600 hover:border-blue-300"
                }`}
              >
                {s}
              </button>
            ))}
          </div>
        </div>

        <p className="text-sm text-gray-500 mb-5">{filtered.length} produit{filtered.length > 1 ? "s" : ""} trouvé{filtered.length > 1 ? "s" : ""}</p>

        <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-4">
          {filtered.map((p) => (
            <Link
              key={p.id}
              href={`/marketplace/product/${p.id}`}
              className="bg-white rounded-2xl border border-gray-100 hover:border-blue-200 hover:shadow-lg transition-all group overflow-hidden"
            >
              <div className="aspect-square overflow-hidden bg-gray-50 relative">
                <img
                  src={p.images?.[0] || p.image}
                  alt={p.title}
                  className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                />
                <span className="absolute top-2 left-2 bg-blue-600 text-white text-xs font-bold px-2 py-0.5 rounded-full">
                  {p.source}
                </span>
              </div>
              <div className="p-3">
                <div className="text-xs font-medium text-gray-700 line-clamp-2 mb-2">{p.title}</div>
                <div className="flex items-center gap-1">
                  <span className="text-orange-500 font-extrabold text-sm">{money(p.price, p.currency)}</span>
                  <span className="text-gray-400 text-xs line-through">{money(p.originalPrice, p.currency)}</span>
                </div>
              </div>
            </Link>
          ))}
        </div>
      </div>
    </MainLayout>
  );
}
