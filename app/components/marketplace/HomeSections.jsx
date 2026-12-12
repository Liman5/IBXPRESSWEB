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

import { useEffect, useState } from "react";
import Link from "next/link";
import ProductCard from "./ProductCard";
import SellerCard from "./SellerCard";
import MarketplaceBanner from "./MarketplaceBanner";
import { categoryImage, useCategoryTree } from "../../lib/marketplace/categoryImages";
import { useDisplayCurrency } from "../../lib/useDisplayCurrency";
import {
  discountPercent,
  pickCategoryRows,
  pickProducts,
} from "../../lib/pages/sectionProducts";
import { bannerInjections, sectionHasContent } from "../../lib/pages/sectionTypes";
import { HERO_SLOTS } from "../../lib/pages/sectionTypes";

/** Classes de grille STATIQUES (Tailwind ne construit pas une classe dynamique). */
const GRID_COLS = {
  2: "grid-cols-2",
  3: "grid-cols-2 sm:grid-cols-3",
  4: "grid-cols-2 sm:grid-cols-3 xl:grid-cols-4",
  5: "grid-cols-2 sm:grid-cols-3 xl:grid-cols-5",
  6: "grid-cols-2 sm:grid-cols-4 xl:grid-cols-6",
};

function SectionHeader({ title, hint, href, hrefLabel = "Voir tout", icon, right }) {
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
      {/* `right` sert au COMPTE À REBOURS ; sinon on garde le lien « Voir tout ». */}
      {right ??
        (href && (
          <Link
            href={href}
            className="flex-shrink-0 text-xs sm:text-sm text-orange-500 font-semibold hover:underline"
          >
            {hrefLabel}
          </Link>
        ))}
    </div>
  );
}

/**
 * Compte à rebours d'une promotion (« 08 Heure 41 Min 30 Sec »).
 *
 * Il s'affiche UNIQUEMENT si une fin de promotion valide a été enregistrée par
 * l'administration. Passée la date, le décompte disparaît : on n'affiche jamais
 * un faux minuteur pour faire pression sur l'acheteur.
 */
