"use client";
import { useState, useEffect, useMemo, Suspense } from "react";
import Link from "next/link";
import { useParams, useSearchParams } from "next/navigation";
import MainLayout from "../../components/layout/MainLayout";
import CategoryBar from "../../components/marketplace/CategoryBar";
import {relevance} from "../../lib/smart/engine";
import {useQueryEvent} from "../../components/benefits/Smart";
import ProductCard from "../../components/marketplace/ProductCard";
import SkeletonCard from "../../components/marketplace/SkeletonCard";
import HomeSections from "../../components/marketplace/HomeSections";
import { useCategoryTree } from "../../lib/marketplace/categoryImages";
import { CATEGORIES } from "../../lib/mockMarketplace";
import { useMarketplaceCatalog } from "../../lib/products/useMarketplaceCatalog";
import { useMarketplaceBanners } from "../../lib/products/useMarketplaceBanners";
import { usePageSections } from "../../lib/pages/usePageSections";
import { normalizeShopCategory } from "../../lib/products/categories";
import { useDisplayCurrency } from "../../lib/useDisplayCurrency";

/**
 * Plafond du curseur de prix.
 *
 * Les montants sont enregistrés en FCFA (devise de référence de la plateforme).
 * Un plafond de 1 000 masquait donc TOUS les produits réels (15 000, 150 000…)
 * et la page annonçait « Aucun produit trouvé » : c'est ce qui donnait
 * l'impression que la page catégorie ne fonctionnait pas.
 */
const MAX_PRICE = 1000000;

/**
 * Nombre de produits de la PREMIÈRE grille. Au-delà, les produits basculent
 * dans une seconde grille — c'est l'espace qui permet d'insérer une bannière
 * « entre deux grilles » (emplacement `slot: "between"`).
 */
const GRID_SPLIT = 8;

/** Bornes de l'espacement : nombre de produits avant une bannière insérée. */
const GRID_SPLIT_MIN = 2;
const GRID_SPLIT_MAX = 24;

const DELIVERY_OPTIONS = [
  { label: "Tous", value: 99 },
  { label: "≤ 2 jours", value: 2 },
  { label: "≤ 5 jours", value: 5 },
  { label: "≤ 10 jours", value: 10 },
];

