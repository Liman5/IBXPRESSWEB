"use client";
import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { CATEGORIES } from "../../lib/mockMarketplace";
import { categoryImage } from "../../lib/marketplace/categoryImages";

/**
 * Visuel d'une catégorie : IMAGE quand elle est disponible, sinon l'icône.
 *
 * Les images sont pour l'instant des visuels de TEST (voir
 * `lib/marketplace/categoryImages.js`). Si une image ne se charge pas, on
 * retombe AUTOMATIQUEMENT sur l'icône : aucune vignette cassée à l'écran.
 */
function CategoryVisual({ category, imageUrl, isActive }) {
  const url = categoryImage(category, imageUrl);
  const [failed, setFailed] = useState(false);
  const showImage = Boolean(url) && !failed;

  if (!showImage) {
    return (
      <span className="material-icons text-base sm:text-lg leading-none" aria-hidden="true">
        {category.icon}
      </span>
    );
  }

  return (
    <span
      className={`relative w-10 h-10 sm:w-14 sm:h-14 rounded-full overflow-hidden bg-gray-100 transition-all ${
        isActive ? "ring-2 ring-white/80" : "ring-1 ring-gray-200"
      }`}
    >
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src={url}
        alt=""
        loading="lazy"
        onError={() => setFailed(true)}
        className="w-full h-full object-cover"
      />
    </span>
  );
}

/**
 * Horizontal sticky category navigation bar (Alibaba / Pinduoduo style).
 * Props:
 *   activeCategory – the `value` string of the active category (e.g. "Electronics")
 *   onSelect       – (category) => void  (optional, for in-page filtering)
 *   useLinks       – boolean, if true render <Link> to /category/[slug] instead of calling onSelect
 */
export default function CategoryBar({
  activeCategory = "All",
  onSelect,
  useLinks = false,
  /**
   * Catégories à proposer. Par défaut, la liste officielle complète. La boutique
   * n'y passe que celles qui contiennent des produits : une catégorie vide menait
   * à « Aucun produit trouvé » et donnait l'impression d'un filtre cassé.
   */
  categories = CATEGORIES,
  /**
   * Visuels définitifs des catégories (`slug → url`), enregistrés par
   * l'administration. Absents = les images de maquette restent affichées.
   */
  images = {},
}) {
  const scrollRef = useRef(null);

  /**
   * Amène la catégorie ACTIVE au milieu de la barre.
   *
   * On ne fait défiler QUE la piste horizontale. L'ancien code utilisait
   * `scrollIntoView`, qui fait défiler TOUS les ancêtres défilables — la PAGE
   * comprise. D'où le symptôme signalé : la barre semblait « repartir à sa
   * place » et la catégorie choisie n'était plus visible.
   */
  function centrerActif() {
    const piste = scrollRef.current;
    if (!piste) return;
    const actif = categories.find((cat) => cat.value === activeCategory);
    if (!actif) return;
    const puce = document.getElementById(`cat-bar-${actif.slug}`);
    if (!puce) return;
    const rectPiste = piste.getBoundingClientRect();
    const rectPuce = puce.getBoundingClientRect();
    const position = rectPuce.left - rectPiste.left + piste.scrollLeft;
    const cible = position - piste.clientWidth / 2 + rectPuce.width / 2;
    piste.scrollTo({ left: Math.max(0, cible), behavior: "smooth" });
  }

  // Au montage ET à chaque changement de catégorie (appui, retour, lien direct) :
  // la catégorie sélectionnée est toujours visible, au milieu de la barre.
  useEffect(() => {
    const minuteur = setTimeout(centrerActif, 0);
    return () => clearTimeout(minuteur);
    // La dépendance utile est la catégorie : recalculer à chaque rendu serait inutile.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeCategory]);

  const handleClick = (cat) => {
    // Le recentrage suit le changement de catégorie (effet ci-dessus) ; en mode
    // lien, il s'appliquera au montage de la page suivante.
    if (onSelect) onSelect(cat);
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
        {categories.map((cat) => {
          const isActive = activeCategory === cat.value;

          const inner = (
            <span
              className={`flex flex-col items-center gap-0.5 px-2 sm:px-3 py-1.5 sm:py-2 rounded-xl text-[10px] sm:text-xs font-semibold whitespace-nowrap transition-all select-none shrink-0 min-w-[52px] sm:min-w-[62px] ${
                isActive
                  ? "bg-orange-500 text-white shadow-sm"
                  : "text-gray-600 hover:bg-orange-50 hover:text-orange-500"
              }`}
            >
              <CategoryVisual category={cat} imageUrl={images?.[cat.slug]} isActive={isActive} />
              <span className="leading-tight text-center">{cat.label}</span>
            </span>
          );

          if (useLinks) {
            return (
              <Link
                key={cat.value}
                id={`cat-bar-${cat.slug}`}
                href={`/category/${cat.slug}`}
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