function CountdownTimer({ endsAt }) {
  const [now, setNow] = useState(() => Date.now());

  const target = endsAt ? new Date(endsAt).getTime() : NaN;

  useEffect(() => {
    if (!Number.isFinite(target)) return undefined;
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [target]);

  if (!Number.isFinite(target)) return null;
  const remaining = target - now;
  if (remaining <= 0) return null;

  const totalSeconds = Math.floor(remaining / 1000);
  const pad = (value) => String(value).padStart(2, "0");

  const parts = [
    { value: pad(Math.floor(totalSeconds / 3600)), label: "Heure" },
    { value: pad(Math.floor((totalSeconds % 3600) / 60)), label: "Min" },
    { value: pad(totalSeconds % 60), label: "Sec" },
  ];

  return (
    <div className="flex items-center gap-2 flex-shrink-0" aria-live="off">
      <span aria-hidden="true" className="material-icons text-orange-500 text-base">
        timer
      </span>
      {parts.map((part) => (
        <span key={part.label} className="flex items-baseline gap-1">
          <span className="text-lg sm:text-xl font-extrabold text-orange-500 tabular-nums">
            {part.value}
          </span>
          <span className="text-[10px] sm:text-xs font-semibold text-gray-500">{part.label}</span>
        </span>
      ))}
    </div>
  );
}

/**
 * FICHE PRODUIT CARREE ET COMPACTE, pour la rangée du haut sur mobile.
 *
 * L'image remplit le carré ; seuls le PRIX et un PETIT bouton « Acheter » se
 * posent dessus. On n'utilise donc pas la carte produit complète : elle est bien
 * plus haute que le carrousel (bloc d'informations sous l'image) et déséquilibrait
 * toute la rangée. Le prix affiché est celui du produit réel, dans la devise
 * choisie par l'acheteur (même règle que partout ailleurs dans le site).
 */
function HeroProductTile({ product, onAddToCart }) {
  const { money } = useDisplayCurrency();
  const [imageError, setImageError] = useState(false);

  const image = imageError
    ? "https://placehold.co/300x300/f3f4f6/9ca3af?text=IBXpress"
    : product.images?.[0] || product.image;

  return (
    <div className="relative h-full w-full bg-gray-100">
      <Link href={`/marketplace/product/${product.id}`} className="absolute inset-0 block">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src={image}
          alt={product.name ?? ""}
          loading="lazy"
          onError={() => setImageError(true)}
          className="h-full w-full object-cover"
        />
        {/* Voile : le prix et le bouton restent lisibles sur n'importe quelle photo. */}
        <span
          aria-hidden="true"
          className="absolute inset-x-0 bottom-0 h-1/2 bg-gradient-to-t from-gray-900/90 to-transparent"
        />
      </Link>
      <div className="absolute inset-x-0 bottom-0 p-1.5">
        <p className="text-white text-[11px] font-bold truncate">{money(product.price, product.currency)}</p>
        <button
          type="button"
          onClick={() => onAddToCart?.(product)}
          className="mt-1 w-full rounded-full bg-orange-500 text-white text-[10px] font-bold py-1 hover:bg-orange-600 transition-colors"
        >
          Acheter
        </button>
      </div>
    </div>
  );
}

/**
 * COMPOSITION VEDETTE (« bento ») : une grande bannière à gauche, une moyenne en
 * haut à droite, deux petites en bas à droite — la disposition des grands
 * marketplaces. Chaque case lit un EMPLACEMENT de la régie : l'administration
 * décide donc de ce qui va où, sans toucher au code.
 *
 * Deux règles pour que ce soit toujours propre :
 *   * une case SANS bannière disparaît (jamais de trou) ;
 *   * la hauteur des cases est dérivée d'un seul réglage (« taille d'affichage »),
 *     donc les cases d'une même ligne sont parfaitement alignées.
 *
 * Le CSS est engendré ici (et non en classes Tailwind) parce que les hauteurs sont
 * calculées : sur téléphone le carrousel et la fiche carrée se partagent la
 * largeur ; à partir de 640 px la composition vedette s'applique.
 */
export function HeroBento({
  id,
  cells,
  rowPx,
  rotationMs,
  animation,
  products = [],
  onAddToCart,
  /**
   * "auto" (page réelle) : mobile < 640 px, composition vedette au-delà.
   * "desktop" / "mobile" : force une version — utilisé par l'aperçu de
   * l'administration, dont la colonne est trop étroite pour la requête média.
   */
  layout = "auto",
  /** Afficher (sur téléphone) une fiche produit carrée à côté du carrousel. */
  showProductTile = true,
  /** `false` : ne compte pas d'impression (aperçus de l'administration). */
  track = true,
}) {
  const main = cells.find((cell) => cell.slot === "main");
  const side = cells.find((cell) => cell.slot === "side");
  const smalls = cells.filter((cell) => cell.slot === "smallA" || cell.slot === "smallB");

  // Aucune grande bannière : on empile ce qui existe, en pleine largeur.
  if (!main) {
    return (
      <div className="flex flex-col gap-3 sm:gap-4">
        {cells.map((cell) => (
          <MarketplaceBanner
            key={cell.slot}
            banners={cell.banners}
            maxHeight={rowPx}
            rotationMs={rotationMs}
            animation={animation}
            track={track}
          />
        ))}
      </div>
    );
  }

  // Une seule bannière disponible : elle occupe toute la largeur.
  if (!side && smalls.length === 0) {
    return (
      <MarketplaceBanner
        banners={main.banners}
        maxHeight={rowPx}
        rotationMs={rotationMs}
        animation={animation}
        track={track}
      />
    );
  }

  const row = Math.max(160, Math.round(Number(rowPx) || 300));
  const half = Math.round(row / 2);
  const mobile = Math.round(row * 0.7);
  // La colonne de droite n'a qu'UNE case : elle prend toute la hauteur.
  const sideAlone = !side || smalls.length === 0;

  /**
   * SUR MOBILE : un grand carrousel et une FICHE PRODUIT carrée à côté — la
   * disposition habituelle des marketplaces sur téléphone. On reprend la
   * PREMIÈRE fiche disponible du catalogue de la page (aucun produit inventé).
   *
   * S'il n'y a AUCUN produit à mettre à côté, la rangée se réduit au carrousel
   * pleine largeur : la composition s'ajuste au lieu d'afficher un carré vide.
   */
  const squareProduct = main && showProductTile ? products[0] ?? null : null;

  // Jeton CSS sûr (un identifiant de section peut commencer par un chiffre).
  const scope = `ibxhero${String(id).replace(/[^a-zA-Z0-9]/g, "").slice(0, 24) || "0"}`;

  /* MOBILE (par défaut) : carrousel + carré côte à côte, puis les autres
     bannières empilées pleine largeur. */
  const mobileRules = `
.${scope}>.ibx-top{display:grid;grid-template-columns:minmax(0,1fr) min(40vw,128px);gap:12px;align-items:center}
.${scope}>.ibx-top.ibx-solo{grid-template-columns:minmax(0,1fr)}
.${scope}>.ibx-top>.ibx-main{min-width:0;height:${mobile}px}
.${scope}>.ibx-top>.ibx-square{aspect-ratio:1/1}
.${scope}>.ibx-cell{height:${mobile}px}`;

  /* GRAND ÉCRAN : la composition vedette (2 colonnes pour la grande, une pour la
     moyenne, deux petites en dessous) et le carré produit disparaît. */
  const desktopRules = `
.${scope}{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:16px}
.${scope}>.ibx-top{display:contents}
.${scope}>.ibx-top>.ibx-main{grid-column:span 2;grid-row:span 2;height:${row}px}
.${scope}>.ibx-top>.ibx-square{display:none}
.${scope}>.ibx-side{height:${sideAlone ? row : half}px${sideAlone ? ";grid-row:span 2" : ""}}
.${scope}>.ibx-smalls{${smalls.length > 1 ? "grid-template-columns:repeat(2,minmax(0,1fr));" : ""}height:${half}px}
.${scope}>.ibx-smalls>.ibx-cell{height:100%}`;

  /*
   * `forceDesktop` (aperçu de l'administration) : la colonne du formulaire est
   * étroite, donc la requête média ne s'appliquait pas et l'aperçu montrait la
   * version mobile. On impose alors la mise en page du GRAND ÉCRAN, quel que soit
   * la largeur : l'aperçu montre bien la composition réelle du site.
   */
  const css = layout === "desktop"
    ? `.${scope}{display:flex;flex-direction:column;gap:12px}${desktopRules}`
    : layout === "mobile"
      ? `.${scope}{display:flex;flex-direction:column;gap:12px}${mobileRules}`
      : `.${scope}{display:flex;flex-direction:column;gap:12px}${mobileRules}@media (min-width:640px){${desktopRules}}`;
  // `display:contents` fait disparaître le conteneur mobile : la grille ci-dessus
  // place alors la grande bannière, la moyenne et les deux petites normalement.

  return (
    <>
      <style>{css}</style>
      <div className={scope}>
        {/* Rangée du haut : grand carrousel + (sur mobile) une fiche produit carrée. */}
        <div className={`ibx-top ${squareProduct ? "" : "ibx-solo"}`}>
          <div className="ibx-main">
            <MarketplaceBanner
              banners={main.banners}
              rotationMs={rotationMs}
              animation={animation}
              fill
              track={track}
            />
          </div>
          {squareProduct && (
            <div className="ibx-square overflow-hidden rounded-2xl">
              <HeroProductTile product={squareProduct} onAddToCart={onAddToCart} />
            </div>
          )}
        </div>

        {side && (
          <div className="ibx-cell ibx-side">
            <MarketplaceBanner
              banners={side.banners}
              rotationMs={rotationMs}
              animation={animation}
              fill
              track={track}
            />
          </div>
        )}

        {smalls.length > 0 && (
          <div className="ibx-smalls">
            {smalls.map((cell) => (
              <div key={cell.slot} className="ibx-cell">
                <MarketplaceBanner
                  banners={cell.banners}
                  rotationMs={rotationMs}
                  animation={animation}
                  fill
                  track={track}
                />
              </div>
            ))}
          </div>
        )}
      </div>
    </>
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
          <ProductCard compact product={product} onAddToCart={onAddToCart} />
        </div>
      ))}
    </div>
  );
}

