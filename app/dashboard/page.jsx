"use client";

import { useState, useMemo, useEffect, Suspense } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { SORT_OPTIONS, CATEGORIES } from "../lib/mockMarketplace";
import { normalizeShopCategory } from "../lib/products/categories";
import { useMarketplaceCatalog } from "../lib/products/useMarketplaceCatalog";
import ProductCard from "../components/marketplace/ProductCard";
import SkeletonCard from "../components/marketplace/SkeletonCard";
import FilterPanel from "../components/marketplace/FilterPanel";
import EmptyState from "../components/marketplace/EmptyState";
import CategoryBar from "../components/marketplace/CategoryBar";
import MarketplaceBanner from "../components/marketplace/MarketplaceBanner";
import { useMarketplaceBanners } from "../lib/products/useMarketplaceBanners";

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
    // La boutique montre TOUS les produits. Le choix d'une catégorie se fait sur
    // la page de la catégorie (adresse dédiée) ; ici, seuls la recherche, le prix
    // et la note restreignent la liste. La comparaison reste TOLÉRANTE : une
    // valeur enregistrée sous une autre forme (ancienne catégorie, accents,
    // majuscules) ne rend jamais un produit invisible.
    const catChoisie = filters.category === "All" ? null : normalizeShopCategory(filters.category);
    let list = mockProducts.filter((p) => {
      if (catChoisie && normalizeShopCategory(p.category) !== catChoisie) return false;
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

  /* ── Bannières du marketplace (admin + campagnes vendeurs validées) ── */
  const bannerState = useMarketplaceBanners();

  /* ── Produits SPONSORISÉS (marqués par l'administration) ── */
  const sponsored = useMemo(() => {
    const ids = new Set(bannerState.sponsoredProductIds.map(String));
    return mockProducts.filter((product) => ids.has(String(product.id)));
  }, [bannerState.sponsoredProductIds, mockProducts]);

  /* ── Nouveautés : 20 derniers produits publiés ── */
  const newest = useMemo(() => mockProducts.slice(0, 20), [mockProducts]);

  /* ── Top catégories : les catégories les mieux fournies ── */
  const topCategories = useMemo(() => {
    const counts = new Map();
    for (const product of mockProducts) {
      if (!product.category) continue;
      counts.set(product.category, (counts.get(product.category) ?? 0) + 1);
    }
    return CATEGORIES.map((entry) =>
      typeof entry === "string" ? { value: entry, label: entry, slug: entry } : entry,
    )
      .filter((category) => category.value !== "All")
      .map((category) => ({ ...category, count: counts.get(category.value) ?? 0 }))
      .filter((category) => category.count > 0)
      .sort((a, b) => b.count - a.count)
      .slice(0, 8);
  }, [mockProducts]);

  /* ── Rangées de catégories tirées ALÉATOIREMENT (changent à chaque ouverture) ── */
  const randomRows = useMemo(() => {
    const eligible = topCategories.filter((category) => category.count >= 2);
    if (eligible.length === 0) return [];
    const offset = Math.floor(Math.random() * eligible.length);
    return [0, 1]
      .map((step) => eligible[(offset + step) % eligible.length])
      .filter(Boolean)
      .map((category) => ({
        category,
        products: mockProducts.filter((product) => product.category === category.value).slice(0, 10),
      }))
      .filter((row) => row.products.length > 0);
    // Volontairement recalculé quand le catalogue change, pas à chaque rendu.
  }, [mockProducts, topCategories]);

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

      {/* Boutique = TOUS les produits. La barre affiche TOUTES les catégories, et
          chaque appui mène à la page de la catégorie (`/category/<slug>`), où le
          même bandeau s'ouvre avec la catégorie choisie centrée. */}
      <CategoryBar activeCategory="All" useLinks />
      {liveSellers.length > 0 && (
        <section>
          <div className="flex items-center gap-2 mb-3">
            <span className="w-2.5 h-2.5 rounded-full bg-red-500 animate-livePing inline-block" />
            <h2 className="text-base font-bold text-gray-900">En direct</h2>
          </div>
          <div className="flex gap-3 overflow-x-auto pb-1 scrollbar-none">
            {liveSellers.map((seller) => (
              <a
                key={seller.id}
                href={seller.liveUrl || `/dashboard/vendor/${seller.id}`}
                target={seller.liveUrl ? "_blank" : undefined}
                rel={seller.liveUrl ? "noopener noreferrer" : undefined}
                className="flex-shrink-0 flex items-center gap-3 bg-gradient-to-r from-red-600 to-red-500 text-white px-4 py-3 rounded-2xl shadow hover:from-red-700 hover:to-red-600 transition-all"
              >
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={seller.logo}
                  alt={seller.name}
                  className="w-9 h-9 rounded-full border-2 border-white/50 object-cover animate-pulse"
                />
                <div>
                  <p className="text-xs font-bold leading-none">{seller.name}</p>
                  <p className="text-[10px] text-red-100 mt-0.5">
                    {seller.liveUrl ? "Appuyez pour regarder" : "Voir la boutique"}
                  </p>
                </div>
                <span aria-hidden="true" className="material-icons text-lg ml-1">live_tv</span>
              </a>
            ))}
          </div>
        </section>
      )}

      {/* Bannière placée en tête par l'administration / une campagne validée */}
      <MarketplaceBanner banners={bannerState.bannersAt("top")} />

      {/* ── Produits SPONSORISÉS ── */}
      {sponsored.length > 0 && (
        <section>
          <div className="flex items-center gap-2 mb-3">
            <span aria-hidden="true" className="material-icons text-orange-500 text-lg">campaign</span>
            <h2 className="text-base font-bold text-gray-900">Produits sponsorisés</h2>
          </div>
          <div className="flex gap-3 overflow-x-auto pb-2 scrollbar-none -mx-1 px-1">
            {sponsored.map((product) => (
              <div key={product.id} className="flex-shrink-0 w-44">
                <ProductCard product={product} onAddToCart={handleAddToCart} />
              </div>
            ))}
          </div>
        </section>
      )}

      <MarketplaceBanner banners={bannerState.bannersAt("sponsored")} />

      {/* ── Trending products ── */}
      <section>
        <div className="flex items-center justify-between mb-3">
          <h2 className="text-base font-bold text-gray-900 flex items-center gap-2">
            <span aria-hidden="true" className="material-icons text-orange-500 text-lg">local_fire_department</span>
            Tendances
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

      <MarketplaceBanner banners={bannerState.bannersAt("trending")} />

      {/* ── NOUVEAUTÉS : jusqu'à 20 produits récemment publiés ── */}
      {newest.length > 0 && (
        <section>
          <div className="flex items-center justify-between mb-3">
            <h2 className="text-base font-bold text-gray-900 flex items-center gap-2">
              <span aria-hidden="true" className="material-icons text-orange-500 text-lg">new_releases</span>
              Nouveautés ({newest.length})
            </h2>
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-3 xl:grid-cols-5 gap-3 sm:gap-4">
            {newest.map((product) => (
              <ProductCard key={product.id} product={product} onAddToCart={handleAddToCart} />
            ))}
          </div>
        </section>
      )}

      <MarketplaceBanner banners={bannerState.bannersAt("new_products")} />

      {/* ── TOP CATÉGORIES : les catégories les mieux fournies ── */}
      {topCategories.length > 0 && (
        <section>
          <div className="flex items-center justify-between mb-3">
            <h2 className="text-base font-bold text-gray-900 flex items-center gap-2">
              <span aria-hidden="true" className="material-icons text-orange-500 text-lg">category</span>
              Top catégories
            </h2>
          </div>
          <div className="flex gap-3 overflow-x-auto pb-2 scrollbar-none -mx-1 px-1">
            {topCategories.map((category) => (
              <Link
                key={category.value}
                href={`/category/${category.slug}`}
                className="flex-shrink-0 w-36 h-24 bg-white border border-gray-100 rounded-2xl shadow-sm p-3 flex flex-col justify-between hover:border-orange-300 transition-colors"
              >
                <span className="text-sm font-extrabold text-gray-900 line-clamp-2">
                  {category.label}
                </span>
                <span className="text-[11px] font-bold text-orange-600">
                  {category.count} produit(s)
                </span>
              </Link>
            ))}
          </div>
        </section>
      )}

      {/* ── Rangées de catégories tirées ALÉATOIREMENT à chaque ouverture ── */}
      {randomRows.map((row) => (
        <section key={`random-${row.category.value}`}>
          <div className="flex items-center justify-between mb-3">
            <h2 className="text-base font-bold text-gray-900 flex items-center gap-2">
              <span aria-hidden="true" className="material-icons text-orange-500 text-lg">auto_awesome</span>
              {row.category.label}
            </h2>
            <Link
              href={`/category/${row.category.slug}`}
              className="text-sm text-orange-500 font-semibold hover:underline"
            >
              Voir tout
            </Link>
          </div>
          <div className="flex gap-3 overflow-x-auto pb-2 scrollbar-none -mx-1 px-1">
            {row.products.map((product) => (
              <div key={product.id} className="flex-shrink-0 w-44">
                <ProductCard product={product} onAddToCart={handleAddToCart} />
              </div>
            ))}
          </div>
        </section>
      ))}

      <MarketplaceBanner banners={bannerState.bannersAt("random_category")} />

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
              <div className="grid grid-cols-2 sm:grid-cols-3 xl:grid-cols-4 gap-3 sm:gap-4">
                {Array.from({ length: 8 }).map((_, i) => <SkeletonCard key={i} />)}
              </div>
            ) : filtered.length === 0 ? (
              <EmptyState
                icon="search_off"
                title={
                  filters.category === "All"
                    ? "Aucun produit ne correspond"
                    : `Aucun produit dans « ${filters.category} » pour l'instant`
                }
                description={
                  mockProducts.length === 0
                    ? "Aucun article n'est publié pour le moment : le catalogue se remplira dès qu'un vendeur publiera un produit."
                    : "Le catalogue ne contient encore aucun article dans cette catégorie. Vous pouvez afficher tous les produits disponibles."
                }
                actionLabel={
                  filters.category === "All" ? "Réinitialiser les filtres" : "Voir tous les produits"
                }
                onAction={() => setFilters(DEFAULT_FILTERS)}
              />
            ) : (
              <div className="grid grid-cols-2 sm:grid-cols-3 xl:grid-cols-4 gap-3 sm:gap-4">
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
        <div className="grid grid-cols-2 sm:grid-cols-4 xl:grid-cols-6 gap-3">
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
        <div className="grid grid-cols-2 sm:grid-cols-3 xl:grid-cols-4 gap-3 sm:gap-4">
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
