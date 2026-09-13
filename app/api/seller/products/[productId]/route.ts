/**
 * IBXpress – Suppression d'un produit publié (§7, §8).
 *
 * DELETE /api/seller/products/{productId}
 *
 * Le vendeur est déduit de la session. La suppression retire la ligne produit
 * (les médias partent en cascade) **puis** les fichiers correspondants du bucket
 * public R2 : aucun fichier orphelin ne reste dans le stockage.
 *
 * Un produit déjà commandé est refusé (409) : l'historique des commandes doit
 * rester intact ; le produit doit être masqué au lieu d'être supprimé.
 */

import { handleApiError, jsonError, jsonOk } from "../../../../lib/http";
import { createServiceClient, requireSeller } from "../../../../lib/supabaseServer";
import { deleteProductWithMedia } from "../../../../lib/products/productMediaService";

export const dynamic = "force-dynamic";

interface RouteContext {
  params: Promise<{ productId: string }>;
}

const UUID_RE = /^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$/;

export async function DELETE(request: Request, context: RouteContext): Promise<Response> {
  try {
    const { productId } = await context.params;
    if (!UUID_RE.test(productId)) {
      return jsonError(400, "Identifiant de produit invalide.");
    }

    const { sellerId } = await requireSeller(request);
    const supabase = createServiceClient();

    const result = await deleteProductWithMedia(supabase, { productId, sellerId });

    return jsonOk({
      deleted: result.deleted,
      filesRemoved: result.filesRemoved,
      filesFailed: result.filesFailed,
      warning:
        result.filesFailed > 0
          ? `${result.filesFailed} fichier(s) n'ont pas pu être retirés du stockage ; signalez-le au support IBXpress.`
          : null,
    });
  } catch (error) {
    return handleApiError(error);
  }
}