/** Tuiles de catégories : visuel + nom + nombre réel de produits. */
function CategoryTiles({ categories, showImages = true, images = {}, tileStyle = "card" }) {
  const tree = useCategoryTree();
  /* CARTE PHOTO (façon grand marketplace) : grande image carrée, nom lisible
     par-dessus. Repli automatique en pastille si aucune photo n'est disponible. */
  if (tileStyle === "card") {
    return (
      <div className="flex gap-3 sm:gap-4 overflow-x-auto pb-2 scrollbar-none -mx-1 px-1">
        {categories.map((category) => {
          const image = showImages ? categoryImage(category, images?.[category.slug],tree) : null;

          if (!image) {
            return (
              <Link
                key={category.value}
                href={`/category/${category.slug}`}
                className="flex-shrink-0 w-32 sm:w-40 flex flex-col items-center gap-2 group"
              >
                <span className="w-28 h-28 sm:w-36 sm:h-36 rounded-2xl bg-orange-50 text-orange-500 flex items-center justify-center ring-1 ring-orange-100 group-hover:ring-orange-400 transition-all">
                  <span className="material-icons text-3xl" aria-hidden="true">
                    {category.icon ?? "category"}
                  </span>
                </span>
                <span className="text-[11px] sm:text-xs font-semibold text-gray-800 text-center leading-tight line-clamp-2">
                  {category.label}
                </span>
                <span className="text-[10px] text-gray-500 -mt-1">
                  {category.count} produit(s)
                </span>
              </Link>
            );
          }

          return (
            <Link
              key={category.value}
              href={`/category/${category.slug}`}
              className="flex-shrink-0 w-32 sm:w-40 group"
            >
              <span className="relative block w-full aspect-square rounded-2xl overflow-hidden bg-gray-100 ring-1 ring-gray-200 group-hover:ring-orange-400 transition-all">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={image}
                  alt=""
                  loading="lazy"
                  className="absolute inset-0 w-full h-full object-contain p-2 group-hover:scale-105 transition-transform duration-300"
                />
                {/* Voile sombre : le nom reste lisible sur n'importe quelle photo. */}
                <span
                  aria-hidden="true"
                  className="absolute inset-x-0 bottom-0 h-2/3 bg-gradient-to-t from-gray-900/85 via-gray-900/35 to-transparent"
                />
                <span className="absolute inset-x-0 bottom-0 p-2 text-white text-xs sm:text-sm font-bold leading-tight line-clamp-2">
                  {category.label}
                </span>
              </span>
              <span className="block mt-1.5 text-center text-[11px] text-gray-500">
                {category.count} produit(s)
              </span>
            </Link>
          );
        })}
      </div>
    );
  }

  return (
    <div className="flex gap-3 sm:gap-4 overflow-x-auto pb-2 scrollbar-none -mx-1 px-1">
      {categories.map((category) => {
        // Visuel enregistré par l'administration, sinon illustration du catalogue.
        const image = showImages ? categoryImage(category, images?.[category.slug],tree) : null;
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
                  className="w-full h-full object-contain p-2 group-hover:scale-105 transition-transform duration-300"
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
  isDemo = false,
  categoryImages = {},
}) {
  if (!Array.isArray(sections) || sections.length === 0) return null;

  /**
   * Une remise affichée vient TOUJOURS des prix enregistrés. Une section peut
   * contenir, en plus des produits réels, des articles de démonstration
   * (badgés « Démo ») : on regarde donc section par section, et on le dit, plutôt
   * que de faire passer une maquette pour une promotion réelle.
   */
  const discountHint = (percent, items = []) => {
    if (percent <= 0) return null;
    const demo = isDemo || items.some((product) => product?.isDemo);
    return demo
      ? `Jusqu'à -${percent} % (remises de démonstration)`
      : `Jusqu'à -${percent} % — remises réelles des produits`;
  };

  const readBanners = (placement) =>
    typeof bannersAt === "function" ? bannersAt(placement) : [];

  /* Sections réellement affichées, dans l'ordre voulu par l'administration. */
  const visible = sections.filter((section) => section && section.isEnabled !== false);

  /**
   * ESPACEMENT DES BANNIÈRES.
   *
   * Une bannière réglée sur « Entre les produits » avec « N produits avant » est
   * insérée APRÈS les N premiers articles de la section de produits qui la
   * précède : entre deux bannières, il y a donc exactement N produits. La règle
   * vit dans `bannerInjections` (pure, testée) — la même que sur une page
   * catégorie ou boutique.
   */
  const { injections, consumed: consumedBanners } = bannerInjections(visible);
  /** Bannières à insérer DANS une grille, par grille hôte (dans l'ordre de la page). */
  const batchesByHost = new Map(injections.map((entry) => [entry.hostId, entry.list]));

  return (
    <>
      {visible.map((section) => {
        // Déjà affichée À L'INTÉRIEUR de la section de produits précédente.
        if (consumedBanners.has(section.id)) return null;
        const settings = section.settings ?? {};
        const banners = readBanners(settings.placement);

        switch (section.kind) {
          /* ── Composition vedette : 1 grande + 1 moyenne + 2 petites ─────── */
          case "hero": {
            const cells = HERO_SLOTS.map((slot) => ({
              slot,
              // « Aucune » (valeur vide) : la case ne lit rien du tout.
              banners: settings[slot] ? readBanners(settings[slot]) : [],
            })).filter((cell) => cell.banners.length > 0);

            if (cells.length === 0) return null;

            return (
              <HeroBento
                key={section.id}
                id={section.id}
                cells={cells}
                rowPx={settings.maxHeight}
                rotationMs={settings.rotationMs}
                animation={settings.animation}
                products={products}
                onAddToCart={onAddToCart}
                showProductTile={settings.showProductTile !== false}
              />
            );
          }

          /* ── Bannière seule ──────────────────────────────────────────────── */
          case "banner": {
            if (!sectionHasContent(section, { banners })) return null;
            return (
              <MarketplaceBanner
                key={section.id}
                banners={banners}
                maxHeight={settings.maxHeight}
                rotationMs={settings.rotationMs}
                animation={settings.animation}
              />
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
                  hint={discountHint(best, items)}
                  icon="local_offer"
                />
                {banners.length > 0 && (
                  <div className="mb-4">
                    <MarketplaceBanner
                      banners={banners}
                      maxHeight={settings.maxHeight}
                      rotationMs={settings.rotationMs}
                      animation={settings.animation}
                    />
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

          /* ── Promotions avec COMPTE À REBOURS (façon « Today's Deals ») ──── */
          case "deals": {
            const items = pickProducts(section, products, { sponsoredIds });
            if (!sectionHasContent(section, { products: items })) return null;
            const best = items.reduce((max, product) => Math.max(max, discountPercent(product)), 0);

            return (
              <section key={section.id}>
                <SectionHeader
                  title={section.label}
                  hint={discountHint(best, items)}
                  icon="local_fire_department"
                  right={<CountdownTimer endsAt={settings.endsAt} />}
                />
                {settings.layout === "grid" ? (
                  <ProductGrid items={items} columns={settings.columns} onAddToCart={onAddToCart} />
                ) : (
                  <ProductRow items={items} onAddToCart={onAddToCart} />
                )}
              </section>
            );
          }

          /* ── Produits (grille ou rangée) ─────────────────────────────────── */
          case "products": {
            const selected = pickProducts(section, products, { sponsoredIds });
            const items = settings.productSource === "trending"
              ? selected.map((product, index) => ({ ...product, rank: index + 1 }))
              : selected;
            if (!sectionHasContent(section, { products: items })) return null;

            const entry =
              settings.productSource === "category"
                ? categories.find((category) => category.value === settings.category)
                : null;

            /*
             * DÉCOUPE : « N produits avant » + une bannière → la grille
             * s'affiche en plusieurs parties, chaque bannière prenant place
             * après SON nombre d'articles. C'est ce qui ESPACE les bannières :
             * deux bannières ne peuvent plus se retrouver collées.
             */
            const batch = batchesByHost.get(section.id) ?? [];
            const segments = [];
            let cursor = 0;
            for (const injection of batch) {
              segments.push({ type: "products", items: items.slice(cursor, cursor + injection.count) });
              segments.push({ type: "banner", banner: injection.banner });
              cursor += injection.count;
            }
            const rest = items.slice(cursor);

            const draw = (list) =>
              settings.layout === "grid" ? (
                <ProductGrid items={list} columns={settings.columns} onAddToCart={onAddToCart} />
              ) : (
                <ProductRow items={list} onAddToCart={onAddToCart} />
              );

            return (
              <section key={section.id}>
                <SectionHeader
                  title={section.label}
                  hint={
                    settings.productSource === "promo"
                      ? isDemo || items.some((product) => product?.isDemo)
                        ? "Remises de démonstration"
                        : "Uniquement des remises réelles"
                      : settings.productSource === "mixed"
                        ? "Toutes catégories confondues"
                        : null
                  }
                  href={entry ? `/category/${entry.slug}` : null}
                  icon="auto_awesome"
                />

                {segments.map((segment, index) =>
                  segment.type === "banner" ? (
                    <div className="my-4" key={`${segment.banner.id}-${index}`}>
                      <MarketplaceBanner
                        banners={readBanners(segment.banner.settings?.placement)}
                        maxHeight={segment.banner.settings?.maxHeight}
                        rotationMs={segment.banner.settings?.rotationMs}
                        animation={segment.banner.settings?.animation}
                      />
                    </div>
                  ) : segment.items.length > 0 ? (
                    <div key={`${section.id}-part-${index}`}>{draw(segment.items)}</div>
                  ) : null,
                )}

                {rest.length > 0 && draw(rest)}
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
                <CategoryTiles
                  categories={list}
                  showImages={settings.showImages !== false}
                  images={categoryImages}
                  tileStyle={settings.tileStyle}
                />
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

