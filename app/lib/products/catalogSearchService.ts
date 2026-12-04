/**
 * IBXpress – Recherche dans le catalogue RÉEL (SERVEUR UNIQUEMENT).
 *
 * C'est la SEULE source de produits pour la recherche IA : le modèle ne fournit
 * que des filtres (voir `searchFilters.ts`), les produits sortent d'ici.
 *
 * Règles :
 *   * seuls les produits `is_active = true` sont exposés ;
 *   * un vendeur banni ou refusé ne publie rien (mêmes règles que le reste de la
 *     plateforme) ;
 *   * la correspondance par mots-clés est revérifiée EN MÉMOIRE (`rankProducts`) :
 *     un `ILIKE` large ne garantit pas que TOUS les mots demandés sont présents.
 */

import { rankProducts, type CatalogSearchFilters } from "./searchFilters";
import { isPublicProduct } from "./visibility";

export interface CatalogProductView {
  id: string;
  name: string;
  price: number;
  oldPrice: number | null;
  currency: string;
  imageUrl: string | null;
  category: string;
  stock: number;
  rating: number;
  sold: number;
  sellerId: string;
  shopName: string | null;
}

export interface CatalogSearchResult {
  products: CatalogProductView[];
  /** Nombre de produits réellement examinés (après filtrage vendeur). */
  examined: number;
  /** `true` quand la lecture a été bornée : d'autres produits existent peut-être. */
  truncated: boolean;
  /** Motif lisible si la recherche n'a pas pu aboutir (jamais des exemples). */
  reason: string;
}

export interface CatalogServiceClient {
  from: (table: string) => any;
  /** Fonction SQL (recherche par similarite) : son absence est un cas normal. */
  rpc?: (fn: string, params?: Record<string, unknown>) => any;
}

/** Nombre maximal de lignes rapatriées avant le tri définitif en mémoire. */
const SCAN_LIMIT = 300;

function num(value: unknown, fallback = 0): number {
  const parsed = typeof value === "number" ? value : Number(value);
  return Number.isFinite(parsed) ? parsed : fallback;
}

function text(value: unknown): string {
  return typeof value === "string" ? value : "";
}

