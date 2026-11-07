/**
 * IBXpress – Administration : CATALOGUE PRODUITS (tous vendeurs).
 *
 * GET /api/admin/products
 *   → liste des produits avec leur catégorie et leur boutique, pour que
 *     l'administration puisse les RANGER PAR CATÉGORIE (demande produit).
 *
 * Lecture seule : aucune modification de produit n'est possible ici.
 * Réservé aux administrateurs (`requireAdmin`).
 */

import { handleApiError, jsonOk } from "../../../lib/http";
import { createServiceClient, requireAdmin } from "../../../lib/supabaseServer";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

type Row = Record<string, unknown>;

function asString(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

export async function GET(request: Request): Promise<Response> {
  try {
    await requireAdmin(request);
    const supabase = createServiceClient();

    const { data, error } = await supabase
      .from("products")
      .select(
        "id, seller_id, name, category, subcategory, price, old_price, stock, is_active, created_at",
      )
      .order("category", { ascending: true })
      .order("created_at", { ascending: false })
      .limit(1000);

    if (error) {
      console.error("[admin/products] lecture impossible:", error);
      return jsonOk({ products: [], shops: {}, categories: [], truncated: false });
    }

    const rows = (data ?? []) as Row[];
    const sellerIds = [...new Set(rows.map((row) => asString(row.seller_id)).filter(Boolean))];

    /* Noms de boutiques : une seule requête, jamais une par produit. */
    const shops: Record<string, string> = {};
    if (sellerIds.length > 0) {
      const { data: sellers } = await supabase
        .from("seller_profiles")
        .select("id, shop_name")
        .in("id", sellerIds);

      for (const row of (sellers ?? []) as Row[]) {
        shops[asString(row.id)] = asString(row.shop_name) || "Boutique";
      }
    }

    const products = rows.map((row) => ({
      id: asString(row.id),
      sellerId: asString(row.seller_id),
      shopName: shops[asString(row.seller_id)] ?? "Boutique",
      name: asString(row.name) || "Produit",
      category: asString(row.category) || "Non classé",
      subcategory: row.subcategory ? asString(row.subcategory) : null,
      price: Number(row.price ?? 0),
      oldPrice: row.old_price === null || row.old_price === undefined ? null : Number(row.old_price),
      stock: Number(row.stock ?? 0),
      isActive: row.is_active !== false,
      createdAt: row.created_at ? asString(row.created_at) : null,
    }));

    const categories = [...new Set(products.map((product) => product.category))].sort((a, b) =>
      a.localeCompare(b),
    );

    return jsonOk({ products, categories, truncated: rows.length >= 1000 });
  } catch (error) {
    return handleApiError(error);
  }
}
