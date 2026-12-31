/**
 * IBXpress – Catalogue du marketplace : **source de vérité = la base**.
 *
 * Le marketplace affichait `mockMarketplace.js` en dur : un produit publié par un
 * vendeur n'apparaissait donc JAMAIS, quel que soit le client (web ou mobile).
 * Ce module lit désormais `public.products` + `product_media` + `seller_profiles`
 * et renvoie EXACTEMENT la même forme que les données de démonstration, pour que
 * les composants existants (cartes, filtres, fiche produit) restent inchangés.
 *
 * Repli assumé : si la base est injoignable ou ne contient encore aucun produit,
 * le catalogue de démonstration est utilisé et signalé (`source: "demo"`) — on
 * n'affiche jamais de fausses données sans le dire.
 */

import { supabase } from "../supabaseClient";
import { mockProducts, mockSellers } from "../mockMarketplace";
import { indexVariantsByProduct } from "./variantIndex";
import { totalStockOf } from "./stock";
import { isPublicProduct, publicationBlockers, sellerIsPublic } from "./visibility";
import { activeFlash, flashDeadline } from "./commercialCard";
import { resolveProductBadges } from "../badges/resolve";
import { countryName } from "../countryNames";

export const CATALOG_SOURCES = {
  DATABASE: "database",
  DEMO: "demo",
};

const IMAGE_MAX = 10;

function num(value, fallback = 0) {
  const parsed = typeof value === "number" ? value : Number(value);
  return Number.isFinite(parsed) ? parsed : fallback;
}

