/**
 * IBXpress – Recherche dans le CATALOGUE RÉEL (route publique de lecture).
 *
 * GET /api/products/search?q=chaussures+nike&maxPrice=30000&category=…&sort=…
 *
 * Cette route ne fait AUCUN appel d'IA : elle expose la recherche déterministe du
 * catalogue (produits `is_active` uniquement, vendeurs en règle).
 *
 * La recherche assistée par IA (`/api/ai/search`) s'appuie sur le MÊME service :
 * une seule façon de chercher, donc des résultats cohérents entre les deux
 * chemins — et jamais deux vérités différentes sur ce que contient la boutique.
 */

import { getQueryParam, handleApiError, jsonOk } from "../../../lib/http";
import { searchCatalogProducts } from "../../../lib/products/catalogSearchService";
import { buildSearchFilters, describeFilters } from "../../../lib/products/searchFilters";
import { createServiceClient } from "../../../lib/supabaseServer";

export const dynamic = "force-dynamic";

export async function GET(request: Request): Promise<Response> {
  try {
    const query = getQueryParam(request, "q") ?? "";

    // Les mots vides (« je cherche ») sont retirés par `buildSearchFilters` :
    // on ne leur laisse pas polluer la pertinence.
    const filters = buildSearchFilters(
      {
        maxPrice: getQueryParam(request, "maxPrice"),
        minPrice: getQueryParam(request, "minPrice"),
        category: getQueryParam(request, "category"),
        inStockOnly: getQueryParam(request, "inStock") === "1",
        sort: getQueryParam(request, "sort"),
        limit: getQueryParam(request, "limit"),
      },
      query,
    );

    const result = await searchCatalogProducts(createServiceClient(), filters);

    return jsonOk({
      ...result,
      summary: describeFilters(filters),
      filters,
    });
  } catch (error) {
    return handleApiError(error);
  }
}
