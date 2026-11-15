/**
 * IBXpress – Administration : réglages de notifications PAR CATÉGORIE (E11).
 *
 * GET   /api/admin/notifications/categories
 *   → les 12 catégories avec leurs canaux effectifs + `available`
 *     (false = migration 106 non exécutée : valeurs par défaut du code).
 *
 * PATCH /api/admin/notifications/categories   { category, in_app?, push?, email? }
 *   → enregistre le réglage GLOBAL. `payment` et `security` refusent la coupure
 *     de la cloche ou de la push (409), et toute catégorie non marketing doit
 *     conserver au moins un canal actif.
 *
 * Ces réglages sont DISTINCTS des préférences personnelles : l'administration ne
 * peut que restreindre, jamais forcer un canal qu'un utilisateur a coupé.
 */

import { handleApiError, jsonError, jsonOk, readJsonBody } from "../../../../lib/http";
import { createServiceClient, requireAdmin } from "../../../../lib/supabaseServer";
import { loadCategorySettings, saveCategorySetting } from "../../../../lib/notifications/categoryService";

export const dynamic = "force-dynamic";

export async function GET(request: Request): Promise<Response> {
  try {
    await requireAdmin(request);
    const supabase = createServiceClient();
    const result = await loadCategorySettings(supabase);

    return jsonOk({
      categories: result.categories,
      available: result.available,
      message: result.available
        ? undefined
        : "Table des réglages absente : exécutez prisma/sql/106_notification_category_settings.sql.",
    });
  } catch (error) {
    return handleApiError(error);
  }
}

export async function PATCH(request: Request): Promise<Response> {
  try {
    const admin = await requireAdmin(request);
    const payload = await readJsonBody(request);

    const category = typeof payload.category === "string" ? payload.category.trim() : "";
    if (category.length === 0) return jsonError(400, "« category » est requis.");

    const supabase = createServiceClient();

    try {
      const result = await saveCategorySetting(supabase, {
        category,
        patch: payload,
        adminId: admin.id,
      });
      return jsonOk(result);
    } catch (error) {
      /* `HttpError` porte déjà le statut et les détails (400 / 503). */
      throw error;
    }
  } catch (error) {
    return handleApiError(error);
  }
}
