"use client";

import { useState, useMemo, useEffect, Suspense } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { SORT_OPTIONS, CATEGORIES } from "../lib/mockMarketplace";
import { normalizeShopCategory } from "../lib/products/categories";
import {fetchCatalogFromDatabase} from "../lib/products/marketplaceCatalog"
import {useServerSearch,arrange,useSmart,useQueryEvent,useDiscovery} from "../components/benefits/Smart"
import {relevance} from "../lib/smart/engine"
import { useMarketplaceCatalog } from "../lib/products/useMarketplaceCatalog";
import ProductCard from "../components/marketplace/ProductCard";
import SkeletonCard from "../components/marketplace/SkeletonCard";
import FilterPanel from "../components/marketplace/FilterPanel";
import EmptyState from "../components/marketplace/EmptyState";
import CategoryBar from "../components/marketplace/CategoryBar";
import MarketplaceBanner from "../components/marketplace/MarketplaceBanner";
import HomeSections from "../components/marketplace/HomeSections";
import { useMarketplaceBanners } from "../lib/products/useMarketplaceBanners";
import { usePageSections } from "../lib/pages/usePageSections";
import { useLiveEnabled } from "../lib/live/featureFlag";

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
  const order=useSmart(catalog.products,true);
  const discovery=useDiscovery(catalog.products,order,async ids=>(await fetchCatalogFromDatabase(ids)).products);
  const remote=useServerSearch(query,discovery.merged,async ids=>(await fetchCatalogFromDatabase(ids)).products);
  const mockProducts=remote.rows;
  const mockSellers = catalog.sellers;

  const [loading, setLoading] = useState(true);
  const [filters, setFilters] = useState(DEFAULT_FILTERS);
  const [sort, setSort] = useState("smart");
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
    const source = sort === "smart" && !query && !catChoisie && !filters.priceTouched && !filters.minRating ? discovery.visible : mockProducts;
    let list = source.filter((p) => {
      if (catChoisie && normalizeShopCategory(p.category) !== catChoisie) return false;
      if (filters.priceTouched && (p.price < filters.minPrice || p.price > filters.maxPrice)) {
        return false;
      }
      if (filters.minRating > 0 && p.rating < filters.minRating) return false;
      if (query && !remote.matches.has(p.id) && !relevance(p,query)) return false;
      return true;
    });

    switch (sort) {
      case "smart":
        list=order.length?arrange(list,order):[...list].sort((a,b)=>b.sold-a.sold);
        if(query)list.sort((a,b)=>relevance(b,query)-relevance(a,query))
        break;
      case "price-asc":   list = [...list].sort((a, b) => a.price - b.price); break;
      case "price-desc":  list = [...list].sort((a, b) => b.price - a.price); break;
      case "rating":      list = [...list].sort((a, b) => b.rating - a.rating); break;
      case "newest":      list = [...list].reverse(); break;
      default:            list = [...list].sort((a, b) => b.sold - a.sold);
    }
    return list;
  }, [filters, sort, query, mockProducts,order,discovery.visible,remote.matches]);
  useQueryEvent(query,filtered.length,loading||remote.pending);

  // Trending = top 6 par ventes
  const trending = useMemo(
    () => [...mockProducts].sort((a, b) => (b.sold ?? 0) - (a.sold ?? 0)).slice(0, 6),
    [mockProducts]
  );

  const trendingIds = new Set(trending.filter(p => !p.isDemo && p.sold > 0).map(p => p.id));

  // Recommended = les mieux notés
  const recommended = useMemo(
    () => order.length ? arrange(mockProducts.filter(p=>order.includes(p.id)),order).slice(0,6) : [...mockProducts].sort((a, b) => (b.rating ?? 0) - (a.rating ?? 0)).slice(0, 6),
    [mockProducts,order]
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

  // Live sellers banner — masquee entierement quand LIVE_ENABLED est faux :
  // aucun lien ne doit mener vers un ecran de live ferme.
  const liveEnabled = useLiveEnabled();
  const liveSellers = liveEnabled ? mockSellers.filter((s) => s.isLive) : [];

  /* ── Bannières du marketplace (admin + campagnes vendeurs validées) ── */
  const bannerState = useMarketplaceBanners();

  /* ── Composition de la page : ordre, noms et emplacements viennent de la
        base (`page_sections`). L'administration peut donc réorganiser, renommer,
        désactiver ou déplacer les bannières SANS modification du code. ── */
  const pageSections = usePageSections("home");
  const { sections } = pageSections;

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
      {catalog.hasDemo && (
        <div className="flex flex-wrap items-center gap-2 bg-amber-50 border border-amber-200 text-amber-800 text-xs rounded-xl px-3 py-2">
          <span className="material-icons text-base" aria-hidden="true">info</span>
          <span className="font-semibold">Vitrine de démonstration</span>
          <span className="text-amber-700">
            {catalog.isDemo
              ? catalog.error
                ? `Catalogue réel indisponible (${catalog.error}).`
                : "Aucun produit publié pour le moment : les articles affichés ne sont pas commandables."
              : `${catalog.demoCount} article(s) de démonstration complètent votre catalogue : ils portent le badge « Démo » et ne sont pas commandables.`}
          </span>
          <span className="text-amber-600">
            Photos et notes réelles (fakeStoreApi) · prix convertis et remises indicatives ·
            ils disparaissent dès que la base contient assez de produits réels.
          </span>
        </div>
      )}

      {/* ACCÈS RAPIDE (entre la recherche et les rayons) : Catégories · International */}
      <div className="mx-auto flex max-w-7xl items-center gap-2 px-2 pb-1 sm:px-4">
        <Link
          href="/categories"
          className="inline-flex items-center gap-1.5 rounded-full border border-gray-200 bg-white px-3 py-1.5 text-[11.5px] font-extrabold text-gray-800 shadow-sm transition hover:border-orange-300 hover:bg-orange-50"
        >
          <span className="material-icons text-[14px] text-orange-600" aria-hidden="true">
            apps
          </span>
          Catégories
        </Link>
        <Link
          href="/international"
          className="inline-flex items-center gap-1.5 rounded-full border border-gray-200 bg-white px-3 py-1.5 text-[11.5px] font-extrabold text-gray-800 shadow-sm transition hover:border-blue-300 hover:bg-blue-50"
        >
          <span className="material-icons text-[14px] text-blue-600" aria-hidden="true">
            public
          </span>
          International
        </Link>
      </div>

      {/* Boutique = TOUS les produits. La barre affiche TOUTES les catégories, et
          chaque appui mène à la page de la catégorie (`/category/<slug>`), où le
          même bandeau s'ouvre avec la catégorie choisie centrée. */}
      <CategoryBar
        activeCategory="All"
        useLinks
        images={pageSections.categoryImages}
      />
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

      {/* Sections de la page d'accueil : ORDRE, NOMS et EMPLACEMENTS définis par
          l'administration (table `page_sections`). La page n'impose plus AUCUN
          ordre : elle rend ce qui est configuré, et rien d'autre. */}
      <HomeSections
        sections={sections}
        bannersAt={bannerState.bannersAt}
        products={mockProducts}
        sellers={mockSellers}
        categories={topCategories}
        sponsoredIds={bannerState.sponsoredProductIds}
        onAddToCart={handleAddToCart}
        isDemo={catalog.isDemo}
        categoryImages={pageSections.categoryImages}
      />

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
                <option value="smart">Pour vous</option>{SORT_OPTIONS.map((o) => (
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
                  <ProductCard key={p.id} placement={query?"search":sort==="smart"&&order.includes(p.id)?"recommend":"home"} product={trendingIds.has(p.id) ? { ...p, trending: true } : p} onAddToCart={handleAddToCart} />
                ))}
                {remote.more&&<button className="col-span-full py-3 rounded-xl text-orange-800 bg-orange-50" disabled={remote.pending} onClick={remote.next}>Plus de résultats</button>}{sort==="smart"&&discovery.hasMore&&!query&&<button disabled={discovery.pending} className="col-span-full py-3 rounded-xl text-orange-800 bg-orange-50" onClick={discovery.next}>Découvrir plus de produits</button>}
              </div>
            )}
          </div>
        </div>
      </section>

      {/* ── Recommended for you ── */}
      <section>
        <div className="flex items-center gap-2 mb-3">
          <span aria-hidden="true" className="material-icons text-purple-500 text-lg">shopping_bag</span>
          <h2 className="text-base font-bold text-gray-900">Recommandés pour vous</h2>
        </div>
        <div className="grid grid-cols-2 sm:grid-cols-4 xl:grid-cols-6 gap-3">
          {loading
            ? Array.from({ length: 6 }).map((_, i) => <SkeletonCard key={i} />)
            : recommended.map((p) => <ProductCard placement="recommend" key={p.id} product={p} onAddToCart={handleAddToCart} />)}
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
                <ProductCard compact product={p} onAddToCart={handleAddToCart} />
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
