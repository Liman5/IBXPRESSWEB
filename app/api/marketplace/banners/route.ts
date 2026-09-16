/**
 * IBXpress – Marketplace : bannières publiques et produits sponsorisés.
 *
 * GET /api/marketplace/banners
 *
 * Renvoie les bannières des sections du marketplace, groupées par emplacement
 * (`top`, `sponsored`, `trending`, `new_products`, `top_categories`, `mid`,
 * `random_category`, `bottom`), ainsi que la liste des produits sponsorisés.
 *
 * Diffusion filtrée en base : seules les bannières ACTIVES et dans leur période
 * sortent, et les campagnes vendeurs n'y figurent qu'après validation admin.
 * Route PUBLIQUE : aucune donnée privée n'y transite.
 */

import { handleApiError, jsonOk } from "../../../lib/http";
import { createServiceClient } from "../../../lib/supabaseServer";
import { loadBanners, loadSponsoredProducts } from "../../../lib/marketplace/bannerService";

export const dynamic = "force-dynamic";

export async function GET(): Promise<Response> {
  try {
    const supabase = createServiceClient();

    let banners: Record<string, unknown> = {};
    let unavailable = false;

    try {
      banners = await loadBanners(supabase);
    } catch (error) {
      // Table absente (migration 42 non appliquée) : on ne casse pas le
      // marketplace, on signale simplement que les bannières sont indisponibles.
      unavailable = true;
      console.warn("[marketplace-api] banners:", error instanceof Error ? error.message : error);
    }

    const sponsored = await loadSponsoredProducts(supabase);

    return jsonOk({
      banners,
      sponsoredProductIds: sponsored,
      bannersUnavailable: unavailable,
    });
  } catch (error) {
    return handleApiError(error);
  }
}
