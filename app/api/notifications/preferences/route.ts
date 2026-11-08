/**
 * IBXpress – Notifications : préférences par catégorie (profil).
 *
 * GET  /api/notifications/preferences
 *   → toutes les catégories avec l'état réel (cloche / push / e-mail),
 *     `locked: true` pour « paiements » et « sécurité », et le réglage
 *     « Ne pas déranger » (`quietHours`).
 *
 * POST /api/notifications/preferences   { category, channel, enabled }
 *   → enregistre un choix. Refusé (409) pour une catégorie protégée.
 *
 * POST /api/notifications/preferences   { quietHours: { enabled, startHour, endHour, offsetMinutes } }
 *   → enregistre la plage de silence. Refusé (400) si les heures sont invalides.
 *
 * L'identité vient de la session : un utilisateur ne peut régler que SES
 * préférences.
 */

import { handleApiError, jsonError, jsonOk, readJsonBody } from "../../../lib/http";
import { createServiceClient, requireUser } from "../../../lib/supabaseServer";
import { setCategoryPreference } from "../../../lib/notifications/cloche";
import {
  loadNotificationPreferences,
  loadQuietHoursSettingsForUser,
  saveQuietHoursSettings,
} from "../../../lib/notifications/preferences";
import { describeQuietHours, parseQuietHoursSettings } from "../../../lib/notifications/quietHours";

export const dynamic = "force-dynamic";

export async function GET(request: Request): Promise<Response> {
  try {
    const user = await requireUser(request);
    const supabase = createServiceClient();

    const [{ rows, available }, quiet] = await Promise.all([
      loadNotificationPreferences(supabase, user.id),
      loadQuietHoursSettingsForUser(supabase, user.id),
    ]);

    return jsonOk({
      categories: rows,
      available,
      quietHours: { ...quiet.settings, label: describeQuietHours(quiet.settings) },
      quietHoursAvailable: quiet.available,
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

    /* « Ne pas déranger » : plage horaire silencieuse (P8). */
    if (payload.quietHours !== undefined) {
      const parsed = parseQuietHoursSettings(payload.quietHours);
      if (!parsed.ok) {
        return jsonError(400, parsed.reason ?? "Réglage « Ne pas déranger » invalide.");
      }

      const supabase = createServiceClient();
      const outcome = await saveQuietHoursSettings(supabase, {
        userId: user.id,
        settings: parsed.value,
      });

      if (!outcome.saved) {
        return jsonError(409, outcome.reason ?? "Enregistrement impossible pour le moment.");
      }

      return jsonOk({
        saved: true,
        quietHours: { ...outcome.settings, label: describeQuietHours(outcome.settings) },
      });
    }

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

