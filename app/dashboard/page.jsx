"use client";

import { useState, useMemo, useEffect, Suspense } from "react";
import { useSearchParams } from "next/navigation";
import { SORT_OPTIONS, CATEGORIES } from "../lib/mockMarketplace";
import { useMarketplaceCatalog } from "../lib/products/useMarketplaceCatalog";
import ProductCard from "../components/marketplace/ProductCard";
import SkeletonCard from "../components/marketplace/SkeletonCard";
import FilterPanel from "../components/marketplace/FilterPanel";
import EmptyState from "../components/marketplace/EmptyState";
import CategoryBar from "../components/marketplace/CategoryBar";

/**
 * Filtres par défaut : AUCUN filtre n'est appliqué tant que l'acheteur n'a rien
 * choisi. `maxPrice` valait 500 par défaut, ce qui masquait silencieusement tous
 * les produits plus chers (ex. 15 000 FCFA) — la grille semblait donc déjà
 * filtrée. Le plafond n'est plus limitant et le prix n'est testé que si
 * l'utilisateur a réellement bougé le curseur (`priceTouched`).
 */
const DEFAULT_FILTERS = {
  category: "All",
  minPrice: 0,
  maxPrice: 1000000,
  minRating: 0,
  priceTouched: false,
};

function DashboardContent() {
  const searchParams = useSearchParams();
  const query = searchParams.get("q") || "";

  /**
   * Catalogue réel (base de données) — le marketplace n'utilise plus de données
   * figées : un produit publié par un vendeur apparaît ici immédiatement. Si la
   * base est vide ou injoignable, `isDemo` passe à true et l'interface le dit.
   */
  const catalog = useMarketplaceCatalog();
  const mockProducts = catalog.products;
  const mockSellers = catalog.sellers;

  const [loading, setLoading] = useState(true);
  const [filters, setFilters] = useState(DEFAULT_FILTERS);
  const [sort, setSort] = useState("popular");
  const [cart, setCart] = useState([]);
  const [addedId, setAddedId] = useState(null);
  const [filterOpen, setFilterOpen] = useState(false);

  // Le chargement suit le catalogue réel (plus de délai simulé).
  useEffect(() => {
    setLoading(catalog.loading);
  }, [catalog.loading]);

  // Sync cart count
  useEffect(() => {
    try {
      setCart(JSON.parse(localStorage.getItem("ibx_cart") || "[]"));
    } catch {
      setCart([]);
    }
  }, []);

  const handleAddToCart = (product) => {
    const updated = [...cart];
    const idx = updated.findIndex((i) => i.id === product.id);
    if (idx >= 0) {
      updated[idx].qty = (updated[idx].qty || 1) + 1;
    } else {
      updated.push({ ...product, qty: 1 });
    }
    localStorage.setItem("ibx_cart", JSON.stringify(updated));
    window.dispatchEvent(new Event("cart-updated"));
    setCart(updated);
    setAddedId(product.id);
    setTimeout(() => setAddedId(null), 1800);
  };

  const changeFilter = (key, value) => {
    setFilters((prev) => ({
      ...prev,
      [key]: value,
      // Toute interaction avec le prix marque le filtre comme « utilisé » :
      // avant cela, le prix ne restreint rien.
      ...(key === "minPrice" || key === "maxPrice" ? { priceTouched: true } : {}),
    }));
  };

  const filtered = useMemo(() => {
    let list = mockProducts.filter((p) => {
      if (filters.category !== "All" && p.category !== filters.category) return false;
      if (filters.priceTouched && (p.price < filters.minPrice || p.price > filters.maxPrice)) {
        return false;
      }
      if (filters.minRating > 0 && p.rating < filters.minRating) return false;
      if (query && !p.name.toLowerCase().includes(query.toLowerCase())) return false;
      return true;
    });

    switch (sort) {
      case "price-asc":   list = [...list].sort((a, b) => a.price - b.price); break;
      case "price-desc":  list = [...list].sort((a, b) => b.price - a.price); break;
      case "rating":      list = [...list].sort((a, b) => b.rating - a.rating); break;
      case "newest":      list = [...list].reverse(); break;
      default:            list = [...list].sort((a, b) => b.sold - a.sold);
    }
    return list;
  }, [filters, sort, query, mockProducts]);

  // Trending = top 6 par ventes
  const trending = useMemo(
    () => [...mockProducts].sort((a, b) => (b.sold ?? 0) - (a.sold ?? 0)).slice(0, 6),
    [mockProducts]
  );

  // Recommended = les mieux notés
  const recommended = useMemo(
    () => [...mockProducts].sort((a, b) => (b.rating ?? 0) - (a.rating ?? 0)).slice(0, 6),
    [mockProducts]
  );

  // Recently viewed (from localStorage)
  const [recentIds, setRecentIds] = useState([]);
  useEffect(() => {
    try {
      const ids = JSON.parse(localStorage.getItem("ibx_recent") || "[]");
      setRecentIds(ids.slice(0, 6));
    } catch {
      setRecentIds([]);
    }
  }, []);
  const recentProducts = recentIds
    .map((id) => mockProducts.find((p) => p.id === id))
    .filter(Boolean);

  // Live sellers banner
  const liveSellers = mockSellers.filter((s) => s.isLive);

  return (
    <div className="space-y-8">

      {/* Bandeau discret : indique la provenance des données (jamais de faux réel) */}
      {catalog.isDemo && (
        <div className="flex flex-wrap items-center gap-2 bg-amber-50 border border-amber-200 text-amber-800 text-xs rounded-xl px-3 py-2">
          <span className="material-icons text-base" aria-hidden="true">info</span>
          <span className="font-semibold">Vitrine de démonstration</span>
          <span className="text-amber-700">
            {catalog.error
              ? `Catalogue réel indisponible (${catalog.error}).`
              : "Aucun produit publié pour le moment : les articles affichés ne sont pas commandables."}
          </span>
        </div>
      )}

      {/* ── Category bar ── */}
      <CategoryBar
        activeCategory={filters.category}
        onSelect={(cat) => changeFilter("category", cat.value)}
      />
      {liveSellers.length > 0 && (
        <section>
          <div className="flex items-center gap-2 mb-3">
            <span className="w-2.5 h-2.5 rounded-full bg-red-500 animate-livePing inline-block" />
            <h2 className="text-base font-bold text-gray-900">Live Now</h2>
          </div>
          <div className="flex gap-3 overflow-x-auto pb-1 scrollbar-none">
            {liveSellers.map((seller) => (
              <a
                key={seller.id}
                href={seller.liveUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="flex-shrink-0 flex items-center gap-3 bg-gradient-to-r from-red-600 to-red-500 text-white px-4 py-3 rounded-2xl shadow hover:from-red-700 hover:to-red-600 transition-all"
              >
                <img src={seller.logo} alt={seller.name} className="w-9 h-9 rounded-full border-2 border-white/50 object-cover" />
                <div>
                  <p className="text-xs font-bold leading-none">{seller.name}</p>
                  <p className="text-[10px] text-red-100 mt-0.5">Tap to watch live</p>
                </div>
                <span aria-hidden="true" className="material-icons text-lg ml-1">live_tv</span>
              </a>
            ))}
          </div>
        </section>
      )}

      {/* ── Trending products ── */}
      <section>
        <div className="flex items-center justify-between mb-3">
          <h2 className="text-base font-bold text-gray-900 flex items-center gap-2">
            <span aria-hidden="true" className="material-icons text-orange-500 text-lg">local_fire_department</span>
            Trending Products
          </h2>
        </div>
        <div className="flex gap-3 overflow-x-auto pb-2 scrollbar-none -mx-1 px-1">
          {loading
            ? Array.from({ length: 5 }).map((_, i) => (
                <div key={i} className="flex-shrink-0 w-44">
                  <SkeletonCard />
                </div>
              ))
            : trending.map((p) => (
                <div key={p.id} className="flex-shrink-0 w-44">
                  <ProductCard product={p} onAddToCart={handleAddToCart} />
                </div>
              ))}
        </div>
      </section>

      {/* ── Main grid + filters ── */}
      <section>
        <div className="flex flex-col lg:flex-row gap-6">

          {/* Filter — desktop sidebar */}
          <div className="hidden lg:block w-52 flex-shrink-0">
            <FilterPanel filters={filters} onChange={changeFilter} onReset={() => setFilters(DEFAULT_FILTERS)} />
          </div>

          {/* Products */}
          <div className="flex-1 min-w-0">

            {/* Sort + mobile filter toggle */}
            <div className="flex items-center justify-between gap-3 mb-4 flex-wrap">
              <div className="flex items-center gap-2">
                {/* Mobile filter button */}
                <button
                  onClick={() => setFilterOpen(true)}
                  className="lg:hidden flex items-center gap-1.5 text-sm font-semibold text-gray-700 bg-white border border-gray-200 px-3 py-2 rounded-xl shadow-sm hover:border-orange-300 transition-colors"
                >
                  <span aria-hidden="true" className="material-icons text-sm text-orange-500">tune</span>
                  Filter
                </button>
                <p className="text-sm text-gray-500">
                  {loading ? "Loading…" : <><span className="font-semibold text-gray-800">{filtered.length}</span> results{query && <> for "<span className="text-orange-600">{query}</span>"</>}</>}
                </p>
              </div>

              <select
                value={sort}
                onChange={(e) => setSort(e.target.value)}
                className="text-sm border border-gray-200 rounded-xl px-3 py-2 bg-white shadow-sm focus:outline-none focus:ring-2 focus:ring-orange-400 font-medium"
              >
                {SORT_OPTIONS.map((o) => (
                  <option key={o.value} value={o.value}>{o.label}</option>
                ))}
              </select>
            </div>

            {loading ? (
              <div className="grid grid-cols-3 sm:grid-cols-3 xl:grid-cols-4 gap-2 sm:gap-4">
                {Array.from({ length: 8 }).map((_, i) => <SkeletonCard key={i} />)}
              </div>
            ) : filtered.length === 0 ? (
              <EmptyState
                icon="search_off"
                title="No products found"
                description="Try adjusting the filters or search term."
                actionLabel="Reset filters"
                onAction={() => setFilters(DEFAULT_FILTERS)}
              />
            ) : (
              <div className="grid grid-cols-3 sm:grid-cols-3 xl:grid-cols-4 gap-2 sm:gap-4">
                {filtered.map((p) => (
                  <ProductCard key={p.id} product={p} onAddToCart={handleAddToCart} />
                ))}
              </div>
            )}
          </div>
        </div>
      </section>

      {/* ── Recommended for you ── */}
      <section>
        <div className="flex items-center gap-2 mb-3">
          <span aria-hidden="true" className="material-icons text-purple-500 text-lg">auto_awesome</span>
          <h2 className="text-base font-bold text-gray-900">Recommended for You</h2>
        </div>
        <div className="grid grid-cols-3 sm:grid-cols-3 xl:grid-cols-6 gap-2 sm:gap-3">
          {loading
            ? Array.from({ length: 6 }).map((_, i) => <SkeletonCard key={i} />)
            : recommended.map((p) => <ProductCard key={p.id} product={p} onAddToCart={handleAddToCart} />)}
        </div>
      </section>

      {/* ── Recently viewed ── */}
      {recentProducts.length > 0 && (
        <section>
          <div className="flex items-center gap-2 mb-3">
            <span aria-hidden="true" className="material-icons text-blue-500 text-lg">history</span>
            <h2 className="text-base font-bold text-gray-900">Recently Viewed</h2>
          </div>
          <div className="flex gap-3 overflow-x-auto pb-2 scrollbar-none">
            {recentProducts.map((p) => (
              <div key={p.id} className="flex-shrink-0 w-44">
                <ProductCard product={p} onAddToCart={handleAddToCart} />
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Mobile filter drawer */}
      {filterOpen && (
        <div className="fixed inset-0 z-50 flex lg:hidden">
          <div className="absolute inset-0 bg-black/40" onClick={() => setFilterOpen(false)} />
          <div className="relative ml-auto w-72 h-full bg-gray-50 overflow-y-auto p-4 shadow-xl">
            <button
              onClick={() => setFilterOpen(false)}
              className="absolute top-4 right-4 text-gray-500 hover:text-gray-700"
              aria-label="Close filters"
            >
              <span aria-hidden="true" className="material-icons">close</span>
            </button>
            <h3 className="text-base font-bold text-gray-900 mb-4">Filters</h3>
            <FilterPanel
              filters={filters}
              onChange={changeFilter}
              onReset={() => { setFilters(DEFAULT_FILTERS); setFilterOpen(false); }}
            />
          </div>
        </div>
      )}
    </div>
  );
}

export default function DashboardPage() {
  return (
    <Suspense
      fallback={
        <div className="grid grid-cols-3 sm:grid-cols-3 xl:grid-cols-4 gap-2 sm:gap-4">
          {Array.from({ length: 8 }).map((_, i) => (
            <SkeletonCard key={i} />
          ))}
        </div>
      }
    >
      <DashboardContent />
    </Suspense>
  );
}
