/**
 * IBXpress – Administration : commandes de la plateforme (§20, §30, §33).
 *
 * GET : liste complète des commandes (acheteur, lignes par vendeur, adresse de
 *       livraison, expéditions, montants) + indicateurs par statut.
 *       Filtres : `?status=`, `?q=` (acheteur ou identifiant exact), `?limit=`.
 *
 * La lecture est faite CÔTÉ SERVEUR (service role) : l'écran d'administration ne
 * dépend donc d'aucune politique RLS. C'est indispensable ici, puisque les
 * politiques `orders` / `order_items` se référençaient mutuellement (erreur
 * 42P17, corrigée par la migration 43) : une lecture cliente renvoyait une
 * erreur 500 et l'écran restait vide, même pour un administrateur.
 */

import { getQueryParam, handleApiError, jsonOk } from "../../../lib/http";
import { createServiceClient, requireAdmin } from "../../../lib/supabaseServer";
import { listOrdersForAdmin } from "../../../lib/admin/adminOrderService";

export const dynamic = "force-dynamic";

export async function GET(request: Request): Promise<Response> {
  try {
    await requireAdmin(request);
    const supabase = createServiceClient();

    const limitParam = getQueryParam(request, "limit");
    const parsedLimit = limitParam === null ? null : Number(limitParam);

    const result = await listOrdersForAdmin(supabase, {
      status: getQueryParam(request, "status"),
      search: getQueryParam(request, "q"),
      limit:
        parsedLimit !== null && Number.isFinite(parsedLimit) && parsedLimit > 0
          ? Math.trunc(parsedLimit)
          : undefined,
    });

    return jsonOk(result);
  } catch (error) {
    return handleApiError(error);
  }
}
