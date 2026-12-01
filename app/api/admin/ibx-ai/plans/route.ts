/**
 * IBXpress – Administration IBX AI : PLANS.
 *
 * GET  /api/admin/ibx-ai/plans            → tous les plans (actifs et inactifs)
 * POST /api/admin/ibx-ai/plans            → { action: "save", plan: {...} }
 *                                            { action: "set_active", planId, isActive }
 *
 * PERMISSIONS (celles du Centre de contrôle IA existant — aucun fichier partagé
 * n'est modifié) :
 *   * lire les plans          → `ai.view`
 *   * créer/écrire un plan    → `ai.settings` (prix, quotas, plafonds)
 *   * activer/désactiver      → `ai.manage`   (opération, pas un tarif)
 *
 * Aucun paiement, aucun crédit : on écrit seulement le catalogue.
 */

import { HttpError, handleApiError, jsonOk, readJsonBody } from "../../../../lib/http";
import { assertIbxAiEnabled } from "../../../../lib/ibx-ai/flags";
import {
  listPlans,
  savePlan,
  setPlanActive,
  validatePlanInput,
} from "../../../../lib/ibx-ai/subscriptions/plansService";
import { createServiceClient, getAdminContext } from "../../../../lib/supabaseServer";

export const dynamic = "force-dynamic";

/** Contexte admin exigé, avec la permission demandée. */
async function requireAdminPermission(
  request: Request,
  permission: string,
): Promise<{ userId: string }> {
  const context = await getAdminContext(request);
  if (!context) throw new HttpError(403, "Accès réservé à l'administration IBXpress.");
  if (!context.permissions.includes(permission)) {
    throw new HttpError(403, "Votre niveau d'accès ne permet pas cette opération.");
  }
  return { userId: context.user.id };
}

export async function GET(request: Request): Promise<Response> {
  try {
    assertIbxAiEnabled();
    await requireAdminPermission(request, "ai.view");

    const supabase = createServiceClient();
    const plans = await listPlans(supabase);

    return jsonOk({ plans });
  } catch (error) {
    return handleApiError(error);
  }
}

export async function POST(request: Request): Promise<Response> {
  try {
    assertIbxAiEnabled();

    const body = await readJsonBody(request);
    const action = String(body.action ?? "save");

    if (action === "set_active") {
      await requireAdminPermission(request, "ai.manage");

      const planId = String(body.planId ?? "").trim();
      if (!planId) throw new HttpError(400, "Identifiant de plan manquant.");

      const supabase = createServiceClient();
      const plan = await setPlanActive(supabase, planId, body.isActive !== false);
      return jsonOk({ plan, message: plan.isActive ? "Plan activé." : "Plan désactivé." });
    }

    if (action !== "save") {
      throw new HttpError(400, "Action inconnue (attendu : save ou set_active).");
    }

    await requireAdminPermission(request, "ai.settings");

    const validation = validatePlanInput(body.plan);
    if (!validation.ok || !validation.value) {
      throw new HttpError(400, "Plan invalide.", validation.errors);
    }

    const supabase = createServiceClient();
    const plan = await savePlan(supabase, validation.value);

    return jsonOk({ plan, message: "Plan enregistré." });
  } catch (error) {
    return handleApiError(error);
  }
}
