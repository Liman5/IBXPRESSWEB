"use client";
import Link from "next/link";
import StarRating from "./StarRating";

export default function SellerCard({ seller }) {
  return (
    <article className="group bg-white rounded-2xl border border-gray-100 shadow-sm hover:shadow-lg hover:-translate-y-0.5 transition-all duration-200 overflow-hidden flex flex-col">
      {seller.isLive && (
        <div className="bg-red-600 text-white text-[11px] font-bold flex items-center gap-1.5 px-3 py-1.5">
          <span className="w-2 h-2 rounded-full bg-white animate-livePing inline-block" />
          LIVE NOW — Watch the seller live
        </div>
      )}
      <div className="p-4 flex gap-4 items-start flex-1">
        <div className="relative flex-shrink-0">
          <img src={seller.logo} alt={seller.name} className="w-14 h-14 rounded-full object-cover border-2 border-orange-100" />
          {seller.verified && (
            <span aria-label="Verified seller" className="absolute -bottom-0.5 -right-0.5 bg-blue-500 rounded-full w-5 h-5 flex items-center justify-center shadow">
              <span aria-hidden="true" className="material-icons text-white text-[13px]">verified</span>
            </span>
          )}
        </div>
        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-2 flex-wrap">
            <h3 className="text-sm font-bold text-gray-900 truncate group-hover:text-orange-600 transition-colors">{seller.name}</h3>
            {seller.verified && (
              <span className="text-[10px] font-semibold text-blue-600 bg-blue-50 px-1.5 py-0.5 rounded-full">Verified</span>
            )}
          </div>
          {seller.reviewCount > 0 ? (
            <StarRating rating={seller.rating} count={seller.reviewCount} size="xs" />
          ) : (
            /* Aucun avis : on l'écrit, plutôt que « 0.0 » et cinq étoiles vides. */
            <span className="text-[10px] text-gray-400">Aucun avis</span>
          )}
          <p className="text-[11px] text-gray-500 line-clamp-2 mt-1 leading-relaxed">{seller.description}</p>
          <div className="flex items-center gap-3 mt-2 flex-wrap">
            <span className="text-[11px] text-gray-500 flex items-center gap-0.5">
              <span aria-hidden="true" className="material-icons text-[13px] text-orange-400">sell</span>
              {seller.sales.toLocaleString()} sales
            </span>
            <span className="text-[11px] text-gray-500 flex items-center gap-0.5">
              <span aria-hidden="true" className="material-icons text-[13px] text-purple-400">group</span>
              {seller.followers.toLocaleString()} followers
            </span>
            <span className="text-[11px] text-gray-500 flex items-center gap-0.5">
              <span aria-hidden="true" className="material-icons text-[13px] text-blue-400">inventory_2</span>
              {seller.productCount} products
            </span>
          </div>
        </div>
      </div>
      <div className="border-t border-gray-100 px-4 py-3 flex gap-2">
        <Link href={`/dashboard/vendor/${seller.id}`}
          className="flex-1 text-center text-xs font-semibold bg-orange-500 text-white py-2 rounded-xl hover:bg-orange-600 transition-colors">
          View Shop
        </Link>
        {seller.isLive && seller.liveUrl && (
          <a href={seller.liveUrl} target="_blank" rel="noopener noreferrer"
            className="flex-1 text-center text-xs font-bold bg-red-600 text-white py-2 rounded-xl hover:bg-red-700 transition-colors flex items-center justify-center gap-1">
            <span aria-hidden="true" className="material-icons text-sm">live_tv</span>
            Watch Live
          </a>
        )}
      </div>
    </article>
  );
}