function optionalNum(value) {
  if (value === null || value === undefined || value === "") return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

/** Regroupe les médias R2 par produit, images puis vidéo. */
export function indexMediaByProduct(mediaRows) {
  const map = new Map();

  for (const row of mediaRows ?? []) {
    const productId = String(row.product_id ?? "");
    if (!productId) continue;
    if (!map.has(productId)) map.set(productId, { images: [], video: null });

    const entry = map.get(productId);
    const url = typeof row.public_url === "string" ? row.public_url : null;
    if (!url) continue;

    if (row.media_type === "video") {
      entry.video = { url, durationSeconds: optionalNum(row.duration_seconds) };
    } else {
      entry.images.push(url);
    }
  }

  for (const entry of map.values()) {
    entry.images = [...new Set(entry.images)].slice(0, IMAGE_MAX);
  }
  return map;
}

/**
 * Regroupe les AVIS par produit : note moyenne (1 décimale) et nombre d'avis.
 *
 * `products.rating` et `seller_profiles.rating` ne sont écrits par aucun code de
 * la plateforme : les seules données réelles sont dans la table `reviews` (dont
 * la lecture est publique). Sans ce calcul, les cartes affichaient « 0.0 » et
 * cinq étoiles vides même quand des avis existaient.
 */
export function indexRatingByProduct(reviewRows) {
  const totals = new Map();

  for (const row of reviewRows ?? []) {
    const productId = String(row.product_id ?? "");
    const value = optionalNum(row.rating);
    if (!productId || value === null || value <= 0) continue;

    const entry = totals.get(productId) ?? { sum: 0, count: 0 };
    entry.sum += value;
    entry.count += 1;
    totals.set(productId, entry);
  }

  const map = new Map();
  for (const [productId, entry] of totals) {
    map.set(productId, {
      rating: Math.round((entry.sum / entry.count) * 10) / 10,
      count: entry.count,
    });
  }
  return map;
}

/** Ligne `products` → forme attendue par l'interface (identique au mock). */
export function mapProductRow(row, media = { images: [], video: null }, variants = []) {
  const price = num(row.price);
  const originalPrice = optionalNum(row.old_price);
  const discount =
    originalPrice && originalPrice > price ? Math.round((1 - price / originalPrice) * 100) : 0;

  // Les médias R2 d'abord (source de vérité), puis les colonnes historiques.
  const legacy = Array.isArray(row.images) ? row.images.filter(Boolean) : [];
  const images = [...new Set([...media.images, ...legacy])].slice(0, IMAGE_MAX);
  const image = media.images[0] ?? row.image_url ?? images[0] ?? "";

  return {
    id: String(row.id),
    name: row.name ?? "",
    title: row.name ?? "",
    price,
    originalPrice,
    /** Devise du prix : FCFA (XOF) depuis la normalisation (migration 63). */
    currency: row.currency ?? "XOF",
    discount,
    rating: num(row.rating),
    reviewCount: num(row.review_count),
    image,
    images: images.length > 0 ? images : image ? [image] : [],
    category: row.category ?? "",
    stock: num(row.stock),
    sellerId: row.seller_id ? String(row.seller_id) : null,
    description: row.description ?? "",
    highlights: [],
    tags: Array.isArray(row.tags) ? row.tags : [],
    sold: num(row.sold),
    // Champs facultatifs ajoutés par la migration 38 (absents = valeurs sûres).
    sku: row.sku ?? null,
    subcategory: row.subcategory ?? null,
    deliveryDays: optionalNum(row.delivery_days) ?? 5,
    isSponsored: row.is_sponsored === true && row.is_active === true,
    sponsoredUntil: row.sponsored_until ?? null,
    freeShipping: row.free_shipping === true,
    shippingCost: num(row.shipping_cost),
    videoUrl: media.video?.url ?? row.video_url ?? null,
    videoDurationSeconds: media.video?.durationSeconds ?? optionalNum(row.video_duration_seconds),
    carouselAutoplay: row.carousel_autoplay !== false,
    variants: Array.isArray(variants) ? variants : [],
    /**
     * Stock total : règle UNIQUE partagée avec le mobile (voir `./stock.js`).
     * Somme des variantes si le vendeur ventile son stock, sinon stock produit.
     */
    totalStock: totalStockOf(num(row.stock), variants),
    attributes: row.attributes && typeof row.attributes === "object" ? row.attributes : {},
    isActive: row.is_active !== false,
    createdAt: row.created_at ?? null,
  };
}

/** Ligne `seller_profiles` → forme attendue par l'interface (identique au mock).
 *
 * `stats` porte les valeurs RÉELLES calculées depuis les produits et les avis
 * (`total_sales` et `rating` de la table ne sont écrits par aucun code).
 */
export function mapSellerRow(row, productCount = 0, stats = {}) {
  const applicationStatus = row.application_status ?? null;
  const isBanned = row.is_banned === true;

  return {
    id: String(row.id),
    name: row.shop_name ?? "Boutique IBXpress",
    logo: row.logo_url ?? "",
    banner: row.banner_url ?? "",
    verified: row.is_verified === true,
    sales: stats.sales ?? num(row.total_sales),
    rating: stats.rating ?? num(row.rating),
    reviewCount: stats.reviewCount ?? 0,
    followers: 0,
    description: row.description ?? "",
    isLive: row.is_live === true,
    liveUrl: row.live_url ?? "",
    joinedDate: row.created_at ?? "",
    productCount,
    country: row.country ?? "",
    responseTime: row.response_time ?? "",
    /* Statut d'approbation : une boutique refusée / bannie n'est plus publique. */
    applicationStatus,
    isBanned,
    publiclyVisible: sellerIsPublic({ applicationStatus, isBanned }),
  };
}

/**
 * Fusionne la VITRINE (`seller_shop_settings`, définie dans « Ma boutique ») dans
 * le profil vendeur affiché.
 *
 * C'est ce qui manquait : le profil lisait uniquement `seller_profiles`, donc le
 * logo, la bannière, le slogan, le thème, la localisation, les photos, les
 * moyens de paiement et l'état « en direct » saisis par le vendeur n'apparaissaient
 * jamais côté acheteur. La vitrine a priorité sur les colonnes historiques.
 */
export function applyShopSettings(seller, shop) {
  if (!seller) return seller;
  if (!shop) return seller;

  const photos = Array.isArray(shop.shop_photos) ? shop.shop_photos.filter(Boolean) : [];

  return {
    ...seller,
    featuredIds: Array.isArray(shop.featured_ids) ? shop.featured_ids.map(String) : [],
    logo: shop.logo_url || seller.logo,
    banner: shop.banner_url || seller.banner,
    tagline: shop.tagline ?? "",
    theme: shop.theme ?? "orange",
    location: shop.location ?? "",
    locationUrl: shop.location_url ?? "",
    tiktokUrl: shop.tiktok_url ?? "",
    shopPhotos: photos,
    payments: shop.payments && typeof shop.payments === "object" ? shop.payments : {},
    isLive: shop.is_live === true || seller.isLive,
    // Le badge « Vérifié » reste celui de la plateforme : jamais déduit de la vitrine.
    verified: seller.verified,
    responseTime: shop.response_time || seller.responseTime,
    delivery: {
      minDays: shop.delivery_min_days ?? null,
      maxDays: shop.delivery_max_days ?? null,
      zones: shop.delivery_zones ?? "",
      freeAbove: shop.free_delivery_above ?? null,
    },
    isPaused: shop.is_paused === true,
    isOnHoliday: shop.is_on_holiday === true,
    countryCode: shop.country_code ?? "TG",
    countryName: countryName(shop.country ?? seller.country),
  };
}

/**
 * Lit le catalogue RÉEL. Les produits inactifs ne sont pas exposés : c'est le
 * statut `is_active` qui décide de la publication dans le marketplace.
 */
export async function fetchCatalogFromDatabase(onlyIds) {
  if (!supabase) {
    return { products: [], sellers: [], source: CATALOG_SOURCES.DEMO, error: "configuration" };
  }

  try {
    let sourceQuery = supabase
      .from("products")
      .select("*")
      .eq("is_active", true)
      .order("created_at", { ascending: false });

    if(Array.isArray(onlyIds))sourceQuery=sourceQuery.in("id",onlyIds.slice(0,24));
    const productsRes=await sourceQuery;
    if (productsRes.error) {
      return {
        products: [],
        sellers: [],
        source: CATALOG_SOURCES.DEMO,
        error: productsRes.error.message,
      };
    }

    const rows = productsRes.data ?? [];
    if (rows.length === 0) {
      // Base vide : on n'invente rien, on l'indique.
      return { products: [], sellers: [], source: CATALOG_SOURCES.DEMO, error: null };
    }

    const productIds = rows.map((row) => String(row.id));
    const sellerIds = [...new Set(rows.map((row) => String(row.seller_id)).filter(Boolean))];

    const [mediaRes, sellersRes, variantsRes, badgesRes, promosRes, shopsRes, reviewsRes] = await Promise.all([
      supabase
        .from("product_media")
        .select("*")
        .in("product_id", productIds)
        .order("position", { ascending: true }),
      sellerIds.length > 0
        ? supabase.from("seller_profiles").select("*").in("id", sellerIds)
        : Promise.resolve({ data: [], error: null }),
      supabase
        .from("product_variants")
        .select("*")
        .in("product_id", productIds)
        .order("position", { ascending: true }),
      // Bandeaux : lecture publique (ils sont destinés aux acheteurs).
      supabase.from("product_badges").select("*").in("seller_id", sellerIds),
      // Promotions actives : elles alimentent les bandeaux automatiques.
      supabase.from("seller_promos").select("*").neq("promo_type","coupon").in("seller_id", sellerIds),
      // VITRINE du vendeur (logo, bannière, slogan, thème… définis dans
      // « Ma boutique »). Sans elle, le profil affiché était vide/incomplet.
      supabase.from("seller_shop_settings").select("*").in("seller_id", sellerIds),
      // AVIS des acheteurs : la SEULE source réelle de notation (lecture
      // publique). `products.rating` n'est jamais mis à jour par la plateforme.
      supabase.from("reviews").select("product_id, rating").in("product_id", productIds),
    ]);

    // Médias, vendeurs et variantes sont facultatifs : une table absente ne doit
    // pas faire disparaître les produits.
    const mediaRows = mediaRes?.error ? [] : mediaRes?.data ?? [];
    const sellerRows = sellersRes?.error ? [] : sellersRes?.data ?? [];
    const variantRows = variantsRes?.error ? [] : variantsRes?.data ?? [];
    const badgeRows = badgesRes?.error ? [] : badgesRes?.data ?? [];
    const promoRows = promosRes?.error ? [] : promosRes?.data ?? [];
    const shopRows = shopsRes?.error ? [] : shopsRes?.data ?? [];
    const reviewRows = reviewsRes?.error ? [] : reviewsRes?.data ?? [];

    const mediaByProduct = indexMediaByProduct(mediaRows);
    const variantsByProduct = indexVariantsByProduct(variantRows);
    const ratingByProduct = indexRatingByProduct(reviewRows);
    const countBySeller = new Map();
    for (const row of rows) {
      const key = String(row.seller_id);
      countBySeller.set(key, (countBySeller.get(key) ?? 0) + 1);
    }

    // Ventes (unités) et note par VENDEUR : mêmes données réelles que le mobile
    // (`products.sold` + moyenne des avis de ses produits).
    const salesBySeller = new Map();
    const ratingSumBySeller = new Map();
    for (const row of rows) {
      const key = String(row.seller_id);
      salesBySeller.set(key, (salesBySeller.get(key) ?? 0) + num(row.sold));

      const aggregate = ratingByProduct.get(String(row.id));
      if (!aggregate) continue;

      const entry = ratingSumBySeller.get(key) ?? { sum: 0, count: 0 };
      entry.sum += aggregate.rating * aggregate.count;
      entry.count += aggregate.count;
      ratingSumBySeller.set(key, entry);
    }

    const mappedSellers = sellerRows.map((row) => {
      const sellerId = String(row.id);
      const ratingEntry = ratingSumBySeller.get(sellerId);
      return applyShopSettings(
        mapSellerRow(row, countBySeller.get(sellerId) ?? 0, {
          // Ventes (unités) et note RÉELLES : mêmes données que le mobile.
          sales: salesBySeller.get(sellerId) ?? 0,
          rating: ratingEntry
            ? Math.round((ratingEntry.sum / ratingEntry.count) * 10) / 10
            : 0,
          reviewCount: ratingEntry ? ratingEntry.count : 0,
        }),
        shopRows.find((shop) => String(shop.seller_id) === sellerId) ?? null,
      );
    });

    const sellerById = new Map(mappedSellers.map((seller) => [seller.id, seller]));

    const mappedProducts = rows.map((row) => {
      const mapped = mapProductRow(
        row,
        mediaByProduct.get(String(row.id)) ?? { images: [], video: null },
        variantsByProduct.get(String(row.id)) ?? [],
      );

      // Bandeaux : automatiques (promo, livraison offerte, stock faible,
      // nouveauté) puis choix du vendeur. Même logique que le mobile.
      const sellerId = String(row.seller_id);
      const settings = badgeRows
        .filter((badge) => String(badge.seller_id) === sellerId)
        .map((badge) => ({
          presetId: String(badge.preset_id),
          scope: badge.scope === "product" ? "product" : "all",
          productId: badge.product_id ? String(badge.product_id) : null,
          customText: badge.custom_text ?? null,
          emoji: badge.emoji,
          animation: badge.animation ?? null,
          enabled: badge.enabled !== false,
        }));

      const promo = promoRows.find(
        (item) =>
          String(item.seller_id) === sellerId &&
          activeFlash(item) &&
          (Array.isArray(item.product_ids) && item.product_ids.length > 0
            ? item.product_ids.map(String).includes(String(row.id))
            : true),
      );

      return {
        ...mapped,
        // Note moyenne et nombre d'avis RÉELS : calculés depuis `reviews`
        // (la colonne `products.rating` n'est alimentée par personne).
        rating: ratingByProduct.get(String(row.id))?.rating ?? 0,
        reviewCount: ratingByProduct.get(String(row.id))?.count ?? 0,
        featured: sellerById.get(sellerId)?.featuredIds?.includes(mapped.id) ?? false,
        flashDiscount: Number(promo?.discount) || 0,
        flashEnd: flashDeadline(promo?.end_date),
        badges: resolveProductBadges({
          product: {
            id: String(row.id),
            stock: mapped.totalStock,
            freeShipping: mapped.freeShipping,
            createdAt: mapped.createdAt,
          },
          promo: promo
            ? { discount: Number(promo.discount) || 0, endDate: promo.end_date ?? null }
            : null,
          settings,
        }),
      };
    });

    /*
     * RÈGLE DE VISIBILITÉ PUBLIQUE — APPLIQUÉE ICI, UNE SEULE FOIS.
     *
     * Tout ce qui est public côté web lit ce catalogue (accueil, catégories,
     * recherche, ventes flash, produits similaires, fiche produit, carrousels,
     * page boutique) : filtrer à cet endroit suffit donc pour TOUS ces écrans.
     *
     *   * produit sans image        → masqué ;
     *   * vendeur refusé / banni    → produit masqué ET boutique retirée ;
     *   * rupture de stock          → masqué.
     *
     * Voir `./visibility.js` (et son miroir mobile).
     */
    const publicSellers = mappedSellers.filter((seller) => seller.publiclyVisible);
    const publicProducts = mappedProducts.filter((product) =>
      isPublicProduct(product, sellerById.get(product.sellerId) ?? null),
    );

    return {
      products: publicProducts,
      sellers: publicSellers,
      source: CATALOG_SOURCES.DATABASE,
      error: null,
    };
  } catch (error) {
    return {
      products: [],
      sellers: [],
      source: CATALOG_SOURCES.DEMO,
      error: error instanceof Error ? error.message : "catalogue indisponible",
    };
  }
}

/**
 * Lecture d'UN produit par son identifiant, MÊME s'il n'est plus public.
 *
 * Sert aux liens directs (ancien lien, commande, favori) : la fiche s'affiche au
 * lieu de renvoyer « Produit introuvable », avec `publiclyVisible: false` et la
 * liste des motifs (`blockers`). Les règles restent celles de `./visibility.js`.
 *
 * `null` = produit réellement absent ou retiré de la vente (`is_active = false`).
 */
export async function fetchCatalogProductById(productId) {
  if (!supabase || !productId) return null;

  const { data: row, error } = await supabase
    .from("products")
    .select("*")
    .eq("id", String(productId))
    .maybeSingle();

  if (error || !row) return null;
  if (row.is_active === false) return null;

  const sellerId = row.seller_id ? String(row.seller_id) : "";

  const [mediaRes, variantsRes, sellerRes, shopRes, reviewsRes] = await Promise.all([
    supabase
      .from("product_media")
      .select("*")
      .eq("product_id", String(row.id))
      .order("position", { ascending: true }),
    supabase
      .from("product_variants")
      .select("*")
      .eq("product_id", String(row.id))
      .order("position", { ascending: true }),
    sellerId
      ? supabase.from("seller_profiles").select("*").eq("id", sellerId).maybeSingle()
      : Promise.resolve({ data: null, error: null }),
    sellerId
      ? supabase.from("seller_shop_settings").select("*").eq("seller_id", sellerId).maybeSingle()
      : Promise.resolve({ data: null, error: null }),
    supabase.from("reviews").select("rating").eq("product_id", String(row.id)),
  ]);

  const media = indexMediaByProduct(mediaRes?.error ? [] : (mediaRes?.data ?? [])).get(
    String(row.id),
  ) ?? { images: [], video: null };
  const variants = indexVariantsByProduct(variantsRes?.error ? [] : (variantsRes?.data ?? [])).get(
    String(row.id),
  ) ?? [];

  const product = mapProductRow(row, media, variants);
  const ratingRows = (reviewsRes?.error ? [] : (reviewsRes?.data ?? []))
    .map((item) => Number(item.rating))
    .filter((value) => Number.isFinite(value) && value > 0);
  product.rating =
    ratingRows.length > 0
      ? Math.round((ratingRows.reduce((sum, value) => sum + value, 0) / ratingRows.length) * 10) / 10
      : 0;
  product.reviewCount = ratingRows.length;

  const sellerRow = sellerRes?.error ? null : sellerRes?.data;
  const seller = sellerRow
    ? applyShopSettings(
        mapSellerRow(sellerRow, 0, {
          rating: product.rating,
          reviewCount: product.reviewCount,
        }),
        shopRes?.error ? null : shopRes?.data,
      )
    : null;

  const blockers = publicationBlockers(product, seller);

  return {
    product,
    seller,
    publiclyVisible: blockers.length === 0,
    blockers,
  };
}

/** Repli : catalogue de démonstration (jamais présenté comme réel). */
export function demoCatalog() {
  return {
    products: mockProducts.map(product => ({ ...product, isDemo: true })),
    sellers: mockSellers,
    source: CATALOG_SOURCES.DEMO,
    error: null,
  };
}

/**
 * Résolution d'un vendeur : les boutiques réelles d'abord, puis la démonstration.
 * Évite de dupliquer la logique dans chaque carte produit.
 */
export function resolveSeller(sellers, sellerId, fallbackList = mockSellers) {
  if (!sellerId) return null;
  return (
    (sellers ?? []).find((seller) => seller.id === sellerId) ??
    (fallbackList ?? []).find((seller) => seller.id === sellerId) ??
    null
  );
}

