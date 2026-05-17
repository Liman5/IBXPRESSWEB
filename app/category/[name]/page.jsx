"use client";
import { useState, useEffect, Suspense } from "react";
import Link from "next/link";
import { useParams, useSearchParams } from "next/navigation";
import MainLayout from "../../components/layout/MainLayout";
import CategoryBar from "../../components/marketplace/CategoryBar";
import ProductCard from "../../components/marketplace/ProductCard";
import { mockProducts, CATEGORIES } from "../../lib/mockMarketplace";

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
  const [priceMax, setPriceMax] = useState(1000);
  const [maxDelivery, setMaxDelivery] = useState(99);
  const [addedId, setAddedId] = useState(null);

  const cat = CATEGORIES.find((c) => c.slug === name);
  const catValue = cat?.value || decodeURIComponent(name || "");
  const catLabel = cat?.label || catValue;

  const filtered = mockProducts
    .filter((p) => {
      const matchCat =
        !name ||
        name === "all" ||
        p.category?.toLowerCase() === catValue.toLowerCase() ||
        p.category?.toLowerCase().includes(catLabel.toLowerCase());
      const matchQ = !q || p.name?.toLowerCase().includes(q.toLowerCase());
      const matchRating = !minRating || (p.rating || 0) >= minRating;
      const matchPrice = p.price <= priceMax;
      const deliveryDays = p.deliveryDays ?? 99;
      const matchDelivery = maxDelivery === 99 || deliveryDays <= maxDelivery;
      return matchCat && matchQ && matchRating && matchPrice && matchDelivery;
    })
    .sort((a, b) => {
      if (sort === "price_asc") return a.price - b.price;
      if (sort === "price_desc") return b.price - a.price;
      if (sort === "rating") return (b.rating || 0) - (a.rating || 0);
      return (b.sold || b.reviewCount || 0) - (a.sold || a.reviewCount || 0);
    });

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
      <CategoryBar activeCategory={catValue} useLinks />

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

              {/* Price range */}
              <div className="mb-5">
                <label className="block text-sm font-semibold text-gray-700 mb-2">
                  Prix max : <span className="text-orange-500">{priceMax} $</span>
                </label>
                <input
                  type="range"
                  min={10}
                  max={1000}
                  value={priceMax}
                  onChange={(e) => setPriceMax(Number(e.target.value))}
                  className="w-full accent-orange-500"
                />
                <div className="flex justify-between text-xs text-gray-400 mt-1">
                  <span>10 $</span>
                  <span>1 000 $</span>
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

              {/* Other categories */}
              <div>
                <label className="block text-sm font-semibold text-gray-700 mb-2">Catégories</label>
                <div className="flex flex-col gap-1">
                  {CATEGORIES.filter((c) => c.slug !== "all").map((c) => (
                    <Link
                      key={c.slug}
                      href={`/category/${c.slug}`}
                      className={`flex items-center gap-2 px-3 py-2 rounded-xl text-sm transition-colors ${
                        c.slug === name
                          ? "bg-orange-50 text-orange-600 font-semibold"
                          : "text-gray-600 hover:bg-gray-50"
                      }`}
                    >
                      <span className="material-icons text-sm" aria-hidden="true">{c.icon}</span>
                      {c.label}
                    </Link>
                  ))}
                </div>
              </div>
            </div>
          </aside>

          {/* ── Products grid ── */}
          <div className="flex-1">
            {filtered.length === 0 ? (
              <div className="flex flex-col items-center justify-center py-20 gap-4">
                <span className="material-icons text-5xl text-gray-300" aria-hidden="true">search_off</span>
                <h3 className="text-xl font-bold text-gray-700">Aucun produit trouvé</h3>
                <p className="text-gray-400 text-sm">Essayez de modifier vos filtres.</p>
                <button
                  onClick={() => {
                    setMinRating(0);
                    setPriceMax(1000);
                    setMaxDelivery(99);
                  }}
                  className="px-5 py-2 bg-orange-500 text-white rounded-xl text-sm font-bold hover:bg-orange-600 transition-colors"
                >
                  Réinitialiser les filtres
                </button>
              </div>
            ) : (
              <div className="grid grid-cols-2 sm:grid-cols-3 xl:grid-cols-4 gap-3">
                {filtered.map((p) => (
                  <ProductCard
                    key={p.id}
                    product={p}
                    onAddToCart={handleAddToCart}
                    addedId={addedId}
                  />
                ))}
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


function CategoryContent() {
  const { name } = useParams();
  const searchParams = useSearchParams();
  const q = searchParams.get("q") || "";
  const [sort, setSort] = useState("popular");
  const [minRating, setMinRating] = useState(0);
  const [priceMax, setPriceMax] = useState(1000);

  const cat = CATEGORIES.find((c) => c.slug === name);
  const catLabel = cat?.label || decodeURIComponent(name || "");

  const filtered = mockProducts
    .filter((p) => {
      const matchCat = !name || p.category?.toLowerCase() === name?.toLowerCase() ||
        p.category?.toLowerCase().includes(catLabel.toLowerCase());
      const matchQ = !q || p.title.toLowerCase().includes(q.toLowerCase());
      const matchRating = !minRating || (p.rating || 0) >= minRating;
      const matchPrice = p.price <= priceMax;
      return matchCat && matchQ && matchRating && matchPrice;
    })
    .sort((a, b) => {
      if (sort === "price_asc") return a.price - b.price;
      if (sort === "price_desc") return b.price - a.price;
      if (sort === "rating") return (b.rating || 0) - (a.rating || 0);
      return (b.reviewCount || 0) - (a.reviewCount || 0);
    });

  return (
    <MainLayout>
      <div className="max-w-7xl mx-auto px-4 py-8">
        {/* Header */}
        <div className="flex items-center gap-3 mb-2">
          <nav className="text-sm text-gray-500 flex items-center gap-2">
            <Link href="/" className="hover:text-orange-500">Accueil</Link>
            <span className="material-icons text-base" aria-hidden="true">chevron_right</span>
            <Link href="/dashboard" className="hover:text-orange-500">Marketplace</Link>
            <span className="material-icons text-base" aria-hidden="true">chevron_right</span>
            <span className="text-gray-800 font-medium">{catLabel}</span>
          </nav>
        </div>
        <div className="flex items-center gap-3 mb-6">
          {cat?.icon && <span className="material-icons text-3xl text-orange-500" aria-hidden="true">{cat.icon}</span>}
          <div>
            <h1 className="text-2xl font-extrabold text-gray-900">{catLabel}</h1>
            <p className="text-gray-500 text-sm">{filtered.length} produit{filtered.length > 1 ? "s" : ""} trouvé{filtered.length > 1 ? "s" : ""}</p>
          </div>
        </div>

        <div className="flex flex-col lg:flex-row gap-6">
          {/* Filters sidebar */}
          <aside className="lg:w-60 shrink-0">
            <div className="bg-white rounded-2xl border border-gray-100 p-5 sticky top-20">
              <h2 className="font-bold text-gray-900 mb-4 flex items-center gap-2">
                <span className="material-icons text-base text-orange-500" aria-hidden="true">tune</span>
                Filtres
              </h2>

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

              <div className="mb-5">
                <label className="block text-sm font-semibold text-gray-700 mb-2">
                  Prix max : <span className="text-orange-500">{priceMax}$</span>
                </label>
                <input
                  type="range"
                  min={10}
                  max={1000}
                  value={priceMax}
                  onChange={(e) => setPriceMax(Number(e.target.value))}
                  className="w-full accent-orange-500"
                />
                <div className="flex justify-between text-xs text-gray-400 mt-1">
                  <span>10$</span><span>1000$</span>
                </div>
              </div>

              <div className="mb-5">
                <label className="block text-sm font-semibold text-gray-700 mb-2">Note minimale</label>
                <div className="flex gap-1">
                  {[0, 3, 4, 4.5].map((r) => (
                    <button
                      key={r}
                      onClick={() => setMinRating(r)}
                      className={`flex-1 py-1.5 rounded-lg text-xs font-bold border transition-colors ${
                        minRating === r ? "bg-orange-500 text-white border-orange-500" : "border-gray-200 text-gray-600 hover:border-orange-300"
                      }`}
                    >
                      {r === 0 ? "Tous" : `${r}+`}
                    </button>
                  ))}
                </div>
              </div>

              {/* Other categories */}
              <div>
                <label className="block text-sm font-semibold text-gray-700 mb-2">Catégories</label>
                <div className="flex flex-col gap-1">
                  {CATEGORIES.slice(0, 6).map((c) => (
                    <Link
                      key={c.slug}
                      href={`/category/${c.slug}`}
                      className={`flex items-center gap-2 px-3 py-2 rounded-xl text-sm transition-colors ${
                        c.slug === name ? "bg-orange-50 text-orange-600 font-semibold" : "text-gray-600 hover:bg-gray-50"
                      }`}
                    >
                      <span className="material-icons text-sm" aria-hidden="true">{c.icon}</span>
                      {c.label}
                    </Link>
                  ))}
                </div>
              </div>
            </div>
          </aside>

          {/* Products grid */}
          <div className="flex-1">
            {filtered.length === 0 ? (
              <div className="flex flex-col items-center justify-center py-20 gap-4">
                <span className="material-icons text-5xl text-gray-300" aria-hidden="true">search_off</span>
                <h3 className="text-xl font-bold text-gray-700">Aucun produit trouvé</h3>
                <p className="text-gray-400">Essayez de modifier vos filtres.</p>
              </div>
            ) : (
              <div className="grid grid-cols-2 sm:grid-cols-3 xl:grid-cols-4 gap-4">
                {filtered.map((p) => (
                  <Link
                    key={p.id}
                    href={`/marketplace/product/${p.id}`}
                    className="bg-white rounded-2xl border border-gray-100 hover:border-orange-200 hover:shadow-lg transition-all group overflow-hidden"
                  >
                    <div className="aspect-square overflow-hidden bg-gray-50">
                      <img
                        src={p.images?.[0] || p.image}
                        alt={p.title}
                        className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                      />
                    </div>
                    <div className="p-3">
                      <div className="text-sm font-medium text-gray-800 line-clamp-2 mb-2">{p.title}</div>
                      <div className="flex items-center justify-between">
                        <span className="text-orange-500 font-extrabold">${p.price}</span>
                        <div className="flex items-center gap-0.5">
                          <span className="material-icons text-yellow-400 text-sm" aria-hidden="true">star</span>
                          <span className="text-xs text-gray-500">{typeof p.rating === "number" ? p.rating.toFixed(1) : ""}</span>
                        </div>
                      </div>
                    </div>
                  </Link>
                ))}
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
