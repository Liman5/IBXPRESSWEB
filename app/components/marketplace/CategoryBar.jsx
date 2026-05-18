"use client";
import { useRef } from "react";
import Link from "next/link";
import { CATEGORIES } from "../../lib/mockMarketplace";

/**
 * Horizontal sticky category navigation bar (Alibaba / Pinduoduo style).
 * Props:
 *   activeCategory – the `value` string of the active category (e.g. "Electronics")
 *   onSelect       – (category) => void  (optional, for in-page filtering)
 *   useLinks       – boolean, if true render <Link> to /category/[slug] instead of calling onSelect
 */
export default function CategoryBar({ activeCategory = "All", onSelect, useLinks = false }) {
  const scrollRef = useRef(null);

  const handleClick = (cat) => {
    if (onSelect) onSelect(cat);
    // Scroll clicked item into view
    const el = document.getElementById(`cat-bar-${cat.slug}`);
    if (el) el.scrollIntoView({ behavior: "smooth", inline: "center", block: "nearest" });
  };

  return (
    <div className="sticky top-[120px] z-30 bg-white border-b border-gray-100 shadow-sm">
      <div
        ref={scrollRef}
        className="flex flex-nowrap items-center gap-0.5 sm:gap-1 overflow-x-auto overscroll-x-contain [scrollbar-width:none] [&::-webkit-scrollbar]:hidden px-2 sm:px-3 py-1.5 sm:py-2 max-w-7xl mx-auto"
        role="navigation"
        aria-label="Catégories"
        style={{ WebkitOverflowScrolling: "touch" }}
      >
        {CATEGORIES.map((cat) => {
          const isActive = activeCategory === cat.value;

          const inner = (
            <span
              className={`flex flex-col items-center gap-0.5 px-2 sm:px-3 py-1.5 sm:py-2 rounded-xl text-[10px] sm:text-xs font-semibold whitespace-nowrap transition-all select-none shrink-0 min-w-[52px] sm:min-w-[62px] ${
                isActive
                  ? "bg-orange-500 text-white shadow-sm"
                  : "text-gray-600 hover:bg-orange-50 hover:text-orange-500"
              }`}
            >
              <span className="material-icons text-base sm:text-lg leading-none" aria-hidden="true">
                {cat.icon}
              </span>
              <span className="leading-tight text-center">{cat.label}</span>
            </span>
          );

          if (useLinks) {
            return (
              <Link
                key={cat.value}
                id={`cat-bar-${cat.slug}`}
                href={cat.slug === "all" ? "/dashboard" : `/category/${cat.slug}`}
                onClick={() => handleClick(cat)}
                className="flex-shrink-0"
              >
                {inner}
              </Link>
            );
          }

          return (
            <button
              key={cat.value}
              id={`cat-bar-${cat.slug}`}
              type="button"
              onClick={() => handleClick(cat)}
              aria-pressed={isActive}
              className="flex-shrink-0"
            >
              {inner}
            </button>
          );
        })}
      </div>
    </div>
  );
}
