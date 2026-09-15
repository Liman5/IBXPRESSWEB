"use client";
import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import StarRating from "./StarRating";
import ProductHighlight from "./ProductHighlight";
import { useMarketplaceCatalog } from "../../lib/products/useMarketplaceCatalog";

export default function ProductCard({ product, onAddToCart }) {
  const router = useRouter();
  const [imgErr, setImgErr] = useState(false);
  const [added, setAdded] = useState(false);

  // Vendeur résolu depuis le catalogue RÉEL (base), avec repli sur la vitrine.
  const { sellerOf } = useMarketplaceCatalog();
  const seller = product.seller ?? sellerOf(product.sellerId);

  const handleAdd = (e) => {
    e.preventDefault();
    e.stopPropagation();
    if (onAddToCart) onAddToCart(product);
    setAdded(true);
    setTimeout(() => setAdded(false), 1800);
  };

  return (
    <article className="group bg-white rounded-2xl overflow-hidden border border-gray-100 shadow-sm hover:shadow-lg hover:-translate-y-0.5 transition-all duration-200 flex flex-col">
      {/* Image */}
      <div
        role="button"
        tabIndex={0}
        onClick={() => router.push(`/marketplace/product/${product.id}`)}
        onKeyDown={(e) => e.key === "Enter" && router.push(`/marketplace/product/${product.id}`)}
        className="relative block aspect-square overflow-hidden bg-gray-50 cursor-pointer"
      >
        <img
          src={imgErr ? "https://placehold.co/400x400/f3f4f6/9ca3af?text=No+Image" : (product.images?.[0] || product.image)}
          alt={product.name || product.title}
          loading="lazy"
          onError={() => setImgErr(true)}
          className="w-full h-full object-cover transition-transform duration-300 group-hover:scale-105"
        />
        {product.discount > 0 && (
          <span className="absolute top-2 left-2 bg-red-500 text-white text-[11px] font-bold px-2 py-0.5 rounded-full shadow">
            -{product.discount}%
          </span>
        )}
        {/* Bandeaux dynamiques : automatiques (promo, livraison offerte, stock
            faible, nouveauté) et choix du vendeur. Calculés par le catalogue. */}
        {Array.isArray(product.badges) && product.badges.length > 0 && (
          <div className="absolute bottom-2 left-2 right-2 flex flex-wrap gap-1 pointer-events-none">
            {product.badges.slice(0, 2).map((badge) => (
              <span
                key={badge.presetId}
                className={`inline-flex items-center gap-1 text-[10px] font-bold px-2 py-0.5 rounded-full shadow ${badge.colorClass} ${
                  badge.animation === "pulse" || badge.animation === "countdown" ? "animate-pulse" : ""
                }`}
              >
                {badge.emoji ? <span aria-hidden="true">{badge.emoji}</span> : null}
                <span className="truncate max-w-[120px]">{badge.text}</span>
              </span>
            ))}
          </div>
        )}
        {product.stock <= 10 && (
          <span className="absolute bottom-2 left-2 bg-amber-500 text-white text-[10px] font-semibold px-2 py-0.5 rounded-full shadow">
            Only {product.stock} left
          </span>
        )}
        {seller?.isLive && (
          <span className="absolute top-2 right-2 flex items-center gap-1 bg-red-600 text-white text-[10px] font-bold px-1.5 py-0.5 rounded-full shadow">
            <span className="w-1.5 h-1.5 rounded-full bg-white animate-pulse" />
            LIVE
          </span>
        )}
        <div className="absolute inset-0 bg-black/0 group-hover:bg-black/10 transition-colors duration-200 flex items-end justify-center pb-3 opacity-0 group-hover:opacity-100">
          <div className="flex gap-2" onClick={(e) => e.stopPropagation()}>
            <button
              onClick={() => router.push(`/marketplace/product/${product.id}`)}
              className="bg-white text-gray-800 text-xs font-semibold px-3 py-1.5 rounded-lg shadow hover:bg-orange-500 hover:text-white transition-colors"
            >
              Quick view
            </button>
            {seller?.isLive && seller.liveUrl && (
              <a href={seller.liveUrl} target="_blank" rel="noopener noreferrer"
                className="bg-red-600 text-white text-xs font-semibold px-3 py-1.5 rounded-lg shadow hover:bg-red-700 transition-colors"
                onClick={(e) => e.stopPropagation()}>
                Watch Live
              </a>
            )}
          </div>
        </div>
      </div>

      {/* Body */}
      <div className="flex flex-col flex-1 p-1.5 sm:p-3 gap-1 sm:gap-1.5">
        <span className="text-[9px] sm:text-[10px] font-semibold text-orange-500 bg-orange-50 px-1.5 py-0.5 rounded-full self-start leading-tight">
          {product.category}
        </span>
        <Link href={`/marketplace/product/${product.id}`}>
          <h3 className="text-[11px] sm:text-sm font-semibold text-gray-900 leading-snug line-clamp-2 hover:text-orange-600 transition-colors">
            {product.name || product.title}
          </h3>
        </Link>
        <div className="hidden sm:block">
          <StarRating rating={product.rating} count={product.reviewCount} size="xs" />
        </div>
        <div className="flex items-baseline gap-1 sm:gap-2 flex-wrap">
          <span className="text-xs sm:text-base font-extrabold text-gray-900">${product.price.toFixed(2)}</span>
          {product.originalPrice > product.price && (
            <span className="hidden sm:inline text-xs text-gray-400 line-through">${product.originalPrice.toFixed(2)}</span>
          )}
          {product.sold > 0 && (
            <span className="hidden sm:inline text-[10px] text-gray-400 ml-auto">
              {product.sold >= 1000 ? `${(product.sold / 1000).toFixed(1)}k` : product.sold} sold
            </span>
          )}
        </div>
        <div className="hidden sm:block">
          <ProductHighlight highlights={product.highlights} />
        </div>
        <div className="flex gap-1 sm:gap-2 mt-auto pt-1">
          <button
            onClick={handleAdd}
            className={`flex-1 text-[10px] sm:text-xs font-semibold py-1.5 sm:py-2 rounded-lg sm:rounded-xl transition-all duration-200 ${added ? "bg-green-500 text-white" : "bg-orange-500 hover:bg-orange-600 text-white active:scale-95"}`}
          >
            {added ? (
              <span className="flex items-center justify-center gap-1">
                <span aria-hidden="true" className="material-icons text-sm" style={{ lineHeight: 1 }}>check</span>
                <span className="hidden sm:inline">Added</span>
              </span>
            ) : <span className="hidden sm:inline">Add to Cart</span>}
            {!added && <span className="sm:hidden">+</span>}
          </button>
          <Link href={`/marketplace/product/${product.id}`}
            className="flex-1 text-[10px] sm:text-xs font-semibold py-1.5 sm:py-2 rounded-lg sm:rounded-xl border border-gray-200 text-gray-700 hover:border-orange-400 hover:text-orange-600 transition-colors text-center">Details</Link>
        </div>
      </div>
    </article>
  );
}
