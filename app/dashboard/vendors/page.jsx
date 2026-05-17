"use client";

import { useState, useMemo } from "react";
import { mockSellers } from "../../lib/mockMarketplace";
import SellerCard from "../../components/marketplace/SellerCard";

export default function VendorsPage() {
  const [query, setQuery] = useState("");
  const [sort, setSort] = useState("sales");
  const [verifiedOnly, setVerifiedOnly] = useState(false);
  const [liveOnly, setLiveOnly] = useState(false);

  const filtered = useMemo(() => {
    let list = mockSellers.filter((s) => {
      if (query && !s.name.toLowerCase().includes(query.toLowerCase())) return false;
      if (verifiedOnly && !s.verified) return false;
      if (liveOnly && !s.isLive) return false;
      return true;
    });

    switch (sort) {
      case "rating":    return [...list].sort((a, b) => b.rating - a.rating);
      case "followers": return [...list].sort((a, b) => b.followers - a.followers);
      case "products":  return [...list].sort((a, b) => b.productCount - a.productCount);
      default:          return [...list].sort((a, b) => b.sales - a.sales);
    }
  }, [query, sort, verifiedOnly, liveOnly]);

  const liveSellers = mockSellers.filter((s) => s.isLive);

  return (
    <div className="space-y-8">

      {/* Header */}
      <div>
        <h1 className="text-2xl font-extrabold text-gray-900">Marketplace Vendors</h1>
        <p className="text-sm text-gray-500 mt-1">Discover top-rated sellers and their live shops</p>
      </div>

      {/* Live now strip */}
      {liveSellers.length > 0 && (
        <section className="bg-red-50 border border-red-200 rounded-2xl p-4">
          <div className="flex items-center gap-2 mb-3">
            <span className="w-2.5 h-2.5 rounded-full bg-red-500 animate-livePing" />
            <h2 className="text-sm font-bold text-red-700">Sellers Live Right Now</h2>
          </div>
          <div className="flex gap-3 overflow-x-auto pb-1 scrollbar-none">
            {liveSellers.map((s) => (
              <a
                key={s.id}
                href={s.liveUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="flex-shrink-0 flex items-center gap-2 bg-red-600 text-white text-xs font-bold px-3 py-2 rounded-xl hover:bg-red-700 transition-colors"
              >
                <img src={s.logo} alt={s.name} className="w-7 h-7 rounded-full border border-white/50 object-cover" />
                {s.name}
                <span aria-hidden="true" className="material-icons text-sm">live_tv</span>
              </a>
            ))}
          </div>
        </section>
      )}

      {/* Controls */}
      <div className="flex flex-col sm:flex-row gap-3">
        {/* Search */}
        <div className="relative flex-1">
          <span aria-hidden="true" className="material-icons absolute left-3 top-1/2 -translate-y-1/2 text-gray-400 text-lg">search</span>
          <input
            type="text"
            placeholder="Search sellers…"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            className="w-full pl-9 pr-4 py-2.5 border border-gray-200 rounded-xl text-sm bg-white shadow-sm focus:outline-none focus:ring-2 focus:ring-orange-400"
          />
        </div>

        {/* Sort */}
        <select
          value={sort}
          onChange={(e) => setSort(e.target.value)}
          className="text-sm border border-gray-200 rounded-xl px-3 py-2.5 bg-white shadow-sm focus:outline-none focus:ring-2 focus:ring-orange-400 font-medium"
        >
          <option value="sales">Most Sales</option>
          <option value="rating">Top Rated</option>
          <option value="followers">Most Followers</option>
          <option value="products">Most Products</option>
        </select>

        {/* Toggles */}
        <div className="flex gap-2">
          <button
            onClick={() => setVerifiedOnly((v) => !v)}
            className={`flex items-center gap-1.5 text-xs font-semibold px-3 py-2 rounded-xl border transition-colors ${
              verifiedOnly ? "bg-blue-500 text-white border-blue-500" : "bg-white text-gray-600 border-gray-200 hover:border-blue-300"
            }`}
          >
            <span aria-hidden="true" className="material-icons text-sm">verified</span>
            Verified
          </button>
          <button
            onClick={() => setLiveOnly((v) => !v)}
            className={`flex items-center gap-1.5 text-xs font-semibold px-3 py-2 rounded-xl border transition-colors ${
              liveOnly ? "bg-red-500 text-white border-red-500" : "bg-white text-gray-600 border-gray-200 hover:border-red-300"
            }`}
          >
            <span aria-hidden="true" className="material-icons text-sm">live_tv</span>
            Live
          </button>
        </div>
      </div>

      {/* Results count */}
      <p className="text-sm text-gray-500">
        <span className="font-semibold text-gray-800">{filtered.length}</span> seller{filtered.length !== 1 ? "s" : ""}
      </p>

      {/* Grid */}
      {filtered.length === 0 ? (
        <div className="text-center py-16">
          <span aria-hidden="true" className="material-icons text-5xl text-gray-300">storefront</span>
          <p className="mt-3 text-gray-500 font-semibold">No sellers found</p>
          <button onClick={() => { setQuery(""); setVerifiedOnly(false); setLiveOnly(false); }} className="mt-3 text-sm text-orange-500 hover:underline">Clear filters</button>
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-4">
          {filtered.map((seller) => (
            <SellerCard key={seller.id} seller={seller} />
          ))}
        </div>
      )}
    </div>
  );
}
