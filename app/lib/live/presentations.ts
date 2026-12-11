/**
 * IBXpress – Live : PRÉSENTATIONS PRODUIT (vidéos enregistrées).
 *
 * Le vendeur publie déjà une vidéo de démonstration par produit
 * (`products.video_url`, stockée sur le stockage public R2). Cette section la
 * RÉUTILISE telle quelle : **aucune copie, aucun nouveau fichier**.
 *
 * DIFFÉRENCE ESSENTIELLE AVEC UN VRAI LIVE
 *   Une présentation est une vidéo ENREGISTRÉE : le vendeur n'est pas connecté.
 *   L'API le dit explicitement (`kind: "presentation"`), pour que l'interface ne
 *   l'affiche jamais comme une diffusion en direct.
 *
 * Aucune donnée inventée : seuls les produits actifs d'un vendeur public et
 * portant réellement une vidéo sont renvoyés.
 */

import type { ServiceClient } from "../delivery/missionService";

export interface ProductPresentation {
  kind: "presentation";
  productId: string;
  name: string;
  price: number;
  oldPrice: number | null;
  imageUrl: string | null;
  videoUrl: string;
  category: string;
  stock: number;
  sold: number;
  sellerId: string;
  sellerName: string;
  sellerVerified: boolean;
  commentCount: number;
  /** Vues uniques réelles (une par appareil). */
  views: number;
  /** J'aime réels (un par appareil). */
  likes: number;
}

interface Row {
  [key: string]: unknown;
}

const PRODUCT_COLUMNS =
  "id, name, price, old_price, image_url, images, video_url, category, stock, sold, seller_id, is_active";

function firstImage(row: Row): string | null {
  const single = typeof row.image_url === "string" ? row.image_url.trim() : "";
  if (single) return single;
  if (Array.isArray(row.images)) {
    const found = (row.images as unknown[]).find(
      (entry): entry is string => typeof entry === "string" && entry.trim().length > 0,
    );
    if (found) return found.trim();
  }
  return null;
}

/**
 * Vidéos de présentation disponibles publiquement.
 * Les vidéos dont l'URL n'est pas absolue (http/https) sont ignorées : une URL
 * cassée ne doit pas produire une lecteur vide.
 */
export async function listProductPresentations(
  supabase: ServiceClient,
  options: { limit?: number; sellerId?: string } = {},
): Promise<ProductPresentation[]> {
  const limit = Math.min(Math.max(options.limit ?? 20, 1), 40);

  let query = supabase
    .from("products")
    .select(PRODUCT_COLUMNS)
    .eq("is_active", true)
    .not("video_url", "is", null)
    .order("created_at", { ascending: false })
    .limit(limit * 3);

  if (options.sellerId) query = query.eq("seller_id", options.sellerId);

  const { data, error } = await query;
  if (error) return [];

  const rows = ((data ?? []) as Row[]).filter((row) => {
    const video = typeof row.video_url === "string" ? row.video_url.trim() : "";
    return /^https?:\/\//i.test(video);
  });

  if (rows.length === 0) return [];

  const sellerIds = [...new Set(rows.map((row) => String(row.seller_id)))];

  const { data: sellers } = await supabase
    .from("seller_profiles")
    .select("id, shop_name, logo_url, is_verified, application_status, is_banned")
    .in("id", sellerIds);

  /* Vendeur public uniquement (même règle que le catalogue). */
  const sellerMap = new Map<string, { name: string; verified: boolean; logoUrl: string | null }>();
  for (const seller of (sellers ?? []) as Row[]) {
    const approved = String(seller.application_status ?? "") === "approved";
    if (!approved || seller.is_banned === true) continue;
    sellerMap.set(String(seller.id), {
      name: String(seller.shop_name ?? "Boutique"),
      verified: seller.is_verified === true,
      logoUrl: typeof seller.logo_url === "string" ? seller.logo_url : null,
    });
  }

  const visible = rows.filter((row) => sellerMap.has(String(row.seller_id)));
  if (visible.length === 0) return [];

  /* Nombre de commentaires visibles par produit (une seule requête). */
  const counts = new Map<string, number>();
  const ids = visible.map((row) => String(row.id));

  const [commentsRes, viewsRes, likesRes] = await Promise.all([
    supabase
      .from("live_presentation_comments")
      .select("product_id")
      .in("product_id", ids)
      .eq("status", "visible")
      .limit(2000),
    supabase.from("live_presentation_views").select("product_id").in("product_id", ids).limit(5000),
    supabase.from("live_presentation_likes").select("product_id").in("product_id", ids).limit(5000),
  ]);

  const tally = (rows: unknown[] | null, target: Map<string, number>) => {
    for (const entry of (rows ?? []) as Row[]) {
      const key = String(entry.product_id);
      target.set(key, (target.get(key) ?? 0) + 1);
    }
  };

  tally(commentsRes.error ? null : commentsRes.data, counts);

  const views = new Map<string, number>();
  tally(viewsRes.error ? null : viewsRes.data, views);

  const likes = new Map<string, number>();
  tally(likesRes.error ? null : likesRes.data, likes);

  return visible.slice(0, limit).map((row) => {
    const seller = sellerMap.get(String(row.seller_id));
    const oldPrice = Number(row.old_price ?? 0);
    return {
      kind: "presentation" as const,
      productId: String(row.id),
      name: String(row.name ?? ""),
      price: Number(row.price ?? 0),
      oldPrice: Number.isFinite(oldPrice) && oldPrice > 0 ? oldPrice : null,
      imageUrl: firstImage(row),
      videoUrl: String(row.video_url ?? ""),
      category: String(row.category ?? ""),
      stock: Number(row.stock ?? 0),
      sold: Number(row.sold ?? 0),
      sellerId: String(row.seller_id),
      sellerName: seller?.name ?? "Boutique",
      sellerVerified: seller?.verified === true,
      /** Photo de profil de la boutique (affichée dans l'en-tête du flux). */
      sellerLogoUrl: seller?.logoUrl ?? null,
      commentCount: counts.get(String(row.id)) ?? 0,
      /** Vues UNIQUES réelles (une par appareil), pas un compteur gonflé. */
      views: views.get(String(row.id)) ?? 0,
      /** J'aime réels (un par appareil). */
      likes: likes.get(String(row.id)) ?? 0,
    };
  });
}