/** Mot-clé rendu sûr pour un motif `ILIKE` (aucun caractère de syntaxe). */
function likeSafe(keyword: string): string {
  return keyword.replace(/[%_(),.\\"']/g, " ").trim().slice(0, 40);
}

type ScoredRow = CatalogProductView & { description: string };

/**
 * Lit les produits correspondant aux filtres.
 *
 * Aucune donnée inventée : si la table est absente ou la lecture refusée, la
 * fonction renvoie `[]` AVEC le motif — jamais des produits de démonstration.
 */
export async function searchCatalogProducts(
  supabase: CatalogServiceClient,
  filters: CatalogSearchFilters,
): Promise<CatalogSearchResult> {
  let query = supabase
    .from("products")
    .select("id, seller_id, name, description, price, old_price, image_url, images, category, stock, sold, rating, is_active")
    .eq("is_active", true);

  if (filters.category) query = query.eq("category", filters.category);
  if (filters.maxPrice !== null) query = query.lte("price", filters.maxPrice);
  if (filters.minPrice !== null) query = query.gte("price", filters.minPrice);
  if (filters.inStockOnly) query = query.gt("stock", 0);

  const terms = filters.keywords.map(likeSafe).filter((term) => term.length > 0);
  if (terms.length > 0) {
    const orParts: string[] = [];
    for (const term of terms) {
      orParts.push(`name.ilike.%${term}%`);
      orParts.push(`description.ilike.%${term}%`);
      orParts.push(`category.ilike.%${term}%`);
    }
    query = query.or(orParts.join(","));
  }

  const ascending = filters.sort === "prix_croissant";
  const column =
    filters.sort === "pertinence" || filters.sort === "recent" ? "created_at" : "price";
  const { data, error } = await query.order(column, { ascending }).limit(SCAN_LIMIT);

  if (error) {
    console.warn(`[products] recherche catalogue impossible : ${error.message ?? "erreur"}`);
    return {
      products: [],
      examined: 0,
      truncated: false,
      reason: "La recherche dans le catalogue est momentanément indisponible.",
    };
  }

  const rows = (data ?? []) as Record<string, unknown>[];
  const mapped = await mapRowsWithShops(supabase, rows);
  const ranked = rankProducts(mapped, filters).slice(0, filters.limit);

  return {
    products: ranked.map(({ description, ...product }) => product),
    examined: mapped.length,
    truncated: rows.length >= SCAN_LIMIT,
    reason: "",
  };
}

/**
 * Lignes `products` -> vues affichables, en écartant tout ce qui n'est pas public.
 *
 * RÈGLE UNIQUE (voir `./visibility.js`) : un produit est retenu seulement si son
 * vendeur est approuvé et non banni, s'il possède une image ET s'il reste du
 * stock (stock produit, ou somme des variantes quand elles sont ventilées).
 *
 * Les variantes sont lues pour appliquer EXACTEMENT la même règle de stock que la
 * fiche produit — sans elles, un produit dont les variantes portent le stock
 * serait masqué à tort.
 */
async function mapRowsWithShops(
  supabase: CatalogServiceClient,
  rows: readonly Record<string, unknown>[],
): Promise<ScoredRow[]> {
  const sellerIds = [
    ...new Set(rows.map((row) => text(row.seller_id)).filter((id) => id.length > 0)),
  ];
  const productIds = [
    ...new Set(rows.map((row) => text(row.id)).filter((id) => id.length > 0)),
  ];
  const shops = new Map<string, string>();
  const sellerStatus = new Map<string, { applicationStatus: string | null; isBanned: boolean }>();

  if (sellerIds.length > 0) {
    const sellersRes = await supabase
      .from("seller_profiles")
      .select("id, shop_name, application_status, is_banned")
      .in("id", sellerIds);

    for (const seller of (sellersRes?.data ?? []) as Record<string, unknown>[]) {
      const id = text(seller.id);
      shops.set(id, text(seller.shop_name));
      sellerStatus.set(id, {
        applicationStatus: text(seller.application_status) || null,
        isBanned: seller.is_banned === true,
      });
    }
  }

  const variantsByProduct = new Map<string, { stock: number; isActive: boolean }[]>();
  if (productIds.length > 0) {
    const variantsRes = await supabase
      .from("product_variants")
      .select("product_id, stock, is_active")
      .in("product_id", productIds);

    for (const variant of (variantsRes?.data ?? []) as Record<string, unknown>[]) {
      const key = text(variant.product_id);
      const list = variantsByProduct.get(key) ?? [];
      list.push({
        stock: Number(variant.stock ?? 0),
        isActive: variant.is_active !== false,
      });
      variantsByProduct.set(key, list);
    }
  }

  return rows
    .map((row) => {
      const images = Array.isArray(row.images)
        ? row.images.filter((value): value is string => typeof value === "string")
        : [];
      const imageUrl = images[0] ?? (typeof row.image_url === "string" ? row.image_url : null);
      const sellerId = text(row.seller_id);
      const variants = variantsByProduct.get(text(row.id)) ?? [];

      return {
        id: text(row.id),
        name: text(row.name),
        price: num(row.price),
        oldPrice: row.old_price === null || row.old_price === undefined ? null : num(row.old_price),
        currency: "XOF",
        imageUrl,
        images,
        category: text(row.category),
        stock: num(row.stock),
        variants,
        rating: num(row.rating),
        sold: num(row.sold),
        sellerId,
        shopName: shops.get(sellerId) ?? null,
        description: text(row.description),
      };
    })
    /* Règle de visibilité, identique au reste de la plateforme. */
    .filter((product) =>
      isPublicProduct({ ...product, image: product.imageUrl, imageUrl: product.imageUrl }, {
        applicationStatus: sellerStatus.get(product.sellerId)?.applicationStatus ?? null,
        isBanned: sellerStatus.get(product.sellerId)?.isBanned === true,
      }),
    )
    .map(({ images, variants, ...product }) => product);
}

/**
 * Produits désignés par leur identifiant, DANS L'ORDRE demandé.
 *
 * L'ordre porte l'information pour la recherche vectorielle : il vient de la
 * similarité calculée par la base. Le réordonner ici détruirait le classement.
 * Les produits désactivés entre-temps sont simplement absents.
 */
export async function loadProductsByIds(
  supabase: CatalogServiceClient,
  ids: readonly string[],
): Promise<CatalogProductView[]> {
  const unique = [...new Set(ids.filter((id) => typeof id === "string" && id.length > 0))];
  if (unique.length === 0) return [];

  const { data, error } = await supabase
    .from("products")
    .select("id, seller_id, name, description, price, old_price, image_url, images, category, stock, sold, rating, is_active")
    .eq("is_active", true)
    .in("id", unique);

  if (error) {
    console.warn(`[products] lecture par identifiants impossible : ${error.message ?? "erreur"}`);
    return [];
  }

  const mapped = await mapRowsWithShops(supabase, (data ?? []) as Record<string, unknown>[]);
  const byId = new Map(mapped.map((product) => [product.id, product]));

  return unique
    .map((id) => byId.get(id))
    .filter((product): product is ScoredRow => product !== undefined)
    .map(({ description, ...product }) => product);
}

