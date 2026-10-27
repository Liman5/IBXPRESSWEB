"use client";

import { useParams } from "next/navigation";
import Link from "next/link";
import { useMarketplaceCatalog } from "../../../lib/products/useMarketplaceCatalog";
import StarRating from "../../../components/marketplace/StarRating";
import SkeletonCard from "../../../components/marketplace/SkeletonCard";
import ProductCard from "../../../components/marketplace/ProductCard";
import EmptyState from "../../../components/marketplace/EmptyState";
import SellerActions from "../../../components/marketplace/SellerActions";
import PaymentBadges from "../../../components/marketplace/PaymentBadges";
import ShopGallery from "../../../components/marketplace/ShopGallery";
import HomeSections from "../../../components/marketplace/HomeSections";
import { useMarketplaceBanners } from "../../../lib/products/useMarketplaceBanners";
import { usePageSections } from "../../../lib/pages/usePageSections";

/** Thème choisi par le vendeur dans « Ma boutique » → dégradé du bandeau. */
const THEME_GRADIENTS = {
  orange: "from-orange-400 via-orange-500 to-amber-500",
  blue: "from-blue-400 via-blue-500 to-indigo-500",
  green: "from-emerald-400 via-emerald-500 to-teal-500",
  purple: "from-purple-400 via-purple-500 to-fuchsia-500",
  rose: "from-rose-400 via-rose-500 to-pink-500",
  amber: "from-amber-400 via-amber-500 to-orange-500",
};

const PAYMENT_LABELS = {
  cash: "Espèces",
  mobile_money: "Mobile Money",
  flooz: "Flooz",
  moov: "Moov Money",
  tmoney: "T-Money",
  card: "Carte bancaire",
  bank_transfer: "Virement",
  tiktok: "TikTok Shop",
};

function initialsOf(name) {
  if (!name) return "IB";
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0].toUpperCase())
    .join("");
}

