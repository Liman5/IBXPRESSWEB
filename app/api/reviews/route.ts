/**
 * IBXpress – Avis (produit) et notes (vendeur).
 *
 * GET  ?productId=…  → avis publiés sur un produit (public)
 * GET  ?sellerId=…   → note moyenne + nombre d'avis du vendeur (public)
 * POST { productId?, sellerId?, rating, comment? } → dépose un avis (connecté)
 *
 * Un acheteur ne peut déposer qu'UN avis par produit et UNE note par vendeur
 * (contrainte d'unicité en base) : un nouvel envoi MET À JOUR l'existant.
 */

import { getQueryParam, handleApiError, jsonError, jsonOk, readJsonBody } from "../../lib/http";
import { createServiceClient, requireUser } from "../../lib/supabaseServer";

export const dynamic = "force-dynamic";

const UUID_RE = /^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$/;

export async function GET(request: Request): Promise<Response> {
  try {
    const productId = getQueryParam(request, "productId");
    const sellerId = getQueryParam(request, "sellerId");
    const supabase = createServiceClient();

    if (productId) {
      if (!UUID_RE.test(productId)) return jsonError(400, "Produit invalide.");
      const { data, error } = await supabase
        .from("reviews")
        .select("id, user_id, rating, comment, created_at")
        .eq("product_id", productId)
        .order("created_at", { ascending: false })
        .limit(50);

      if (error) return jsonError(500, `Avis indisponibles : ${error.message}`);
      const rows = (data ?? []) as Array<Record<string, unknown>>;
      const average =
        rows.length > 0
          ? rows.reduce((sum, row) => sum + Number(row.rating ?? 0), 0) / rows.length
          : null;

      return jsonOk({
        reviews: rows.map((row) => ({
          id: String(row.id),
          rating: Number(row.rating),
          comment: row.comment ?? null,
          createdAt: row.created_at ?? null,
        })),
        average,
        count: rows.length,
      });
    }

    if (sellerId) {
      if (!UUID_RE.test(sellerId)) return jsonError(400, "Vendeur invalide.");
      const { data, error } = await supabase
        .from("seller_ratings")
        .select("rating")
        .eq("seller_id", sellerId);

      if (error) return jsonError(500, `Notes indisponibles : ${error.message}`);
      const rows = (data ?? []) as Array<Record<string, unknown>>;
      const average =
        rows.length > 0
          ? rows.reduce((sum, row) => sum + Number(row.rating ?? 0), 0) / rows.length
          : null;

      return jsonOk({ average, count: rows.length });
    }

    return jsonError(400, "Précisez un produit ou un vendeur.");
  } catch (error) {
    return handleApiError(error);
  }
}

export async function POST(request: Request): Promise<Response> {
  try {
    const user = await requireUser(request);
    const payload = await readJsonBody(request);

    const rating = Number(payload.rating);
    if (!Number.isInteger(rating) || rating < 1 || rating > 5) {
      return jsonError(400, "La note doit être un nombre entier de 1 à 5.");
    }

    const comment =
      typeof payload.comment === "string" && payload.comment.trim().length > 0
        ? payload.comment.trim().slice(0, 1000)
        : null;

    const productId = typeof payload.productId === "string" ? payload.productId : null;
    const sellerId = typeof payload.sellerId === "string" ? payload.sellerId : null;

    if (!productId && !sellerId) {
      return jsonError(400, "Précisez le produit ou le vendeur à noter.");
    }

    const supabase = createServiceClient();

    if (productId) {
      if (!UUID_RE.test(productId)) return jsonError(400, "Produit invalide.");

      const { data: product } = await supabase
        .from("products")
        .select("id, seller_id")
        .eq("id", productId)
        .maybeSingle();
      if (!product) return jsonError(404, "Produit introuvable.");

      // Un vendeur ne note pas son propre produit.
      const { data: own } = await supabase
        .from("seller_profiles")
        .select("id")
        .eq("user_id", user.id)
        .maybeSingle();
      if (own && String(own.id) === String(product.seller_id)) {
        return jsonError(400, "Vous ne pouvez pas noter votre propre produit.");
      }

      const { error } = await supabase
        .from("reviews")
        .upsert(
          { user_id: user.id, product_id: productId, rating, comment },
          { onConflict: "user_id,product_id" },
        );

      if (error) return jsonError(500, `Avis non enregistré : ${error.message}`);

      // La note du produit reste cohérente dans le catalogue.
      const { data: all } = await supabase.from("reviews").select("rating").eq("product_id", productId);
      const rows = (all ?? []) as Array<Record<string, unknown>>;
      if (rows.length > 0) {
        const average = rows.reduce((sum, row) => sum + Number(row.rating ?? 0), 0) / rows.length;
        await supabase
          .from("products")
          .update({ rating: Number(average.toFixed(2)), review_count: rows.length })
          .eq("id", productId);
      }

      return jsonOk({ productId, rating }, 201);
    }

    if (!sellerId || !UUID_RE.test(sellerId)) return jsonError(400, "Vendeur invalide.");

    const { data: seller } = await supabase
      .from("seller_profiles")
      .select("id, user_id")
      .eq("id", sellerId)
      .maybeSingle();
    if (!seller) return jsonError(404, "Vendeur introuvable.");
    if (String(seller.user_id) === user.id) {
      return jsonError(400, "Vous ne pouvez pas vous noter vous-même.");
    }

    const { error } = await supabase
      .from("seller_ratings")
      .upsert(
        { user_id: user.id, seller_id: sellerId, rating, comment },
        { onConflict: "user_id,seller_id" },
      );

    if (error) return jsonError(500, `Note non enregistrée : ${error.message}`);
    return jsonOk({ sellerId, rating }, 201);
  } catch (error) {
    return handleApiError(error);
  }
}
