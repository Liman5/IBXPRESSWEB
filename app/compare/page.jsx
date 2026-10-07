"use client";
import { useState, useEffect } from "react";
import Link from "next/link";
import MainLayout from "../components/layout/MainLayout";
import { useMarketplaceCatalog } from "../lib/products/useMarketplaceCatalog";
import { useDisplayCurrency } from "../lib/useDisplayCurrency";

export default function ComparePage() {
  // Catalogue RÉEL (base de données) : le comparateur utilise les mêmes produits.
  const catalog = useMarketplaceCatalog();
  const mockProducts = catalog.products;
  /** Produits enregistrés en FCFA : comparés et affichés dans la devise choisie. */
  const { money } = useDisplayCurrency();

  const [compareList, setCompareList] = useState([]);
  const [search, setSearch] = useState("");
  const [results, setResults] = useState([]);

  useEffect(() => {
    if (mockProducts.length === 0) return;
    try {
      const saved = JSON.parse(localStorage.getItem("ibx_compare") || "[]");
      setCompareList(
        saved.map((id) => mockProducts.find((p) => String(p.id) === String(id))).filter(Boolean),
      );
    } catch {}
  }, [mockProducts]);

  useEffect(() => {
    if (!search.trim()) { setResults([]); return; }
    setResults(
      mockProducts
        .filter((p) => (p.title || p.name || "").toLowerCase().includes(search.toLowerCase()))
        .slice(0, 6)
    );
  }, [search, mockProducts]);

  function addProduct(p) {
    if (compareList.length >= 4) return;
    if (compareList.find((c) => c.id === p.id)) return;
    const next = [...compareList, p];
    setCompareList(next);
    localStorage.setItem("ibx_compare", JSON.stringify(next.map((c) => c.id)));
    setSearch("");
    setResults([]);
  }

  function removeProduct(id) {
    const next = compareList.filter((p) => p.id !== id);
    setCompareList(next);
    localStorage.setItem("ibx_compare", JSON.stringify(next.map((c) => c.id)));
  }

  const specs = [
    { label: "Prix", getValue: (p) => money(p.price, p.currency), highlight: (vals) => Math.min(...vals.map((v) => Number(String(v).replace(/[^\d.,-]/g, "").replace(/\s/g, "").replace(",", "."))).filter(Number.isFinite)) },
    { label: "Note", getValue: (p) => `${typeof p.rating === "number" ? p.rating.toFixed(1) : "—"} / 5` },
    { label: "Avis", getValue: (p) => `${p.rating?.count || 0} avis` },
    { label: "Catégorie", getValue: (p) => p.category || "—" },
  ];

  return (
    <MainLayout>
      <div className="max-w-7xl mx-auto px-4 py-8">
        <div className="flex items-center gap-3 mb-8">
          <span className="material-icons text-3xl text-orange-500" aria-hidden="true">compare</span>
          <div>
            <h1 className="text-2xl font-extrabold text-gray-900">Comparer les produits</h1>
            <p className="text-gray-500 text-sm">Ajoutez jusqu&apos;à 4 produits pour les comparer côte à côte</p>
          </div>
        </div>

        {/* Search to add */}
        {compareList.length < 4 && (
          <div className="relative max-w-md mb-8">
            <span className="material-icons absolute left-3 top-2.5 text-gray-400" aria-hidden="true">search</span>
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Ajouter un produit à comparer..."
              className="w-full pl-10 pr-4 py-2.5 rounded-xl border border-gray-200 focus:outline-none focus:ring-2 focus:ring-orange-400 text-sm"
            />
            {results.length > 0 && (
              <div className="absolute top-full left-0 right-0 mt-1 bg-white rounded-2xl border border-gray-200 shadow-xl z-20 overflow-hidden">
                {results.map((p) => (
                  <button
                    key={p.id}
                    onClick={() => addProduct(p)}
                    className="w-full flex items-center gap-3 px-4 py-3 hover:bg-orange-50 transition-colors text-left"
                  >
                    <img src={p.images?.[0] || p.image} alt={p.title} className="w-10 h-10 rounded-lg object-cover bg-gray-50" />
                    <div>
                      <div className="text-sm font-semibold text-gray-800 line-clamp-1">{p.title}</div>
                      <div className="text-orange-500 font-bold text-sm">{money(p.price, p.currency)}</div>
                    </div>
                    <span className="material-icons text-gray-400 ml-auto" aria-hidden="true">add</span>
                  </button>
                ))}
              </div>
            )}
          </div>
        )}

        {compareList.length === 0 ? (
          <div className="flex flex-col items-center justify-center py-24 gap-6 bg-white rounded-3xl border border-gray-100">
            <div className="w-24 h-24 bg-orange-50 rounded-full flex items-center justify-center">
              <span className="material-icons text-5xl text-orange-300" aria-hidden="true">compare</span>
            </div>
            <div className="text-center">
              <h3 className="text-xl font-bold text-gray-900 mb-2">Aucun produit à comparer</h3>
              <p className="text-gray-500">Utilisez la barre de recherche ci-dessus pour ajouter des produits.</p>
            </div>
            <Link href="/dashboard" className="bg-orange-500 text-white font-bold px-8 py-3 rounded-full hover:bg-orange-600 transition-colors">
              Explorer les produits
            </Link>
          </div>
        ) : (
          <div className="bg-white rounded-3xl border border-gray-100 shadow-sm overflow-x-auto">
            <table className="w-full min-w-[600px]">
              <thead>
                <tr>
                  <th className="w-36 p-4 text-left text-sm font-semibold text-gray-500 border-b border-gray-100">Critère</th>
                  {compareList.map((p) => (
                    <th key={p.id} className="p-4 border-b border-gray-100">
                      <div className="flex flex-col items-center gap-2">
                        <div className="relative">
                          <img src={p.images?.[0] || p.image} alt={p.title} className="w-20 h-20 object-cover rounded-2xl bg-gray-50" />
                          <button
                            onClick={() => removeProduct(p.id)}
                            className="absolute -top-2 -right-2 w-6 h-6 bg-red-500 text-white rounded-full flex items-center justify-center hover:bg-red-600 transition-colors"
                          >
                            <span className="material-icons text-sm" aria-hidden="true">close</span>
                          </button>
                        </div>
                        <Link href={`/marketplace/product/${p.id}`} className="text-sm font-semibold text-gray-800 hover:text-orange-500 text-center line-clamp-2">
                          {p.title}
                        </Link>
                      </div>
                    </th>
                  ))}
                  {/* Empty slots */}
                  {compareList.length < 4 && (
                    <th className="p-4 border-b border-gray-100">
                      <div className="flex flex-col items-center gap-2 opacity-40">
                        <div className="w-20 h-20 rounded-2xl border-2 border-dashed border-gray-300 flex items-center justify-center">
                          <span className="material-icons text-3xl text-gray-300" aria-hidden="true">add</span>
                        </div>
                        <span className="text-xs text-gray-400">Ajouter</span>
                      </div>
                    </th>
                  )}
                </tr>
              </thead>
              <tbody>
                {specs.map((spec) => (
                  <tr key={spec.label} className="border-b border-gray-50 last:border-0">
                    <td className="p-4 text-sm font-semibold text-gray-600">{spec.label}</td>
                    {compareList.map((p) => {
                      const val = spec.getValue(p);
                      const isBest = spec.label === "Prix" &&
                        parseFloat(val.replace("$", "")) === Math.min(...compareList.map((pp) => pp.price));
                      return (
                        <td key={p.id} className={`p-4 text-center text-sm ${isBest ? "text-green-600 font-extrabold" : "text-gray-700 font-medium"}`}>
                          {isBest && <span className="text-xs bg-green-100 text-green-700 px-2 py-0.5 rounded-full mr-1">Meilleur prix</span>}
                          {val}
                        </td>
                      );
                    })}
                    {compareList.length < 4 && <td />}
                  </tr>
                ))}
                {/* Action row */}
                <tr>
                  <td className="p-4 text-sm font-semibold text-gray-600">Action</td>
                  {compareList.map((p) => (
                    <td key={p.id} className="p-4 text-center">
                      <Link
                        href={`/marketplace/product/${p.id}`}
                        className="inline-block bg-orange-500 text-white text-xs font-bold px-4 py-2 rounded-xl hover:bg-orange-600 transition-colors"
                      >
                        Voir le produit
                      </Link>
                    </td>
                  ))}
                  {compareList.length < 4 && <td />}
                </tr>
              </tbody>
            </table>
          </div>
        )}
      </div>
    </MainLayout>
  );
}
