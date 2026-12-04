/**
 * IBXpress – variantes PUBLIQUES d'un produit (fiche acheteur, Web + Mobile).
 *
 * GET /api/products/{productId}/variants
 *   → {
 *       variants: [{ id, label, options, price, oldPrice, stock, rawStock, sku }],
 *       stock: { total, tracksVariantStock }
 *     }
 *
 * `stock` est le stock RÉSOLU (voir `lib/products/stock.js`) : la fiche web et
 * l'application mobile lisent donc le même chiffre, y compris pour un produit
 * dont les variantes n'ont pas de stock saisi (stock suivi au niveau produit).
 *
 * Lecture seule, aucune donnée privée : un produit sans variante renvoie [] et
 * la fiche se comporte exactement comme avant.
 */

import { handleApiError, jsonOk } from "../../../../lib/http";
import { createServiceClient } from "../../../../lib/supabaseServer";
import { listProductVariants } from "../../../../lib/ibx-ai/variants";
import { resolveProductStock } from "../../../../lib/products/stock";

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

    /*
     * Stock du PRODUIT (`products.stock`) : nécessaire pour appliquer la règle
     * unique quand les variantes n'ont pas de stock ventilé.
     */
    const { data: productRow } = await supabase
      .from("products")
      .select("stock")
      .eq("id", productId)
      .maybeSingle();

    const resolved = resolveProductStock(productRow?.stock ?? 0, variants);

    return jsonOk({
      variants: resolved.variants.map((variant) => ({
        id: variant.id,
        label: variant.label,
        options: variant.options,
        price: variant.price,
        oldPrice: variant.oldPrice,
        /* Stock RÉSOLU : la fiche n'a plus à décider seule quoi afficher. */
        stock: variant.stock,
        rawStock: variant.rawStock,
        sku: variant.sku,
        isActive: variant.isActive,
        /* Photo propre à la variante (couleur) — URL R2 telle qu'enregistrée. */
        imageUrl: variant.imageUrl ?? null,
      })),
      stock: {
        total: resolved.total,
        tracksVariantStock: resolved.tracksVariantStock,
      },
    });
  } catch (error) {
    return handleApiError(error);
  }
}
