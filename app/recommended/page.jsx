"use client";
import { useEffect, useState } from "react";
import ProductCard from "../components/marketplace/ProductCard";
import MainLayout from "../components/layout/MainLayout";
import { useMarketplaceCatalog } from "../lib/products/useMarketplaceCatalog";
import {arrange,useSmart} from "../components/benefits/Smart";
import { buildRecommendations } from "../lib/products/recommendations";
import { useAllFavoriteProducts } from "../lib/products/favorites";

export default function RecommendedPage() {
  const catalog = useMarketplaceCatalog();
  const favorites = useAllFavoriteProducts();
  const [recentIds, setRecentIds] = useState([]);
  useEffect(() => {
    try {
      const ids = JSON.parse(localStorage.getItem("ibx_recent") || "[]");
      if (Array.isArray(ids)) setRecentIds(ids.slice(0, 8));
    } catch {
      setRecentIds([]);
    }
  }, []);
  const smartOrder=useSmart(catalog.products);
  const products = smartOrder.length ? arrange(catalog.products.filter(p=>smartOrder.includes(p.id)),smartOrder).slice(0,20) : buildRecommendations({
    products: catalog.products.filter(product => !product.isDemo),
    favoriteIds: favorites.ids,
    recentIds,
    limit: 20,
  });

  return (
    <MainLayout>
      <div className="max-w-7xl mx-auto px-4 py-10">
        <div className="flex items-center gap-3 mb-8">
          <span className="material-icons text-3xl text-orange-500" aria-hidden="true">recommend</span>
          <div>
            <h1 className="text-2xl font-extrabold text-gray-900">Recommandés pour vous</h1>
            <p className="text-gray-500 text-sm">Sélectionnés selon vos préférences et votre historique</p>
          </div>
        </div>

        {!catalog.loading && !products.length && <p>Aucune recommandation pour le moment.</p>}
        <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-4">
          {products.map((p) => (
            <ProductCard key={p.id} product={p} />
          ))}
        </div>
      </div>
    </MainLayout>
  );
}
