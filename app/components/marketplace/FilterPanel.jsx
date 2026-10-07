"use client";
import { formatPrice } from "../../lib/currency";

/**
 * FilterPanel — panneau de filtres de la boutique.
 *
 * Il ne porte plus que les réglages qui n'existent NULLE PART ailleurs : le prix
 * et la note minimale. La catégorie se choisit dans la barre du haut de la
 * boutique (ou depuis la navigation de gauche) — un réglage, un seul endroit.
 *
 * Props: filters { category, minPrice, maxPrice, minRating }, onChange(key, value), onReset()
 */
export default function FilterPanel({ filters, onChange, onReset }) {
  const ratings = [4, 3, 2, 1];

  return (
    <aside className="bg-white rounded-2xl border border-gray-100 shadow-sm p-4 space-y-6 sticky top-24">
      <div className="flex items-center justify-between">
        <h3 className="text-sm font-bold text-gray-800 flex items-center gap-2">
          <span aria-hidden="true" className="material-icons text-orange-500 text-base">tune</span>
          Filters
        </h3>
        <button onClick={onReset} className="text-xs text-orange-500 font-semibold hover:underline transition-colors">
          Reset all
        </button>
      </div>

      {/* Le filtre « Catégorie » a été RETIRÉ d'ici : la barre de catégories en
          haut de la boutique le fait déjà (et l'entrée « Catégories » de la
          navigation ouvre le catalogue complet). Un réglage, un seul endroit. */}

      {/* Price range */}
      <div>
        <p className="text-xs font-bold text-gray-500 uppercase tracking-wider mb-3">Price Range</p>
        <div className="space-y-3">
          <div>
            <label className="text-xs text-gray-500 mb-1 block">
              Min : <span className="font-semibold text-gray-800">{formatPrice(filters.minPrice)}</span>
            </label>
            <input type="range" min={0} max={1000000} step={5000} value={filters.minPrice}
              onChange={(e) => onChange("minPrice", Number(e.target.value))} className="w-full accent-orange-500" />
          </div>
          <div>
            <label className="text-xs text-gray-500 mb-1 block">
              Max : <span className="font-semibold text-gray-800">{formatPrice(filters.maxPrice)}</span>
            </label>
            <input type="range" min={0} max={1000000} step={5000} value={filters.maxPrice}
              onChange={(e) => onChange("maxPrice", Number(e.target.value))} className="w-full accent-orange-500" />
          </div>
        </div>
      </div>

      {/* Rating */}
      <div>
        <p className="text-xs font-bold text-gray-500 uppercase tracking-wider mb-2">Min Rating</p>
        <ul className="space-y-0.5">
          {ratings.map((r) => (
            <li key={r}>
              <button
                onClick={() => onChange("minRating", r)}
                className={`w-full text-left flex items-center gap-2 text-sm px-3 py-2 rounded-xl transition-all duration-150 ${
                  filters.minRating === r ? "bg-orange-500 text-white shadow-sm" : "text-gray-600 hover:bg-orange-50 hover:text-orange-600"
                }`}
              >
                <span className="text-yellow-400 flex">
                  {Array.from({ length: r }).map((_, i) => (
                    <span key={i} aria-hidden="true" className="material-icons text-sm leading-none">star</span>
                  ))}
                </span>
                <span className="font-medium">&amp; up</span>
              </button>
            </li>
          ))}
        </ul>
      </div>
    </aside>
  );
}
