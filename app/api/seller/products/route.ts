/**
 * IBXpress – Produits du vendeur connecté (§7, §8).
 *
 * GET  : liste des produits réels du vendeur, avec leurs médias R2 — sert au site
 *        web (gestion des images et de la vidéo de démonstration) comme à
 *        l'application mobile.
 * POST : créer ou mettre à jour un produit (le vendeur vient de la session).
 *
 * Aucune écriture directe dans `products` depuis le navigateur : les colonnes
 * `image_url` / `images` / `video_url` sont resynchronisées par le serveur à
 * partir des médias enregistrés dans le bucket public.
 */

import { getQueryParam, handleApiError, jsonError, jsonOk, readJsonBody } from "../../../lib/http";
import { assertDbOk, createServiceClient, requireSeller } from "../../../lib/supabaseServer";
import { listProductMedia, syncProductMediaColumns } from "../../../lib/products/productMediaService";
import { isShopCategory } from "../../../lib/products/categories";

export const dynamic = "force-dynamic";

export async function GET(request: Request): Promise<Response> {
  try {
    const { sellerId } = await requireSeller(request);
    const supabase = createServiceClient();

    const withMedia = getQueryParam(request, "withMedia") === "1";

    const { data, error } = await supabase
      .from("products")
      .select("*")
      .eq("seller_id", sellerId)
      .order("created_at", { ascending: false });

    assertDbOk(error, "products");

    const rows = (data ?? []) as Array<Record<string, unknown>>;
    if (!withMedia || rows.length === 0) {
      return jsonOk({ sellerId, products: rows, media: {} });
    }

    const media: Record<string, unknown[]> = {};
    for (const row of rows) {
      media[String(row.id)] = await listProductMedia(supabase, String(row.id));
    }
    return jsonOk({ sellerId, products: rows, media });
  } catch (error) {
    return handleApiError(error);
  }
}

/** Validation minimale : le prix et le stock sont recalculés/contrôlés serveur. */
export async function POST(request: Request): Promise<Response> {
  try {
    const { sellerId } = await requireSeller(request);
    const payload = await readJsonBody(request);
    const supabase = createServiceClient();

    const name = typeof payload.name === "string" ? payload.name.trim().slice(0, 200) : "";
    if (!name) return jsonError(400, "Le nom du produit est requis.");

    const category = typeof payload.category === "string" ? payload.category.trim() : "";
    if (!isShopCategory(category)) {
      return jsonError(400, "Catégorie inconnue.");
    }

    const price = Number(payload.price);
    if (!Number.isFinite(price) || price <= 0) {
      return jsonError(400, "Le prix doit être supérieur à 0.");
    }

    const oldPriceRaw =
      payload.oldPrice === null || payload.oldPrice === undefined || payload.oldPrice === ""
        ? null
        : Number(payload.oldPrice);
    const oldPrice = Number.isFinite(oldPriceRaw) ? oldPriceRaw : null;

    const stockRaw = Number(payload.stock);
    const stock = Number.isInteger(stockRaw) && stockRaw >= 0 ? stockRaw : 0;

    const values = {
      seller_id: sellerId,
      name,
      description:
        typeof payload.description === "string" ? payload.description.slice(0, 4000) : null,
      price,
      old_price: oldPrice,
      category,
      stock,
      is_active: payload.isActive !== false,
    };

    const productId = typeof payload.productId === "string" ? payload.productId : "";

    if (productId) {
      // Le produit doit appartenir au vendeur connecté.
      const { data: existing } = await supabase
        .from("products")
        .select("id, seller_id")
        .eq("id", productId)
        .maybeSingle();
      if (!existing || String(existing.seller_id) !== sellerId) {
        return jsonError(404, "Produit introuvable.");
      }

      const { error } = await supabase.from("products").update(values).eq("id", productId);
      assertDbOk(error, "products");
      return jsonOk({ productId, updated: true });
    }

    const { data, error } = await supabase
      .from("products")
      .insert(values)
      .select("id")
      .maybeSingle();
    assertDbOk(error, "products");
    if (!data) return jsonError(500, "Le produit n'a pas pu être créé.");

    // Les colonnes de médias sont normalisées dès la création.
    await syncProductMediaColumns(supabase, String(data.id));
    return jsonOk({ productId: String(data.id), created: true }, 201);
  } catch (error) {
    return handleApiError(error);
  }
}
