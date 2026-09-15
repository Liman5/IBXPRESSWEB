/**
 * IBXpress – Catégories produits (API publique).
 *
 * GET /api/products/categories
 *
 * SOURCE DE VÉRITÉ UNIQUE : les formulaires (site web, application mobile) et
 * la vitrine lisent cette liste au lieu de dupliquer leurs propres catégories.
 * Aucune donnée personnelle : lecture entièrement publique.
 */

import { jsonOk } from "../../../lib/http";
import { SHOP_CATEGORY_OPTIONS } from "../../../lib/products/categories";

export const dynamic = "force-static";

export async function GET(): Promise<Response> {
  return jsonOk({ categories: SHOP_CATEGORY_OPTIONS });
}
