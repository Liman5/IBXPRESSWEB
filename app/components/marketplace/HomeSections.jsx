"use client";

/**
 * IBXpress – Sections de la page d'accueil, DANS L'ORDRE DE L'ADMINISTRATION.
 *
 * Cette page ne décide plus rien : elle reçoit la liste ordonnée des sections
 * (`page_sections`) et rend chacune selon son TYPE et sa CONFIGURATION :
 *   * `banner`        → bannière de l'emplacement choisi (régie existante) ;
 *   * `promo`         → bloc mixte : bannière + produits en promotion RÉELLE ;
 *   * `products`      → grille ou rangée, alimentée par la source choisie ;
 *   * `categories`    → tuiles de catégories avec visuels ;
 *   * `shops`         → boutiques ;
 *   * `category_rows` → rayons par catégorie.
 *
 * Rien n'est inventé : les remises viennent des prix réels des produits, et une
 * section sans contenu est MASQUÉE (pas de titre vide, pas de bloc fantôme).
 */

import Link from "next/link";
import ProductCard from "./ProductCard";
import SellerCard from "./SellerCard";
import MarketplaceBanner from "./MarketplaceBanner";
import { categoryImage } from "../../lib/marketplace/categoryImages";
import {
  discountPercent,
  pickCategoryRows,
  pickProducts,
} from "../../lib/pages/sectionProducts";
import { sectionHasContent } from "../../lib/pages/sectionTypes";

/** Classes de grille STATIQUES (Tailwind ne construit pas une classe dynamique). */
const GRID_COLS = {
  2: "grid-cols-2",
  3: "grid-cols-2 sm:grid-cols-3",
  4: "grid-cols-2 sm:grid-cols-3 xl:grid-cols-4",
  5: "grid-cols-2 sm:grid-cols-3 xl:grid-cols-5",
  6: "grid-cols-2 sm:grid-cols-4 xl:grid-cols-6",
};

function SectionHeader({ title, hint, href, hrefLabel = "Voir tout", icon }) {
  return (
    <div className="flex items-end justify-between gap-3 mb-3">
      <div className="min-w-0">
        <h2 className="text-base sm:text-lg font-bold text-gray-900 flex items-center gap-2">
          {icon && (
            <span aria-hidden="true" className="material-icons text-orange-500 text-lg">
              {icon}
            </span>
          )}
          <span className="truncate">{title}</span>
        </h2>
        {hint && <p className="text-xs text-gray-500 mt-0.5">{hint}</p>}
      </div>
      {href && (
        <Link
          href={href}
          className="flex-shrink-0 text-xs sm:text-sm text-orange-500 font-semibold hover:underline"
        >
          {hrefLabel}
        </Link>
      )}
    </div>
  );
}

function ProductGrid({ items, columns = 5, onAddToCart }) {
  return (
    <div className={`grid ${GRID_COLS[columns] ?? GRID_COLS[5]} gap-3 sm:gap-4`}>
      {items.map((product) => (
        <ProductCard key={product.id} product={product} onAddToCart={onAddToCart} />
      ))}
    </div>
  );
}

function ProductRow({ items, onAddToCart }) {
  return (
    <div className="flex gap-3 overflow-x-auto pb-2 scrollbar-none -mx-1 px-1">
      {items.map((product) => (
        <div key={product.id} className="flex-shrink-0 w-44">
          <ProductCard product={product} onAddToCart={onAddToCart} />
        </div>
      ))}
    </div>
  );
}

/** Tuiles de catégories : visuel + nom + nombre réel de produits. */
function CategoryTiles({ categories, showImages = true }) {
  return (
    <div className="flex gap-3 sm:gap-4 overflow-x-auto pb-2 scrollbar-none -mx-1 px-1">
      {categories.map((category) => {
        const image = showImages ? categoryImage(category) : null;
        return (
          <Link
            key={category.value}
            href={`/category/${category.slug}`}
            className="flex-shrink-0 w-24 sm:w-28 flex flex-col items-center gap-2 group"
          >
            {image ? (
              <span className="w-20 h-20 sm:w-24 sm:h-24 rounded-full overflow-hidden bg-gray-100 ring-1 ring-gray-200 group-hover:ring-orange-400 transition-all">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={image}
                  alt=""
                  loading="lazy"
                  className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                />
              </span>
            ) : (
              <span className="w-20 h-20 sm:w-24 sm:h-24 rounded-full bg-orange-50 text-orange-500 flex items-center justify-center ring-1 ring-orange-100 group-hover:ring-orange-400 transition-all">
                <span className="material-icons text-2xl" aria-hidden="true">
                  {category.icon ?? "category"}
                </span>
              </span>
            )}
            <span className="text-[11px] sm:text-xs font-semibold text-gray-800 text-center leading-tight line-clamp-2">
              {category.label}
            </span>
            <span className="text-[10px] text-gray-500 -mt-1">{category.count} produit(s)</span>
          </Link>
        );
      })}
    </div>
  );
}

