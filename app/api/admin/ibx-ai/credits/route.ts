/**
 * IBXpress – Administration IBX AI : CRÉDITS.
 *
 * GET  /api/admin/ibx-ai/credits?search=&userId=
 *   → synthèse des personnes ayant des crédits, et détail d'un compte si demandé.
 * POST /api/admin/ibx-ai/credits
 *   { action:"grant", userId, credits, origin, note, expiresInDays }
 *
 * PERMISSIONS (existantes) : `ai.view` pour lire, `ai.settings` pour créditer.
 * Aucun paiement n'est touché : les crédits IBX AI ne sont pas de l'argent.
 */

import { randomUUID } from "node:crypto";

import { HttpError, handleApiError, jsonOk, readJsonBody } from "../../../../lib/http";
import {
  getCreditOverview,
  grantCredits,
  type CreditOrigin,
} from "../../../../lib/ibx-ai/credits/creditsService";
import { assertIbxAiEnabled } from "../../../../lib/ibx-ai/flags";
import { searchUserAccounts } from "../../../../lib/ibx-ai/subscriptions/subscriptionService";
import { createServiceClient, getAdminContext } from "../../../../lib/supabaseServer";

export const dynamic = "force-dynamic";

const ORIGINS: readonly CreditOrigin[] = ["admin", "bonus", "promo", "purchase", "plan"];

async function requirePermission(request: Request, permission: string): Promise<string> {
  const context = await getAdminContext(request);
  if (!context) throw new HttpError(403, "Accès réservé à l'administration IBXpress.");
  if (!context.permissions.includes(permission)) {
    throw new HttpError(403, "Votre niveau d'accès ne permet pas cette opération.");
  }
  return context.user.id;
}

export async function GET(request: Request): Promise<Response> {
  try {
    assertIbxAiEnabled();
    await requirePermission(request, "ai.view");

    const url = new URL(request.url);
    const search = (url.searchParams.get("search") ?? "").trim();
    const userId = (url.searchParams.get("userId") ?? "").trim();

    const supabase = createServiceClient();

    /* Détail d'un compte précis (solde + historique + lots). */
    if (userId) {
      const detail = await getCreditOverview(supabase, userId);
      return jsonOk({ userId, ...detail });
    }

    const [usageRes, accounts] = await Promise.all([
      supabase
        .from("v_ibx_ai_credit_usage")
        .select("user_id, active_grants, granted_total, consumed_total, available_total")
        .order("available_total", { ascending: false })
        .limit(50),
      search.length >= 2 ? searchUserAccounts(supabase, search, 8) : Promise.resolve([]),
    ]);

    const rows = (usageRes.data ?? []) as Array<Record<string, unknown>>;
    const userIds = rows.map((row) => String(row.user_id));

    const profiles = userIds.length
      ? await supabase.from("profiles").select("id, email, full_name").in("id", userIds)
      : { data: [] as Array<Record<string, unknown>> };

    const profileById = new Map(
      ((profiles.data ?? []) as Array<Record<string, unknown>>).map((row) => [
        String(row.id),
        row,
      ]),
    );

    return jsonOk({
      users: rows.map((row) => {
        const profile = profileById.get(String(row.user_id));
        return {
          userId: String(row.user_id),
          email: (profile?.email as string | null) ?? null,
          fullName: (profile?.full_name as string | null) ?? null,
          activeGrants: Number(row.active_grants ?? 0),
          grantedTotal: Number(row.granted_total ?? 0),
          consumedTotal: Number(row.consumed_total ?? 0),
          availableTotal: Number(row.available_total ?? 0),
        };
      }),
      accountMatches: accounts,
    });
  } catch (error) {
    return handleApiError(error);
  }
}

export async function POST(request: Request): Promise<Response> {
  try {
    assertIbxAiEnabled();
    const adminId = await requirePermission(request, "ai.settings");

    const body = await readJsonBody(request);
    if (String(body.action ?? "") !== "grant") {
      throw new HttpError(400, "Action inconnue (attendu : grant).");
    }

    const userId = String(body.userId ?? "").trim();
    const credits = Math.trunc(Number(body.credits ?? 0));
    const origin = String(body.origin ?? "admin") as CreditOrigin;
    const expiresInDays = Number(body.expiresInDays ?? 0);

    if (!userId) throw new HttpError(400, "Compte visé manquant.");
    if (!Number.isFinite(credits) || credits < 1 || credits > 100_000) {
      throw new HttpError(400, "Le nombre de crédits doit être compris entre 1 et 100 000.");
    }
    if (!ORIGINS.includes(origin)) {
      throw new HttpError(400, "Origine invalide (admin, bonus, promo, purchase, plan).");
    }

    const supabase = createServiceClient();

    /* Le compte doit exister : aucun crédit vers un identifiant inventé. */
    const { data: profile } = await supabase
      .from("profiles")
      .select("id")
      .eq("id", userId)
      .maybeSingle();
    if (!profile?.id) throw new HttpError(404, "Compte introuvable.");

    const expiresAt =
      Number.isFinite(expiresInDays) && expiresInDays > 0
        ? new Date(Date.now() + Math.min(expiresInDays, 366) * 24 * 60 * 60 * 1000).toISOString()
        : null;

    await grantCredits(supabase, {
      userId,
      credits,
      origin,
      expiresAt,
      /* Chaque attribution administrative est unique (traçable et non rejouable). */
      idempotencyKey: `admin:${randomUUID()}`,
      createdBy: adminId,
      note: typeof body.note === "string" ? body.note.slice(0, 300) : "Attribution administrateur",
    });

    const overview = await getCreditOverview(supabase, userId);

    return jsonOk({
      message: `${credits} crédit(s) attribué(s).`,
      balance: overview.balance,
    });
  } catch (error) {
    return handleApiError(error);
  }
}
