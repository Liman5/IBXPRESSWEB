/**
 * IBXpress – Administration IBX AI : ABONNEMENTS.
 *
 * GET  /api/admin/ibx-ai/subscriptions?search=&limit=
 *   → abonnements récents + comptes correspondants + plans (pour l'attribution)
 *
 * POST /api/admin/ibx-ai/subscriptions
 *   { action: "assign", userId | userEmail, planCode | planId, periodDays, reason }
 *   { action: "status", userId, status: active|paused|cancelled|expired, reason }
 *
 * PERMISSIONS (existantes, aucun fichier partagé modifié) :
 *   * consulter → `ai.view`
 *   * attribuer / suspendre / résilier → `ai.manage`
 *
 * Le compte visé est TOUJOURS vérifié en base avant écriture (jamais un
 * identifiant accepté aveuglément). Aucun débit, aucun paiement.
 */

import { HttpError, handleApiError, jsonOk, readJsonBody } from "../../../../lib/http";
import { assertIbxAiEnabled } from "../../../../lib/ibx-ai/flags";
import { listPlans } from "../../../../lib/ibx-ai/subscriptions/plansService";
import {
  assignPlan,
  listSubscriptions,
  searchUserAccounts,
  setSubscriptionStatus,
} from "../../../../lib/ibx-ai/subscriptions/subscriptionService";
import { isIbxAiSubscriptionStatus } from "../../../../lib/ibx-ai/subscriptions/types";
import { createServiceClient, getAdminContext } from "../../../../lib/supabaseServer";

export const dynamic = "force-dynamic";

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

/** Retrouve le compte visé et refuse un identifiant inexistant. */
async function resolveTargetUser(
  supabase: ReturnType<typeof createServiceClient>,
  body: Record<string, unknown>,
): Promise<{ id: string; email: string | null }> {
  const userId = String(body.userId ?? "").trim();
  const userEmail = String(body.userEmail ?? "").trim();

  if (userId) {
    const { data } = await supabase
      .from("profiles")
      .select("id, email")
      .eq("id", userId)
      .maybeSingle();
    if (!data?.id) throw new HttpError(404, "Compte introuvable.");
    return { id: String(data.id), email: typeof data.email === "string" ? data.email : null };
  }

  if (userEmail.length >= 3) {
    const { data } = await supabase
      .from("profiles")
      .select("id, email")
      .ilike("email", userEmail)
      .maybeSingle();
    if (!data?.id) throw new HttpError(404, "Aucun compte ne correspond à cet e-mail.");
    return { id: String(data.id), email: typeof data.email === "string" ? data.email : null };
  }

  throw new HttpError(400, "Indiquez le compte visé (identifiant ou e-mail).");
}

export async function GET(request: Request): Promise<Response> {
  try {
    assertIbxAiEnabled();
    await requireAdminPermission(request, "ai.view");

    const url = new URL(request.url);
    const search = (url.searchParams.get("search") ?? "").trim();
    const limit = Number(url.searchParams.get("limit") ?? "100");

    const supabase = createServiceClient();

    const [subscriptions, plans, accountMatches] = await Promise.all([
      listSubscriptions(supabase, { limit }),
      listPlans(supabase),
      search.length >= 2 ? searchUserAccounts(supabase, search, 8) : Promise.resolve([]),
    ]);

    return jsonOk({ subscriptions, plans, accountMatches });
  } catch (error) {
    return handleApiError(error);
  }
}

export async function POST(request: Request): Promise<Response> {
  try {
    assertIbxAiEnabled();
    const admin = await requireAdminPermission(request, "ai.manage");

    const body = await readJsonBody(request);
    const action = String(body.action ?? "assign");
    const supabase = createServiceClient();
    const target = await resolveTargetUser(supabase, body);

    if (action === "assign") {
      const periodRaw = body.periodDays;
      const periodDays =
        periodRaw === null || periodRaw === undefined || periodRaw === ""
          ? null
          : Math.trunc(Number(periodRaw));

      if (periodDays !== null && (!Number.isFinite(periodDays) || periodDays < 1 || periodDays > 3660)) {
        throw new HttpError(400, "La durée doit être comprise entre 1 et 3660 jours.");
      }

      const subscription = await assignPlan(supabase, {
        userId: target.id,
        planCode: typeof body.planCode === "string" ? body.planCode : null,
        planId: typeof body.planId === "string" ? body.planId : null,
        source: "admin",
        adminId: admin.userId,
        periodDays,
        reason: typeof body.reason === "string" ? body.reason : null,
        notes: typeof body.notes === "string" ? body.notes : null,
      });

      return jsonOk({
        subscription,
        message: `Plan attribué à ${target.email ?? target.id}.`,
      });
    }

    if (action === "status") {
      const status = body.status;
      if (!isIbxAiSubscriptionStatus(status)) {
        throw new HttpError(400, "Statut invalide (active, past_due, paused, cancelled, expired).");
      }
      if (status === "past_due") {
        throw new HttpError(409, "Le statut « en retard » est calculé automatiquement à l'échéance.");
      }

      const subscription = await setSubscriptionStatus(supabase, {
        userId: target.id,
        status,
        adminId: admin.userId,
        reason: typeof body.reason === "string" ? body.reason : null,
      });

      return jsonOk({ subscription, message: `Abonnement mis à jour (${status}).` });
    }

    throw new HttpError(400, "Action inconnue (attendu : assign ou status).");
  } catch (error) {
    return handleApiError(error);
  }
}
