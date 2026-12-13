/**
 * IBXpress – GET /api/live/presentations
 *
 * Flux des PRÉSENTATIONS PRODUIT (vidéos enregistrées du vendeur), réutilisées
 * telles quelles depuis leur stockage existant : aucune copie de fichier.
 *
 * Route PUBLIQUE en lecture : elle ne renvoie que des produits actifs de
 * vendeurs publics, avec leur vidéo. Aucune donnée privée (pas d'e-mail, pas
 * d'adresse, pas d'identifiant de compte).
 */

import { handleApiError, jsonOk } from "../../../lib/http";
import { createServiceClient } from "../../../lib/supabaseServer";
import { listProductPresentations } from "../../../lib/live/presentations";

export const dynamic = "force-dynamic";

export async function GET(request: Request): Promise<Response> {
  try {
    const url = new URL(request.url);
    const limitRaw = Number(url.searchParams.get("limit") ?? "20");
    const limit = Number.isFinite(limitRaw) ? limitRaw : 20;
    const sellerId = url.searchParams.get("sellerId") ?? undefined;

    const supabase = createServiceClient();
    const items = await listProductPresentations(supabase, { limit, sellerId, productId:url.searchParams.get("productId")||undefined });

    return jsonOk({ items, count: items.length });
  } catch (error) {
    return handleApiError(error);
  }
}
