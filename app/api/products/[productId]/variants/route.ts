/**
 * IBXpress – variantes PUBLIQUES d'un produit (fiche acheteur, Web + Mobile).
 *
 * GET /api/products/{productId}/variants
 *   → { variants: [{ id, label, options, price, oldPrice, stock, isActive, sku }] }
 *
 * Lecture seule, aucune donnée privée : un produit sans variante renvoie [] et
 * la fiche se comporte exactement comme avant.
 */

import { handleApiError, jsonOk } from "../../../../lib/http";
import { createServiceClient } from "../../../../lib/supabaseServer";
import { listProductVariants } from "../../../../lib/ibx-ai/variants";

export const dynamic = "force-dynamic";

/**
 * Un identifiant qui n'est pas un UUID ne peut désigner aucun produit :
 * Postgres refuserait la requête (erreur 22P02 → 500). On répond simplement
 * « aucune variante », ce qui laisse la fiche produit se comporter comme un
 * produit sans variante au lieu d'afficher une erreur serveur.
 */
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function GET(
  _request: Request,
  context: { params: Promise<{ productId: string }> },
): Promise<Response> {
  try {
    const { productId } = await context.params;

    if (!UUID_PATTERN.test(String(productId ?? ""))) {
      return jsonOk({ variants: [] });
    }

    const supabase = createServiceClient();
    const variants = await listProductVariants(supabase, productId);

    return jsonOk({
      variants: variants
        .filter((variant) => variant.isActive)
        .map((variant) => ({
          id: variant.id,
          label: variant.label,
          options: variant.options,
          price: variant.price,
          oldPrice: variant.oldPrice,
          stock: variant.stock,
          sku: variant.sku,
          isActive: variant.isActive,
          /* Photo propre à la variante (couleur) — URL R2 telle qu'enregistrée. */
          imageUrl: variant.imageUrl ?? null,
        })),
    });
  } catch (error) {
    return handleApiError(error);
  }
}