function CategoryContent() {
  const { name } = useParams();
  const searchParams = useSearchParams();
  const q = searchParams.get("q") || "";
  const [sort, setSort] = useState("popular");
  const [minRating, setMinRating] = useState(0);
  const [priceMax, setPriceMax] = useState(MAX_PRICE);
  /** Le prix ne restreint RIEN tant que le curseur n'a pas été bougé. */
  const [priceTouched, setPriceTouched] = useState(false);
  const [maxDelivery, setMaxDelivery] = useState(99);
  const [addedId, setAddedId] = useState(null);
  /** Devise d'affichage : le montant du filtre suit le choix de l'acheteur. */
  const { money } = useDisplayCurrency();

  const department=useCategoryTree().find(c=>c.id===name);
  const cat = CATEGORIES.find((c) => c.slug === name);
  const catValue = cat?.value || department?.name || decodeURIComponent(name || "");
  // « /category/all » (l'entrée « Catégories » de la navigation) montre TOUT le
  // catalogue — et non une catégorie qui s'appellerait « Tous ».
  const catLabel = name === "all" ? "Tous les produits" : department?.name || cat?.label || catValue;
  /**
   * Valeur canonique visée. Une ancienne adresse (`/category/Électronique`,
   * `/category/electronics`) reste donc valide, et la comparaison ci-dessous est
   * une ÉGALITÉ sur la forme normalisée — et non un `includes` approximatif qui
   * faisait correspondre « Maison & Jardin » avec « Maison & Meubles ».
   */
  const catCible = name === "all" ? null : cat?.value ?? normalizeShopCategory(name);

  // La barre affiche TOUTES les catégories (mêmes liens que la boutique) : la
  // catégorie ouverte y apparaît centrée, et un appui change de catégorie.

  // Catalogue RÉEL (base de données) : mêmes données que le marché et le mobile.
  const catalog = useMarketplaceCatalog();
  const mockProducts = catalog.products;

  /* ── Emplacements publicitaires de la catégorie ──────────────────────────────
     La régie place ses bannières ici : « avant la grille », « ENTRE deux
     grilles » ou « après la grille ». Cette page n'impose rien : elle lit la
     composition enregistrée par l'administration (table `page_sections`).
     `name` cible une catégorie précise ; s'il n'y en a pas, la composition
     commune à toutes les catégories s'applique (voir `/api/pages/[page]`). ── */
  const bannerState = useMarketplaceBanners();
  const pageSections = usePageSections("category", name ?? "");
  const sectionsBefore = pageSections.sections.filter((s) => s.settings?.slot === "before");
  const sectionsBetween = pageSections.sections.filter((s) => s.settings?.slot === "between");
  const sectionsAfter = pageSections.sections.filter((s) => s.settings?.slot === "after");

  /**
   * ESPACEMENT : combien de produits avant la première bannière insérée ENTRE
   * deux grilles. C'est l'administration qui le choisit (`productsBefore`), avec
   * 8 produits par défaut.
   */
  const firstBetween = sectionsBetween[0]?.settings?.productsBefore;
  const gridSplit = Math.min(
    GRID_SPLIT_MAX,
    Math.max(GRID_SPLIT_MIN, Number(firstBetween) || GRID_SPLIT),
  );

  /** Éléments communs à tous les rendus de sections de cette page. */
  const sectionProps = {
    bannersAt: bannerState.bannersAt,
    products: mockProducts,
    sellers: catalog.sellers,
    categories: [],
    sponsoredIds: bannerState.sponsoredProductIds,
    onAddToCart: (product) => handleAddToCart(product),
    isDemo: catalog.isDemo,
    categoryImages: pageSections.categoryImages,
  };

  const filtered = useMemo(
    () =>
      mockProducts
        .filter((p) => {
          const matchCat = catCible ? normalizeShopCategory(p.category) === catCible : !department || p.category === department.id || p.category === department.name;
          const matchQ = !q || relevance(p,q)>0;
          const matchRating = !minRating || (p.rating || 0) >= minRating;
          // Le prix ne filtre QUE si l'acheteur a bougé le curseur.
          const matchPrice = !priceTouched || p.price <= priceMax;
          const deliveryDays = p.deliveryDays ?? 99;
          const matchDelivery = maxDelivery === 99 || deliveryDays <= maxDelivery;
          return matchCat && matchQ && matchRating && matchPrice && matchDelivery;
        })
        .sort((a, b) => {
          if (sort === "price_asc") return a.price - b.price;
          if (sort === "price_desc") return b.price - a.price;
          if (sort === "rating") return (b.rating || 0) - (a.rating || 0);
          return (b.sold || b.reviewCount || 0) - (a.sold || a.reviewCount || 0);
        }),
    [mockProducts, department, catCible, q, minRating, priceTouched, priceMax, maxDelivery, sort],
  );

  useQueryEvent(q,filtered.length,catalog.loading);
  const handleAddToCart = (product) => {
    try {
      const cart = JSON.parse(localStorage.getItem("ibx_cart") || "[]");
      const idx = cart.findIndex((i) => i.id === product.id);
      if (idx >= 0) cart[idx].qty = (cart[idx].qty || 1) + 1;
      else cart.push({ ...product, qty: 1 });
      localStorage.setItem("ibx_cart", JSON.stringify(cart));
      window.dispatchEvent(new Event("cart-updated"));
      setAddedId(product.id);
      setTimeout(() => setAddedId(null), 1800);
    } catch {}
  };

  return (
    <MainLayout>
      {/* Sticky category bar */}
      <CategoryBar
        activeCategory={catValue}
        useLinks
        images={pageSections.categoryImages}
      />

      <div className="max-w-7xl mx-auto px-4 py-8">
        {/* Breadcrumb + header */}
        <nav className="text-sm text-gray-500 flex items-center gap-2 mb-3 flex-wrap">
          <Link href="/" className="hover:text-orange-500">Accueil</Link>
          <span className="material-icons text-base" aria-hidden="true">chevron_right</span>
          <Link href="/dashboard" className="hover:text-orange-500">Marketplace</Link>
          <span className="material-icons text-base" aria-hidden="true">chevron_right</span>
          <span className="text-gray-800 font-medium">{catLabel}</span>
        </nav>
        <div className="flex items-center gap-3 mb-6">
          {cat?.icon && (
            <span className="material-icons text-3xl text-orange-500" aria-hidden="true">
              {cat.icon}
            </span>
          )}
          <div>
            <h1 className="text-2xl font-extrabold text-gray-900">{catLabel}</h1>
            <p className="text-gray-500 text-sm">
              {filtered.length} produit{filtered.length !== 1 ? "s" : ""} trouvé{filtered.length !== 1 ? "s" : ""}
            </p>
          </div>
        </div>

        {/* ── Emplacements AVANT la grille (bannière de la catégorie) ── */}
        {sectionsBefore.length > 0 && (
          <div className="space-y-6 mb-6">
            <HomeSections sections={sectionsBefore} {...sectionProps} />
          </div>
        )}

        <div className="flex flex-col lg:flex-row gap-6">
          {/* ── Filters sidebar ── */}
          <aside className="lg:w-60 shrink-0">
            <div className="bg-white rounded-2xl border border-gray-100 p-5 sticky top-36">
              <h2 className="font-bold text-gray-900 mb-4 flex items-center gap-2">
                <span className="material-icons text-base text-orange-500" aria-hidden="true">tune</span>
                Filtres
              </h2>

              {/* Sort */}
              <div className="mb-5">
                <label className="block text-sm font-semibold text-gray-700 mb-2">Trier par</label>
                <select
                  value={sort}
                  onChange={(e) => setSort(e.target.value)}
                  className="w-full border border-gray-200 rounded-xl px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-orange-400"
                >
                  <option value="popular">Populaires</option>
                  <option value="rating">Mieux notés</option>
                  <option value="price_asc">Prix croissant</option>
                  <option value="price_desc">Prix décroissant</option>
                </select>
              </div>

              {/* Prix : le curseur n'agit qu'à partir du moment où on le bouge.
                  Les montants sont en FCFA, l'échelle va donc jusqu'à 1 000 000. */}
              <div className="mb-5">
                <label className="block text-sm font-semibold text-gray-700 mb-2">
                  Prix max :{" "}
                  <span className="text-orange-500">
                    {priceTouched ? money(priceMax) : "tous les prix"}
                  </span>
                </label>
                <input
                  type="range"
                  min={0}
                  max={MAX_PRICE}
                  step={5000}
                  value={priceMax}
                  onChange={(e) => {
                    setPriceMax(Number(e.target.value));
                    setPriceTouched(true);
                  }}
                  aria-label="Prix maximum"
                  className="w-full accent-orange-500"
                />
                <div className="flex justify-between text-xs text-gray-400 mt-1">
                  <span>{money(0)}</span>
                  <span>{money(MAX_PRICE)}</span>
                </div>
              </div>

              {/* Rating */}
              <div className="mb-5">
                <label className="block text-sm font-semibold text-gray-700 mb-2">Note minimale</label>
                <div className="flex gap-1 flex-wrap">
                  {[0, 3, 4, 4.5].map((r) => (
                    <button
                      key={r}
                      onClick={() => setMinRating(r)}
                      className={`flex-1 py-1.5 rounded-lg text-xs font-bold border transition-colors ${
                        minRating === r
                          ? "bg-orange-500 text-white border-orange-500"
                          : "border-gray-200 text-gray-600 hover:border-orange-300"
                      }`}
                    >
                      {r === 0 ? "Tous" : `${r}+`}
                    </button>
                  ))}
                </div>
              </div>

              {/* Delivery time */}
              <div className="mb-5">
                <label className="block text-sm font-semibold text-gray-700 mb-2">
                  <span className="material-icons text-sm align-middle text-orange-500 mr-1" aria-hidden="true">
                    local_shipping
                  </span>
                  Délai de livraison
                </label>
                <div className="flex flex-col gap-1.5">
                  {DELIVERY_OPTIONS.map((opt) => (
                    <button
                      key={opt.value}
                      onClick={() => setMaxDelivery(opt.value)}
                      className={`w-full text-left px-3 py-2 rounded-xl text-sm font-medium border transition-colors ${
                        maxDelivery === opt.value
                          ? "bg-orange-50 border-orange-400 text-orange-700"
                          : "border-gray-200 text-gray-600 hover:bg-gray-50"
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>

              {/* La liste « Catégories » a été RETIRÉE de ce panneau : la même
                  liste apparaissait déjà dans la barre du haut ET dans la
                  navigation de gauche. Une seule suffit — celle du haut, qui
                  indique en plus où l'on se trouve. */}
            </div>
          </aside>

          {/* ── Products grid ── */}
          <div className="flex-1">
            {catalog.loading && filtered.length === 0 ? (
              /* Catalogue en cours de lecture : cartes fantômes uniquement,
                 jamais les produits de demonstration. */
              <div className="grid grid-cols-2 sm:grid-cols-3 xl:grid-cols-4 gap-3">
                {Array.from({ length: 8 }).map((_unused, index) => (
                  <SkeletonCard key={`skeleton-${index}`} />
                ))}
              </div>
            ) : filtered.length === 0 ? (
              <div className="flex flex-col items-center justify-center py-20 gap-4">
                <span className="material-icons text-5xl text-gray-300" aria-hidden="true">search_off</span>
                <h3 className="text-xl font-bold text-gray-700">
                  Aucun produit dans « {catLabel} » pour l&apos;instant
                </h3>
                <p className="text-gray-400 text-sm text-center">
                  Le catalogue ne contient encore aucun article dans cette catégorie.
                  <br />
                  Vous pouvez parcourir les autres catégories ou voir tous les produits.
                </p>
                <div className="flex flex-wrap items-center justify-center gap-3">
                  <Link
                    href="/category/all"
                    className="px-5 py-2 bg-orange-500 text-white rounded-xl text-sm font-bold hover:bg-orange-600 transition-colors"
                  >
                    Voir tous les produits
                  </Link>
                  <button
                    onClick={() => {
                      setMinRating(0);
                      setPriceMax(MAX_PRICE);
                      setPriceTouched(false);
                      setMaxDelivery(99);
                    }}
                    className="px-5 py-2 border border-gray-200 text-gray-700 rounded-xl text-sm font-bold hover:border-orange-300 transition-colors"
                  >
                    Réinitialiser les filtres
                  </button>
                </div>
              </div>
            ) : (
              <div className="space-y-6">
                {/* Première grille : la moitié haute des produits. */}
                <div className="grid grid-cols-2 sm:grid-cols-3 xl:grid-cols-4 gap-3">
                  {filtered.slice(0, gridSplit).map((p) => (
                    <ProductCard
                      key={p.id}
                      product={p}
                      onAddToCart={handleAddToCart}
                      addedId={addedId}
                    />
                  ))}
                </div>

                {/* ── Emplacements ENTRE deux grilles : c'est ici que la régie
                    place une bannière, sans jamais gêner la navigation. ── */}
                {sectionsBetween.length > 0 && (
                  <HomeSections sections={sectionsBetween} {...sectionProps} />
                )}

                {/* Seconde grille : le reste des produits. */}
                {filtered.length > gridSplit && (
                  <div className="grid grid-cols-2 sm:grid-cols-3 xl:grid-cols-4 gap-3">
                    {filtered.slice(gridSplit).map((p) => (
                      <ProductCard
                        key={p.id}
                        product={p}
                        onAddToCart={handleAddToCart}
                        addedId={addedId}
                      />
                    ))}
                  </div>
                )}

                {/* ── Emplacements APRÈS la grille ── */}
                {sectionsAfter.length > 0 && (
                  <HomeSections sections={sectionsAfter} {...sectionProps} />
                )}
              </div>
            )}
          </div>
        </div>
      </div>
    </MainLayout>
  );
}

export default function CategoryPage() {
  return (
    <Suspense>
      <CategoryContent />
    </Suspense>
  );
}