/**
 * Rendu de la page d'accueil à partir des sections enregistrées.
 *
 * `bannersAt(placement)` provient de `useMarketplaceBanners` : les bannières
 * payées restent servies par le moteur existant, on ne fait que choisir OÙ la
 * page les lit (l'emplacement `mid` ou `bottom` était diffusé mais jamais
 * affiché — il l'est désormais).
 */
export default function HomeSections({
  sections = [],
  bannersAt,
  products = [],
  sellers = [],
  categories = [],
  sponsoredIds = [],
  onAddToCart,
}) {
  if (!Array.isArray(sections) || sections.length === 0) return null;

  const readBanners = (placement) =>
    typeof bannersAt === "function" ? bannersAt(placement) : [];

  return (
    <>
      {sections.map((section) => {
        if (!section || section.isEnabled === false) return null;
        const settings = section.settings ?? {};
        const banners = readBanners(settings.placement);

        switch (section.kind) {
          /* ── Bannière seule ──────────────────────────────────────────────── */
          case "banner": {
            if (!sectionHasContent(section, { banners })) return null;
            return (
              <MarketplaceBanner key={section.id} banners={banners} maxHeight={settings.maxHeight} />
            );
          }

          /* ── Bloc mixte : bannière + promotions réelles ──────────────────── */
          case "promo": {
            const items = pickProducts(section, products, { sponsoredIds });
            if (!sectionHasContent(section, { banners, products: items })) return null;
            const best = items.reduce((max, product) => Math.max(max, discountPercent(product)), 0);

            return (
              <section key={section.id}>
                <SectionHeader
                  title={section.label}
                  hint={best > 0 ? `Jusqu'à -${best} % — remises réelles des produits` : null}
                  icon="local_offer"
                />
                {banners.length > 0 && (
                  <div className="mb-4">
                    <MarketplaceBanner banners={banners} maxHeight={settings.maxHeight} />
                  </div>
                )}
                {items.length > 0 &&
                  (settings.layout === "grid" ? (
                    <ProductGrid items={items} columns={settings.columns} onAddToCart={onAddToCart} />
                  ) : (
                    <ProductRow items={items} onAddToCart={onAddToCart} />
                  ))}
              </section>
            );
          }

          /* ── Produits (grille ou rangée) ─────────────────────────────────── */
          case "products": {
            const items = pickProducts(section, products, { sponsoredIds });
            if (!sectionHasContent(section, { products: items })) return null;

            const entry =
              settings.productSource === "category"
                ? categories.find((category) => category.value === settings.category)
                : null;

            return (
              <section key={section.id}>
                <SectionHeader
                  title={section.label}
                  hint={settings.productSource === "promo" ? "Uniquement des remises réelles" : null}
                  href={entry ? `/category/${entry.slug}` : null}
                  icon="auto_awesome"
                />
                {settings.layout === "grid" ? (
                  <ProductGrid items={items} columns={settings.columns} onAddToCart={onAddToCart} />
                ) : (
                  <ProductRow items={items} onAddToCart={onAddToCart} />
                )}
              </section>
            );
          }

          /* ── Catégories (visuels) ────────────────────────────────────────── */
          case "categories": {
            const list = categories.slice(0, Number(settings.categoryLimit) || 8);
            if (!sectionHasContent(section, { categories: list })) return null;

            return (
              <section key={section.id}>
                <SectionHeader title={section.label} icon="category" />
                <CategoryTiles categories={list} showImages={settings.showImages !== false} />
              </section>
            );
          }

          /* ── Boutiques ───────────────────────────────────────────────────── */
          case "shops": {
            const list = sellers.slice(0, Number(settings.shopLimit) || 8);
            if (!sectionHasContent(section, { shops: list })) return null;

            return (
              <section key={section.id}>
                <SectionHeader title={section.label} icon="storefront" />
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
                  {list.map((seller) => (
                    <SellerCard key={seller.id} seller={seller} />
                  ))}
                </div>
              </section>
            );
          }

          /* ── Rayons par catégorie ────────────────────────────────────────── */
          case "category_rows": {
            const rows = pickCategoryRows(section, products, categories);
            if (!sectionHasContent(section, { rows })) return null;

            return (
              <div key={section.id} className="space-y-8">
                {rows.map((row) => (
                  <section key={`${section.id}-${row.category.value}`}>
                    <SectionHeader
                      title={row.category.label}
                      hint={`${row.category.count} produit(s)`}
                      href={`/category/${row.category.slug}`}
                      icon="auto_awesome"
                    />
                    <ProductRow items={row.products} onAddToCart={onAddToCart} />
                  </section>
                ))}
              </div>
            );
          }

          default:
            return null;
        }
      })}
    </>
  );
}

