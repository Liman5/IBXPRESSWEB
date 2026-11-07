/**
 * IBXpress – Administration : règles de notification (P5).
 *
 * GET   /api/admin/notifications/rules
 *   → catalogue complet + surcharges, avec `locked` pour les événements
 *     critiques (paiement, sécurité) non modifiables.
 *
 * PATCH /api/admin/notifications/rules   { eventKey, channels?, retentionDays?, isEnabled? }
 *   → applique la règle et journalise (avant/après).
 *     Un événement critique répond 409 : impossible de le désactiver.
 */

import { handleApiError, jsonError, jsonOk, readJsonBody } from "../../../../lib/http";
import { createServiceClient, requireAdmin } from "../../../../lib/supabaseServer";
import {
  applyRulePatch,
  listRulesForAdmin,
  parseRulePatch,
} from "../../../../lib/notifications/admin";
import { NotificationRuleError } from "../../../../lib/notifications/guards";

export const dynamic = "force-dynamic";

export async function GET(request: Request): Promise<Response> {
  try {
    await requireAdmin(request);
    const supabase = createServiceClient();

    const { rules, available } = await listRulesForAdmin(supabase);
    return jsonOk({
      rules,
      available,
      message: available
        ? undefined
        : "Table des règles absente : exécutez la migration 99 pour rendre les règles modifiables.",
    });
  } catch (error) {
    return handleApiError(error);
  }
}

export async function PATCH(request: Request): Promise<Response> {
  try {
    const admin = await requireAdmin(request);
    const payload = await readJsonBody(request);

    const eventKey = typeof payload.eventKey === "string" ? payload.eventKey.trim() : "";
    if (eventKey.length === 0) return jsonError(400, "« eventKey » est requis.");

    const parsed = parseRulePatch(payload);
    if (!parsed.ok) return jsonError(400, "Modification refusée.", parsed.errors);

    const supabase = createServiceClient();

    try {
      const rule = await applyRulePatch(supabase, {
        eventKey,
        patch: parsed.value,
        adminId: admin.id,
      });
      return jsonOk({ rule });
    } catch (error) {
      if (error instanceof NotificationRuleError) {
        const status = error.code === "critical_locked" ? 409 : error.code === "db_unavailable" ? 503 : 400;
        return jsonError(status, error.message, { code: error.code });
      }
      throw error;
    }
  } catch (error) {
    return handleApiError(error);
  }
}