export default function VendorProfilePage() {
  const { id } = useParams();
  // SOURCE DE VÉRITÉ : la base (mêmes données que le marketplace et le mobile),
  // vitrine du vendeur incluse (logo, bannière, slogan, thème, localisation…).
  const { products: catalogProducts, sellerOf, loading: catalogLoading } = useMarketplaceCatalog();
  const seller = sellerOf(id) ?? null;
  const products = (catalogProducts ?? []).filter((p) => p.sellerId === id);

  /* ── Emplacements publicitaires de la BOUTIQUE ───────────────────────────────
     L'administration peut placer une bannière au-dessus des produits de cette
     boutique, ou une promotion de ses articles. Composition lue en base
     (`page_sections`, page « shop »), avec ciblage possible sur ce vendeur
     précis (`id`) et repli automatique sur la composition commune. ── */
  const bannerState = useMarketplaceBanners();
  const pageSections = usePageSections("shop", id ?? "");
  const shopSectionsBefore = pageSections.sections.filter((s) => s.settings?.slot !== "after");
  const shopSectionsAfter = pageSections.sections.filter((s) => s.settings?.slot === "after");

  // Catalogue en cours de lecture : on patiente au lieu d'annoncer une boutique
  // introuvable alors que la vitrine arrive juste après.
  if (!seller && catalogLoading) {
    return (
      <div className="space-y-6" aria-busy="true" aria-live="polite">
        {/* Squelette de la boutique : mêmes formes que le contenu final (bannière,
            identité, grille de produits), sans aucun faux contenu. Une roue qui
            tourne sur une page vide n'était ni claire ni soignée. */}
        <div className="bg-white rounded-2xl border border-gray-100 shadow-sm overflow-hidden">
          <div className="h-32 bg-gray-100 animate-pulse" />
          <div className="px-5 pb-5 -mt-10 flex items-end gap-4">
            <div className="w-20 h-20 rounded-2xl bg-gray-200 border-4 border-white animate-pulse" />
            <div className="flex-1 space-y-2 pb-1">
              <div className="h-4 w-1/3 bg-gray-100 rounded animate-pulse" />
              <div className="h-3 w-1/2 bg-gray-100 rounded animate-pulse" />
            </div>
          </div>
        </div>

        <p className="text-sm text-gray-400">Chargement de la boutique…</p>

        <div className="grid grid-cols-2 sm:grid-cols-3 xl:grid-cols-4 gap-3">
          {Array.from({ length: 8 }).map((_unused, index) => (
            <SkeletonCard key={`skeleton-${index}`} />
          ))}
        </div>
      </div>
    );
  }

  if (!seller) {
    return (
      <EmptyState
        icon="storefront"
        title="Boutique introuvable"
        description="Cette boutique n'existe pas ou n'est plus disponible."
        actionLabel="Voir les vendeurs"
        href="/dashboard/vendors"
      />
    );
  }

  const theme = THEME_GRADIENTS[seller.theme] ?? THEME_GRADIENTS.orange;
  const payments = Object.entries(seller.payments ?? {})
    .filter(([, enabled]) => enabled === true)
    .map(([key]) => PAYMENT_LABELS[key] ?? key);

  return (
    <div className="space-y-8">

      {/* ── Bandeau + identité de la boutique ── */}
      <section className="bg-white rounded-2xl border border-gray-100 shadow-sm overflow-hidden">
        <div className={`h-32 relative bg-gradient-to-r ${theme}`}>
          {/* Bannière réellement téléversée par le vendeur (R2). */}
          {seller.banner && (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={seller.banner}
              alt={seller.name}
              className="w-full h-full object-cover"
              onError={(event) => {
                event.currentTarget.style.display = "none";
              }}
            />
          )}
          {seller.isLive && (
            <div className="absolute top-3 right-3 flex items-center gap-1.5 bg-red-600 text-white text-xs font-bold px-3 py-1.5 rounded-full shadow-lg">
              <span className="w-2 h-2 rounded-full bg-white animate-pulse" />
              EN DIRECT
            </div>
          )}
          {seller.isOnHoliday && (
            <div className="absolute top-3 left-3 bg-amber-500 text-white text-xs font-bold px-3 py-1.5 rounded-full shadow-lg">
              En congés
            </div>
          )}
          {seller.isPaused && (
            <div className="absolute top-3 left-3 bg-gray-800 text-white text-xs font-bold px-3 py-1.5 rounded-full shadow-lg">
              Boutique en pause
            </div>
          )}
        </div>

        {/* Identité de la boutique — `relative z-10` : sans cela la bannière
            (positionnée) recouvrait le haut du logo. */}
        <div className="px-5 pb-5 relative z-10">
          <div className="flex items-end justify-between -mt-10 mb-4 gap-3 flex-wrap">
            {/* Logo réel dans un conteneur relatif : le badge « vérifié » vient se
                poser en bas à droite, exactement comme sur la vitrine d'origine. */}
            <div className="relative">
              {seller.logo ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={seller.logo}
                  alt={seller.name}
                  className="w-20 h-20 rounded-2xl object-cover border-4 border-white shadow-md bg-white"
                  onError={(event) => {
                    event.currentTarget.style.display = "none";
                  }}
                />
              ) : (
                <span className="w-20 h-20 rounded-2xl border-4 border-white shadow-md bg-orange-100 text-orange-700 font-extrabold text-2xl flex items-center justify-center">
                  {initialsOf(seller.name)}
                </span>
              )}
              {seller.verified && (
                <span
                  className="absolute -bottom-1 -right-1 bg-blue-500 rounded-full w-6 h-6 flex items-center justify-center shadow-md"
                  title="Vendeur vérifié"
                >
                  <span aria-hidden="true" className="material-icons text-white text-[15px]">
                    verified
                  </span>
                </span>
              )}
            </div>

            <div className="flex gap-2 flex-wrap">
              {seller.tiktokUrl && (
                <a
                  href={seller.tiktokUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="flex items-center gap-1.5 text-sm font-bold bg-red-600 text-white px-4 py-2 rounded-xl hover:bg-red-700 transition-colors"
                >
                  <span aria-hidden="true" className="material-icons text-base">live_tv</span>
                  Voir le direct
                </a>
              )}
              {seller.locationUrl && (
                <a
                  href={seller.locationUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="flex items-center gap-1.5 text-sm font-semibold bg-white text-gray-700 border border-gray-200 px-4 py-2 rounded-xl hover:border-orange-300"
                >
                  <span aria-hidden="true" className="material-icons text-base">place</span>
                  Localisation
                </a>
              )}
            </div>
          </div>

          <div className="flex items-center gap-2 flex-wrap mb-1">
            <h1 className="text-xl font-extrabold text-gray-900">{seller.name}</h1>
            {seller.verified && (
              <span className="text-[11px] font-bold text-blue-600 bg-blue-50 px-2 py-0.5 rounded-full">
                Vendeur vérifié
              </span>
            )}
            {seller.countryName && (
              <span className="text-[11px] font-semibold text-gray-500 bg-gray-100 px-2 py-0.5 rounded-full">
                {seller.countryName}
              </span>
            )}
          </div>

          {/* Slogan et localisation définis par le vendeur. */}
          {seller.tagline && <p className="text-sm text-gray-600 font-medium">{seller.tagline}</p>}
          {seller.location && (
            <p className="text-xs text-gray-400 flex items-center gap-1 mt-0.5">
              <span aria-hidden="true" className="material-icons text-[14px]">place</span>
              {seller.location}
            </p>
          )}

          {seller.rating > 0 && (
            <div className="mt-2">
              <StarRating rating={seller.rating} size="sm" />
            </div>
          )}

          {seller.description && (
            <p className="text-sm text-gray-500 mt-3 leading-relaxed max-w-2xl">{seller.description}</p>
          )}

          {/* S'abonner / noter : tables réelles (migration 41). */}
          <div className="mt-4 pt-4 border-t border-gray-100">
            <SellerActions sellerId={seller.id} />
          </div>

          <div className="flex flex-wrap gap-4 mt-4 pt-4 border-t border-gray-100">
            {[
              { icon: "sell", label: "Ventes", value: seller.sales.toLocaleString("fr-FR") },
              { icon: "inventory_2", label: "Produits", value: seller.productCount },
              seller.responseTime
                ? { icon: "schedule", label: "Réponse", value: seller.responseTime }
                : null,
              seller.joinedDate
                ? {
                    icon: "calendar_month",
                    label: "Membre depuis",
                    value: new Date(seller.joinedDate).toLocaleDateString("fr-FR", {
                      month: "long",
                      year: "numeric",
                    }),
                  }
                : null,
            ]
              .filter(Boolean)
              .map(({ icon, label, value }) => (
                <div key={label} className="text-center min-w-[80px]">
                  <span aria-hidden="true" className="material-icons text-orange-400 text-base">{icon}</span>
                  <p className="text-base font-bold text-gray-900 leading-tight">{value}</p>
                  <p className="text-[11px] text-gray-400">{label}</p>
                </div>
              ))}
          </div>
        </div>
      </section>

      {/* ── Photos de la boutique : cliquables (visionneuse plein écran) ── */}
      {Array.isArray(seller.shopPhotos) && seller.shopPhotos.length > 0 && (
        <section>
          <h2 className="text-base font-bold text-gray-900 mb-3 flex items-center gap-2">
            <span aria-hidden="true" className="material-icons text-orange-500">photo_library</span>
            La boutique en images
            <span className="text-xs font-normal text-gray-400">
              (cliquez pour agrandir)
            </span>
          </h2>
          <ShopGallery photos={seller.shopPhotos} shopName={seller.name} />
        </section>
      )}

      {/* ── Livraison et paiement réellement configurés par le vendeur ── */}
      {(payments.length > 0 || seller.delivery?.zones || seller.delivery?.minDays) && (
        <section className="bg-white rounded-2xl border border-gray-100 shadow-sm p-5 grid sm:grid-cols-2 gap-5">
          <div>
            <h2 className="text-sm font-bold text-gray-500 uppercase tracking-wider mb-3 flex items-center gap-2">
              <span aria-hidden="true" className="material-icons text-orange-500 text-base">local_shipping</span>
              Livraison annoncée
            </h2>
            <ul className="text-sm text-gray-700 space-y-1">
              {seller.delivery?.minDays ? (
                <li>
                  Délai : <strong>{seller.delivery.minDays}</strong>
                  {seller.delivery.maxDays ? ` à ${seller.delivery.maxDays}` : ""} jour(s)
                </li>
              ) : (
                <li className="text-gray-400">Délai non précisé par le vendeur.</li>
              )}
              {seller.delivery?.zones && <li>Zones : {seller.delivery.zones}</li>}
              {seller.delivery?.freeAbove ? (
                <li>
                  Livraison offerte à partir de{" "}
                  {Number(seller.delivery.freeAbove).toLocaleString("fr-FR")}
                </li>
              ) : null}
            </ul>
          </div>

          <div>
            <h2 className="text-sm font-bold text-gray-500 uppercase tracking-wider mb-2 flex items-center gap-2">
              <span aria-hidden="true" className="material-icons text-orange-500 text-base">payments</span>
              Moyens de paiement acceptés
            </h2>
            {/* Compact : la zone reste petite même quand le vendeur en ajoute d'autres. */}
            <PaymentBadges
              payments={seller.payments}
              emptyLabel="Non précisé par le vendeur."
            />
          </div>
        </section>
      )}

      {/* ── Produits réellement publiés ── */}
      <section>
        {shopSectionsBefore.length > 0 && (
          <HomeSections
            sections={shopSectionsBefore}
            bannersAt={bannerState.bannersAt}
            products={products}
            sellers={[seller].filter(Boolean)}
            categories={[]}
            sponsoredIds={bannerState.sponsoredProductIds}
            isDemo={false}
            categoryImages={pageSections.categoryImages}
          />
        )}

        <div className="flex items-center justify-between mb-4">
          <h2 className="text-base font-bold text-gray-900 flex items-center gap-2">
            <span aria-hidden="true" className="material-icons text-orange-500">inventory_2</span>
            Produits ({products.length})
          </h2>
          <Link href="/dashboard" className="text-sm text-orange-500 font-semibold hover:underline">
            Tout le marketplace →
          </Link>
        </div>

        {catalogLoading && products.length === 0 ? (
          /* Catalogue en cours de lecture : cartes fantômes, jamais de démo. */
          <div className="grid grid-cols-2 sm:grid-cols-3 xl:grid-cols-4 gap-3 sm:gap-4">
            {Array.from({ length: 4 }).map((_unused, index) => (
              <SkeletonCard key={`skeleton-${index}`} />
            ))}
          </div>
        ) : products.length === 0 ? (
          <EmptyState
            icon="inventory_2"
            title="Aucun produit"
            description="Ce vendeur n’a pas encore publié de produit."
          />
        ) : (
          <div className="grid grid-cols-2 sm:grid-cols-3 xl:grid-cols-4 gap-3 sm:gap-4">
            {products.map((p) => (
              <ProductCard key={p.id} product={p} />
            ))}
          </div>
        )}
      </section>

      {/* ── Emplacements publicitaires placés APRÈS les produits ── */}
      {shopSectionsAfter.length > 0 && (
        <HomeSections
          sections={shopSectionsAfter}
          bannersAt={bannerState.bannersAt}
          products={products}
          sellers={[seller].filter(Boolean)}
          categories={[]}
          sponsoredIds={bannerState.sponsoredProductIds}
          isDemo={false}
          categoryImages={pageSections.categoryImages}
        />
      )}
    </div>
  );
}
