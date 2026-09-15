/**
 * IBXpress – Compteur de vues d'un produit (§8).
 *
 * POST /api/products/{productId}/view
 *
 * Compteur PUBLIC et minimal : incrémente `products.views_count`. Aucune donnée
 * personnelle n'est enregistrée (pas d'IP, pas d'identifiant). Le comptage est
 * fait côté serveur pour que le chiffre affiché au vendeur soit réel et ne
 * puisse pas être falsifié depuis le navigateur.
 */

import { handleApiError, jsonError, jsonOk } from "../../../../lib/http";
import { createServiceClient } from "../../../../lib/supabaseServer";

export const dynamic = "force-dynamic";

interface RouteContext {
  params: Promise<{ productId: string }>;
}

const UUID_RE = /^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$/;

export async function POST(request: Request, context: RouteContext): Promise<Response> {
  try {
    const { productId } = await context.params;
    if (!UUID_RE.test(productId)) {
      return jsonError(400, "Identifiant de produit invalide.");
    }

    const supabase = createServiceClient();

    const { data, error } = await supabase
      .from("products")
      .select("id, views_count, is_active")
      .eq("id", productId)
      .maybeSingle();

    if (error) return jsonError(500, `Compteur indisponible : ${error.message}`);
    if (!data) return jsonError(404, "Produit introuvable.");

    // Seuls les produits publiés sont comptés.
    if (data.is_active === false) return jsonOk({ counted: false, reason: "inactive" });

    const next = Number(data.views_count ?? 0) + 1;
    const { error: updateError } = await supabase
      .from("products")
      .update({ views_count: next })
      .eq("id", productId);

    if (updateError) return jsonError(500, `Compteur indisponible : ${updateError.message}`);

    return jsonOk({ counted: true, views: next });
  } catch (error) {
    return handleApiError(error);
  }
}
