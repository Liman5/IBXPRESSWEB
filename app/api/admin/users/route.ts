/**
 * IBXpress – Administration : ANNUAIRE DES UTILISATEURS (réel).
 *
 * GET   /api/admin/users?search=&page=&pageSize=
 *   → une page d'utilisateurs réels (profil + boutique + statut administrateur).
 *
 * PATCH /api/admin/users   { action: "role",       userId, role }
 *                          { action: "ban_seller", sellerId }
 *                          { action: "unban_seller", sellerId }
 *
 * POURQUOI CE CHANGEMENT : l'écran lisait `MOCK_USERS`, et l'approbation d'un
 * vendeur écrivait depuis le NAVIGATEUR — où la RLS refuse l'écriture. Résultat :
 * aucune erreur visible et aucune modification en base. Toutes les écritures
 * passent désormais ici, après vérification de l'administrateur.
 */

import { handleApiError, jsonError, jsonOk, readJsonBody } from "../../../lib/http";
import { createServiceClient, requireAdmin } from "../../../lib/supabaseServer";
import {
  assignableRole,
  listDirectoryUsers,
  setSellerBanned,
  updateUserRole,
} from "../../../lib/admin/directory";

export const dynamic = "force-dynamic";

const UUID_RE = /^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$/;

export async function GET(request: Request): Promise<Response> {
  try {
    await requireAdmin(request);
    const url = new URL(request.url);
    const supabase = createServiceClient();

    const page = await listDirectoryUsers(supabase, {
      search: url.searchParams.get("search"),
      page: url.searchParams.get("page"),
      pageSize: url.searchParams.get("pageSize"),
    });

    return jsonOk(page);
  } catch (error) {
    return handleApiError(error);
  }
}

export async function PATCH(request: Request): Promise<Response> {
  try {
    const admin = await requireAdmin(request);
    const payload = await readJsonBody(request);
    const supabase = createServiceClient();

    const action = typeof payload.action === "string" ? payload.action : "";

    if (action === "role") {
      const userId = typeof payload.userId === "string" ? payload.userId : "";
      if (!UUID_RE.test(userId)) return jsonError(400, "Identifiant d'utilisateur invalide.");
      /* Un administrateur ne se retire pas lui-même son rôle par mégarde. */
      if (userId === admin.id) {
        return jsonError(400, "Vous ne pouvez pas modifier votre propre rôle ici.");
      }

      const role = assignableRole(payload.role);
      if (!role) {
        return jsonError(400, "Rôle invalide : utilisez « buyer », « seller » ou « delivery_driver ».");
      }

      await updateUserRole(supabase, { userId, role });
      return jsonOk({ saved: true, userId, role });
    }

    if (action === "ban_seller" || action === "unban_seller") {
      const sellerId = typeof payload.sellerId === "string" ? payload.sellerId : "";
      if (!UUID_RE.test(sellerId)) return jsonError(400, "Identifiant de boutique invalide.");

      const banned = action === "ban_seller";
      const result = await setSellerBanned(supabase, { sellerId, banned });

      return jsonOk({ saved: true, sellerId, banned, userId: result.userId });
    }

    return jsonError(400, "Action inconnue : utilisez « role », « ban_seller » ou « unban_seller ».");
  } catch (error) {
    return handleApiError(error);
  }
}
