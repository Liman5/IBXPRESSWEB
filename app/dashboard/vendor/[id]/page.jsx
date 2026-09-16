"use client";

import { useState } from "react";
import { useParams } from "next/navigation";
import Link from "next/link";
import { mockSellers, mockProducts } from "../../../lib/mockMarketplace";
import { useMarketplaceCatalog } from "../../../lib/products/useMarketplaceCatalog";
import StarRating from "../../../components/marketplace/StarRating";
import ProductCard from "../../../components/marketplace/ProductCard";
import EmptyState from "../../../components/marketplace/EmptyState";

export default function VendorProfilePage() {
  const { id } = useParams();
  // SOURCE DE VÉRITÉ : la base (mêmes données que le marketplace et le mobile).
  // La page utilisait auparavant le catalogue de démonstration : elle affichait
  // donc des produits fictifs différents de ceux réellement publiés.
  const { products: catalogProducts, sellerOf } = useMarketplaceCatalog();
  const seller = sellerOf(id) ?? null;
  const products = (catalogProducts ?? []).filter((p) => p.sellerId === id);

  // Simulated "seller is live" state — in production this would come from DB
  const [isLive, setIsLive] = useState(seller?.isLive ?? false);
  const [liveUrl, setLiveUrl] = useState(seller?.liveUrl ?? "");
  const [liveUrlInput, setLiveUrlInput] = useState(seller?.liveUrl ?? "");
  const [editingLive, setEditingLive] = useState(false);
  const [liveMsg, setLiveMsg] = useState(null);

  const loadFollows = () => { try { return JSON.parse(localStorage.getItem("ibx_follows") || "{}"); } catch { return {}; } };
  const loadUserFollows = () => { try { return JSON.parse(localStorage.getItem("ibx_user_follows") || "[]"); } catch { return []; } };

  const [followed, setFollowed] = useState(() => seller ? loadUserFollows().includes(seller.id) : false);
  const [followerCount, setFollowerCount] = useState(() => {
    if (!seller) return 0;
    const map = loadFollows();
    return map[seller.id] ?? (seller.followers ?? 0);
  });

  const handleFollow = () => {
    if (!seller) return;
    const follows = loadFollows();
    const userFollows = loadUserFollows();
    const isNowFollowing = !followed;
    follows[seller.id] = Math.max(0, (follows[seller.id] ?? (seller.followers ?? 0)) + (isNowFollowing ? 1 : -1));
    if (isNowFollowing) { if (!userFollows.includes(seller.id)) userFollows.push(seller.id); }
    else { const i = userFollows.indexOf(seller.id); if (i !== -1) userFollows.splice(i, 1); }
    try { localStorage.setItem("ibx_follows", JSON.stringify(follows)); localStorage.setItem("ibx_user_follows", JSON.stringify(userFollows)); } catch { /* ignore */ }
    setFollowed(isNowFollowing);
    setFollowerCount(follows[seller.id]);
  };

  const handleSaveLive = () => {
    setLiveUrl(liveUrlInput);
    setEditingLive(false);
    setLiveMsg("Live link saved!");
    setTimeout(() => setLiveMsg(null), 2000);
  };

  if (!seller) {
    return (
      <EmptyState
        icon="storefront"
        title="Seller not found"
        description="This shop doesn't exist or has been removed."
        actionLabel="Browse vendors"
        href="/dashboard/vendors"
      />
    );
  }

  const joinDate = new Date(seller.joinedDate).toLocaleDateString("en-US", {
    month: "long",
    year: "numeric",
  });

  return (
    <div className="space-y-8">

      {/* ── Shop hero ── */}
      <section className="bg-white rounded-2xl border border-gray-100 shadow-sm overflow-hidden">
        {/* Banner gradient */}
        <div className="h-28 bg-gradient-to-r from-orange-400 via-orange-500 to-amber-500 relative">
          {isLive && (
            <div className="absolute top-3 right-3 flex items-center gap-1.5 bg-red-600 text-white text-xs font-bold px-3 py-1.5 rounded-full shadow-lg">
              <span className="w-2 h-2 rounded-full bg-white animate-livePing" />
              LIVE NOW
            </div>
          )}
        </div>

        {/* Avatar + info */}
        <div className="px-5 pb-5">
          <div className="flex items-end justify-between -mt-10 mb-4 gap-3 flex-wrap">
            <div className="relative">
              <img
                src={seller.logo}
                alt={seller.name}
                className="w-20 h-20 rounded-2xl object-cover border-4 border-white shadow-md"
              />
              {seller.verified && (
                <span className="absolute -bottom-1 -right-1 bg-blue-500 rounded-full w-6 h-6 flex items-center justify-center shadow-md">
                  <span aria-hidden="true" className="material-icons text-white text-[15px]">verified</span>
                </span>
              )}
            </div>

            <div className="flex gap-2 flex-wrap">
              <button
                onClick={handleFollow}
                className={`flex items-center gap-1.5 text-sm font-semibold px-4 py-2 rounded-xl border transition-colors ${
                  followed
                    ? "bg-orange-500 text-white border-orange-500"
                    : "bg-white text-gray-700 border-gray-200 hover:border-orange-300"
                }`}
              >
                <span aria-hidden="true" className="material-icons text-base">{followed ? "favorite" : "favorite_border"}</span>
                {followed ? "Following" : "Follow"}
              </button>
              {isLive && liveUrl && (
                <a
                  href={liveUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="flex items-center gap-1.5 text-sm font-bold bg-red-600 text-white px-4 py-2 rounded-xl hover:bg-red-700 transition-colors"
                >
                  <span aria-hidden="true" className="material-icons text-base">live_tv</span>
                  Watch Live
                </a>
              )}
            </div>
          </div>

          {/* Name + badges */}
          <div className="flex items-center gap-2 flex-wrap mb-1">
            <h1 className="text-xl font-extrabold text-gray-900">{seller.name}</h1>
            {seller.verified && (
              <span className="text-[11px] font-bold text-blue-600 bg-blue-50 px-2 py-0.5 rounded-full">
                Verified Seller
              </span>
            )}
          </div>

          <StarRating rating={seller.rating} size="sm" />

          <p className="text-sm text-gray-500 mt-2 leading-relaxed max-w-2xl">{seller.description}</p>

          {/* Stats row */}
          <div className="flex flex-wrap gap-4 mt-4 pt-4 border-t border-gray-100">
            {[
              { icon: "sell", label: "Sales", value: seller.sales.toLocaleString() },
              { icon: "group", label: "Followers", value: followerCount.toLocaleString() },
              { icon: "inventory_2", label: "Products", value: seller.productCount },
              { icon: "schedule", label: "Response", value: seller.responseTime },
              { icon: "calendar_month", label: "Member since", value: joinDate },
              { icon: "public", label: "Country", value: seller.country },
            ].map(({ icon, label, value }) => (
              <div key={label} className="text-center min-w-[80px]">
                <span aria-hidden="true" className="material-icons text-orange-400 text-base">{icon}</span>
                <p className="text-base font-bold text-gray-900 leading-tight">{value}</p>
                <p className="text-[11px] text-gray-400">{label}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* ── LIVE control panel ── */}
      <section className="bg-white rounded-2xl border border-gray-100 shadow-sm p-5">
        <h2 className="text-sm font-bold text-gray-500 uppercase tracking-wider mb-4 flex items-center gap-2">
          <span aria-hidden="true" className="material-icons text-red-500 text-base">live_tv</span>
          Live Streaming
        </h2>

        <div className="flex items-center justify-between gap-3 flex-wrap mb-4">
          <div>
            <p className="font-semibold text-gray-800">
              {isLive ? "You are live right now 🔴" : "Start a live session"}
            </p>
            <p className="text-xs text-gray-400 mt-0.5">
              {isLive
                ? "Viewers can see your LIVE badge on products and your shop."
                : "Toggle to go live. Add your TikTok or stream link below."}
            </p>
          </div>

          {/* Toggle */}
          <button
            onClick={() => setIsLive((v) => !v)}
            className={`relative inline-flex h-7 w-14 items-center rounded-full transition-colors shadow-sm ${
              isLive ? "bg-red-500" : "bg-gray-300"
            }`}
            aria-label={isLive ? "Go offline" : "Go live"}
          >
            <span
              className={`inline-block h-5 w-5 transform rounded-full bg-white shadow transition-transform ${
                isLive ? "translate-x-8" : "translate-x-1"
              }`}
            />
          </button>
        </div>

        {/* Live URL input */}
        {isLive && (
          <div className="space-y-3">
            {editingLive || !liveUrl ? (
              <div className="flex gap-2">
                <input
                  type="url"
                  value={liveUrlInput}
                  onChange={(e) => setLiveUrlInput(e.target.value)}
                  placeholder="https://www.tiktok.com/@yourname/live"
                  className="flex-1 text-sm border border-gray-200 rounded-xl px-3 py-2.5 focus:outline-none focus:ring-2 focus:ring-orange-400 bg-gray-50"
                />
                <button
                  onClick={handleSaveLive}
                  className="bg-orange-500 hover:bg-orange-600 text-white text-sm font-bold px-4 py-2.5 rounded-xl transition-colors"
                >
                  Save
                </button>
              </div>
            ) : (
              <div className="flex items-center justify-between gap-2 bg-red-50 border border-red-200 rounded-xl px-4 py-3 flex-wrap">
                <div className="flex items-center gap-2 flex-1 min-w-0">
                  <span className="w-2.5 h-2.5 rounded-full bg-red-500 animate-livePing flex-shrink-0" />
                  <a
                    href={liveUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="text-sm text-red-700 font-semibold truncate hover:underline"
                  >
                    {liveUrl}
                  </a>
                </div>
                <button
                  onClick={() => setEditingLive(true)}
                  className="text-xs text-gray-500 hover:text-gray-700 font-semibold flex-shrink-0"
                >
                  <span aria-hidden="true" className="material-icons text-sm">edit</span>
                </button>
              </div>
            )}

            {liveMsg && (
              <p className="text-xs text-green-600 font-semibold flex items-center gap-1">
                <span aria-hidden="true" className="material-icons text-sm">check_circle</span>
                {liveMsg}
              </p>
            )}
          </div>
        )}
      </section>

      {/* ── Products grid ── */}
      <section>
        <div className="flex items-center justify-between mb-4">
          <h2 className="text-base font-bold text-gray-900 flex items-center gap-2">
            <span aria-hidden="true" className="material-icons text-orange-500">inventory_2</span>
            Products ({products.length})
          </h2>
          <Link href="/dashboard" className="text-sm text-orange-500 font-semibold hover:underline">
            Browse all →
          </Link>
        </div>

        {products.length === 0 ? (
          <EmptyState
            icon="inventory_2"
            title="No products yet"
            description="This seller hasn't listed any products."
          />
        ) : (
          <div className="grid grid-cols-2 sm:grid-cols-3 xl:grid-cols-4 gap-3 sm:gap-4">
            {products.map((p) => (
              <ProductCard key={p.id} product={p} />
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
