/**
 * IBXpress – Vitrine de DÉMONSTRATION (maquette).
 *
 * GET /api/demo/catalog
 *
 * Renvoie des produits RÉELS (photos, titres, notes) issus de fakeStoreApi,
 * convertis au format de la plateforme. Appelée UNIQUEMENT quand la base ne
 * contient aucun produit publié : elle sert à juger la mise en page (grilles,
 * rayons, promotions) en attendant le vrai catalogue.
 *
 * Ces produits ne sont pas commandables (leur identifiant n'existe pas en base)
 * et la page affiche un bandeau « Vitrine de démonstration ».
 */

import { handleApiError, jsonOk } from "../../../lib/http";
import { DEMO_CATALOG_NOTE, loadDemoCatalog } from "../../../lib/marketplace/demoCatalog";
import { mockSellers } from "../../../lib/mockMarketplace";

export const dynamic = "force-dynamic";

export async function GET(): Promise<Response> {
  try {
    const sellerIds = (mockSellers as { id?: unknown }[]).map((seller) => String(seller.id));
    const products = await loadDemoCatalog(sellerIds);

    return jsonOk({
      products,
      count: products.length,
      note: products.length > 0 ? DEMO_CATALOG_NOTE : null,
    });
  } catch (error) {
    return handleApiError(error);
  }
}
