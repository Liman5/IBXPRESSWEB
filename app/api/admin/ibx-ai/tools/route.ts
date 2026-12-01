/**
 * IBXpress – Administration IBX AI : OUTILS ET COÛTS.
 *
 * GET  /api/admin/ibx-ai/tools  → catalogue complet (coûts, activation, approbation)
 * POST /api/admin/ibx-ai/tools  → { name, credits?, isEnabled?, requiresApproval?, dailyLimit?, minPlanCode? }
 *
 * Seuls les coûts et l'activation sont modifiables : le NOM et le TYPE d'un
 * outil sont fixés par le code (on ne crée pas un outil depuis l'interface).
 *
 * Permission : `ai.view` pour lire, `ai.settings` pour modifier.
 */

import { HttpError, handleApiError, jsonOk, readJsonBody } from "../../../../lib/http";
import { assertIbxAiEnabled } from "../../../../lib/ibx-ai/flags";
import { loadToolPricing } from "../../../../lib/ibx-ai/tools/pricing";
import { ALL_TOOLS } from "../../../../lib/ibx-ai/tools/registry";
import { createServiceClient, getAdminContext } from "../../../../lib/supabaseServer";

export const dynamic = "force-dynamic";

async function requirePermission(request: Request, permission: string): Promise<void> {
  const context = await getAdminContext(request);
  if (!context) throw new HttpError(403, "Accès réservé à l'administration IBXpress.");
  if (!context.permissions.includes(permission)) {
    throw new HttpError(403, "Votre niveau d'accès ne permet pas cette opération.");
  }
}

export async function GET(request: Request): Promise<Response> {
  try {
    assertIbxAiEnabled();
    await requirePermission(request, "ai.view");

    const supabase = createServiceClient();
    const pricing = await loadToolPricing(supabase);

    /* Le code fait foi pour la liste : un outil retiré du code disparaît ici. */
    const coded = new Set(ALL_TOOLS.map((tool) => tool.name));
    const draftTools = ["products.draft", "chat.draftReply", "invoices.draft"];

    const tools = [...pricing.values()]
      .filter((price) => coded.has(price.name) || draftTools.includes(price.name))
      .map((price) => ({
        ...price,
        implemented: coded.has(price.name) || draftTools.includes(price.name),
      }))
      .sort((a, b) => a.kind.localeCompare(b.kind) || a.name.localeCompare(b.name));

    return jsonOk({ tools, migrated: (await supabase.from("ibx_ai_tool_catalog").select("name").limit(1)).error === null });
  } catch (error) {
    return handleApiError(error);
  }
}

export async function POST(request: Request): Promise<Response> {
  try {
    assertIbxAiEnabled();
    await requirePermission(request, "ai.settings");

    const body = await readJsonBody(request);
    const name = String(body.name ?? "").trim();
    if (!name) throw new HttpError(400, "Nom d'outil manquant.");

    const supabase = createServiceClient();
    const { data: existing } = await supabase
      .from("ibx_ai_tool_catalog")
      .select("name, credits, is_enabled, requires_approval, daily_limit, min_plan_code")
      .eq("name", name)
      .maybeSingle();

    if (!existing) throw new HttpError(404, "Outil inconnu du catalogue.");

    const patch: Record<string, unknown> = {};

    if (body.credits !== undefined) {
      const credits = Math.trunc(Number(body.credits));
      if (!Number.isFinite(credits) || credits < 0 || credits > 1000) {
        throw new HttpError(400, "Le coût doit être compris entre 0 et 1000 crédits.");
      }
      patch.credits = credits;
    }
    if (body.dailyLimit !== undefined) {
      const limit = Math.trunc(Number(body.dailyLimit));
      if (!Number.isFinite(limit) || limit < 0 || limit > 1000) {
        throw new HttpError(400, "La limite journalière doit être comprise entre 0 et 1000.");
      }
      patch.daily_limit = limit;
    }
    if (body.isEnabled !== undefined) patch.is_enabled = body.isEnabled === true;
    if (body.requiresApproval !== undefined) patch.requires_approval = body.requiresApproval === true;
    if (body.minPlanCode !== undefined) {
      const code = String(body.minPlanCode ?? "").trim();
      patch.min_plan_code = code.length > 0 ? code : null;
    }

    if (Object.keys(patch).length === 0) {
      throw new HttpError(400, "Aucune modification fournie.");
    }

    const { error } = await supabase.from("ibx_ai_tool_catalog").update(patch).eq("name", name);
    if (error) throw new HttpError(500, `Mise à jour impossible : ${error.message}`);

    return jsonOk({ message: "Outil mis à jour.", tool: { name, ...patch } });
  } catch (error) {
    return handleApiError(error);
  }
}
