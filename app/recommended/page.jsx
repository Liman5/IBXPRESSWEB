"use client";
import Link from "next/link";
import MainLayout from "../components/layout/MainLayout";
import { useDisplayCurrency } from "../lib/useDisplayCurrency";
import { getRecommendedProducts } from "../lib/mockMarketplace";

export default function RecommendedPage() {
  /** Produits enregistrés en FCFA : affichés dans la devise choisie. */
  const { money } = useDisplayCurrency();
  const products = getRecommendedProducts();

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

        <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-4">
          {products.map((p) => (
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
                <div className="text-xs font-medium text-gray-700 line-clamp-2 mb-2">{p.title}</div>
                <div className="flex items-center justify-between">
                  <span className="text-orange-500 font-extrabold text-sm">{money(p.price, p.currency)}</span>
                  <div className="flex items-center gap-0.5">
                    <span className="material-icons text-yellow-400 text-xs" aria-hidden="true">star</span>
                    <span className="text-xs text-gray-500">{typeof p.rating === "number" ? p.rating.toFixed(1) : ""}</span>
                  </div>
                </div>
              </div>
            </Link>
          ))}
        </div>
      </div>
    </MainLayout>
  );
}
