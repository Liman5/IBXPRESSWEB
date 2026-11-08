/**
 * IBXpress – Notifications : préférences par catégorie (profil).
 *
 * GET  /api/notifications/preferences
 *   → toutes les catégories avec l'état réel (cloche / push / e-mail) et
 *     `locked: true` pour « paiements » et « sécurité ».
 *
 * POST /api/notifications/preferences   { category, channel, enabled }
 *   → enregistre un choix. Refusé (409) pour une catégorie protégée.
 *
 * L'identité vient de la session : un utilisateur ne peut régler que SES
 * préférences.
 */

import { handleApiError, jsonError, jsonOk, readJsonBody } from "../../../lib/http";
import { createServiceClient, requireUser } from "../../../lib/supabaseServer";
import { setCategoryPreference } from "../../../lib/notifications/cloche";
import { loadNotificationPreferences } from "../../../lib/notifications/preferences";

export const dynamic = "force-dynamic";

export async function GET(request: Request): Promise<Response> {
  try {
    const user = await requireUser(request);
    const supabase = createServiceClient();

    const { rows, available } = await loadNotificationPreferences(supabase, user.id);
    return jsonOk({
      categories: rows,
      available,
      message: available
        ? undefined
        : "Exécutez la migration 99 pour enregistrer vos préférences.",
    });
  } catch (error) {
    return handleApiError(error);
  }
}

export async function POST(request: Request): Promise<Response> {
  try {
    const user = await requireUser(request);
    const payload = await readJsonBody(request);

    if (typeof payload.category !== "string" || typeof payload.enabled !== "boolean") {
      return jsonError(400, "Précisez « category » et « enabled ».");
    }

    const channel =
      payload.channel === "in_app" || payload.channel === "email" ? payload.channel : "push";

    const supabase = createServiceClient();
    const outcome = await setCategoryPreference(supabase, {
      userId: user.id,
      category: payload.category,
      channel,
      enabled: payload.enabled,
    });

    if (!outcome.saved) {
      return jsonError(409, outcome.reason ?? "Préférence refusée.");
    }

    const { rows } = await loadNotificationPreferences(supabase, user.id);
    return jsonOk({ saved: true, categories: rows });
  } catch (error) {
    return handleApiError(error);
  }
}
