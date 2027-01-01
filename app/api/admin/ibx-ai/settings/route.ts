/**
 * IBXpress – Administration IBX AI : RÉGLAGES ET COUPURE D'URGENCE.
 *
 * GET  /api/admin/ibx-ai/settings
 *   → état courant (coupe générale, vision, écritures, image) + consommation du
 *     jour (lecture sur `ai_usage_events`) + état des outils et des actions.
 *
 * POST /api/admin/ibx-ai/settings
 *   → { isEnabled?, visionEnabled?, writeEnabled?, imageEnabled?, dailyBudgetUsd?, note? }
 *
 * PERMISSIONS : `ai.view` pour lire, `ai.manage` pour couper.
 * La coupure est EN BASE : elle s'applique côté serveur sans redéploiement
 * (cache de 30 s maximum).
 */

import {configured,cloud} from "../../../../lib/ibx-ai/continuity"
import { HttpError, handleApiError, jsonOk, readJsonBody } from "../../../../lib/http";
import { assertIbxAiEnabled } from "../../../../lib/ibx-ai/flags";
import {
  loadIbxAiSettings,
  resetSettingsCache,
  updateIbxAiSettings,
} from "../../../../lib/ibx-ai/settings";
import { createServiceClient, getAdminContext } from "../../../../lib/supabaseServer";

export const dynamic = "force-dynamic";

async function requirePermission(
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
    const admin=await requirePermission(request, "ai.view");

    const supabase = createServiceClient();
    const settings = await loadIbxAiSettings(supabase);

    const [usageRes, toolsRes, actionsRes,turnsRes] = await Promise.all([
      supabase
        .from("ai_usage_events")
        .select("provider, task, status, tokens_in,tokens_out,latency_ms,cost_estimate_usd")
        .gte("created_at", new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString())
        .limit(500),
      supabase.from("ibx_ai_tool_catalog").select("name, is_enabled"),
      supabase
        .from("ibx_ai_actions")
        .select("id, tool, status, credit_estimate, created_at, executed_at")
        .order("created_at", { ascending: false })
        .limit(30),
      supabase.from("ibx_ai_messages").select("credits,timing:payload->timing").eq("role","assistant")
        .gte("created_at",new Date(Date.now()-86400000).toISOString()).order("created_at",{ascending:false}).limit(500),
    ]);

    const events = (usageRes.data ?? []) as Array<Record<string, unknown>>;
    const byProvider = new Map<string, { calls: number; cost: number; errors: number }>();
    const byTask = new Map<string, { calls: number; cost: number }>();
    let totalCost = 0;
    let errors = 0;

    for (const event of events) {
      const provider = String(event.provider ?? "—");
      const task = String(event.task ?? "—");
      const cost = Number(event.cost_estimate_usd ?? 0) || 0;
      const failed = String(event.status ?? "") !== "ok";

      const providerEntry = byProvider.get(provider) ?? { calls: 0, cost: 0, errors: 0 };
      providerEntry.calls += 1;
      providerEntry.cost += cost;
      if (failed) providerEntry.errors += 1;
      byProvider.set(provider, providerEntry);

      const taskEntry = byTask.get(task) ?? { calls: 0, cost: 0 };
      taskEntry.calls += 1;
      taskEntry.cost += cost;
      byTask.set(task, taskEntry);

      totalCost += cost;
      if (failed) errors += 1;
    }

    const tools = (toolsRes.data ?? []) as Array<Record<string, unknown>>;
    const actions = (actionsRes.data ?? []) as Array<Record<string, unknown>>;

    // This admin-only operation returns aggregates, never account contents.
    const pilot=process.env.IBX_MEMORY_USERS?.split(",").find(id=>/^[a-f0-9-]{36}$/.test(id))
    const memory=configured()&&pilot?await cloud(pilot,{op:"stats"}).catch(()=>null):null;
    const count=await supabase.from("ibx_ai_conversations").select("id",{count:"exact",head:true})
    const turns=(turnsRes.data??[]) as {credits:number;timing?:{firstMs?:number;totalMs?:number}}[]
    function mean(field:"firstMs"|"totalMs"){
      const values=turns.flatMap(t=>typeof t.timing?.[field]==="number"?[t.timing[field]!]:[])
      return values.length?Math.round(values.reduce((n,x)=>n+x,0)/values.length):null
    }
    const times=events.flatMap(x=>typeof x.latency_ms==="number"?[x.latency_ms]:[])
    return jsonOk({
      firstMs:mean("firstMs"),totalMs:mean("totalMs"),sample:turns.length,
      charged:turnsRes.error?null:turns.reduce((n,t)=>n+(t.credits||0),0),
      memory,conversationCount:count.count,latency:times.length?Math.round(times.reduce((a,b)=>a+b,0)/times.length):null,
      tokens:events.some(x=>x.tokens_in!=null||x.tokens_out!=null)?events.reduce((s,x)=>s+Number(x.tokens_in||0)+Number(x.tokens_out||0),0):null,
      settings,
      usage: {
        windowHours: 24,
        calls: events.length,
        errors,
        costEstimateUsd: Number(totalCost.toFixed(4)),
        byProvider: [...byProvider.entries()].map(([provider, value]) => ({ provider, ...value })),
        byTask: [...byTask.entries()]
          .map(([task, value]) => ({ task, ...value }))
          .sort((a, b) => b.calls - a.calls)
          .slice(0, 12),
      },
      tools: { total: tools.length, disabled: tools.filter((tool) => tool.is_enabled === false).length },
      actions: {
        total: actions.length,
        executed: actions.filter((action) => action.status === "executed").length,
        failed: actions.filter((action) => action.status === "failed").length,
        pending: actions.filter((action) => action.status === "prepared").length,
        recent: actions.slice(0, 10).map((action) => ({
          id: String(action.id),
          tool: String(action.tool),
          status: String(action.status),
          credits: Number(action.credit_estimate ?? 0),
          createdAt: (action.created_at as string | null) ?? null,
          executedAt: (action.executed_at as string | null) ?? null,
        })),
      },
    });
  } catch (error) {
    return handleApiError(error);
  }
}

export async function POST(request: Request): Promise<Response> {
  try {
    assertIbxAiEnabled();
    const admin = await requirePermission(request, "ai.manage");

    const body = await readJsonBody(request);
    const supabase = createServiceClient();

    const patch: Parameters<typeof updateIbxAiSettings>[1] = {};

    if (body.isEnabled !== undefined) patch.isEnabled = body.isEnabled === true;
    if (body.visionEnabled !== undefined) patch.visionEnabled = body.visionEnabled === true;
    if (body.writeEnabled !== undefined) patch.writeEnabled = body.writeEnabled === true;
    if (body.imageEnabled !== undefined) patch.imageEnabled = body.imageEnabled === true;
    if (body.note !== undefined) patch.note = typeof body.note === "string" ? body.note : null;

    if (body.dailyBudgetUsd !== undefined) {
      if (body.dailyBudgetUsd === null || body.dailyBudgetUsd === "") {
        patch.dailyBudgetUsd = null;
      } else {
        const parsed = Number(body.dailyBudgetUsd);
        if (!Number.isFinite(parsed) || parsed < 0 || parsed > 100_000) {
          throw new HttpError(400, "Budget invalide (0 à 100 000 USD).");
        }
        patch.dailyBudgetUsd = parsed;
      }
    }

    if (Object.keys(patch).length === 0) {
      throw new HttpError(400, "Aucune modification fournie.");
    }

    const settings = await updateIbxAiSettings(supabase, patch, admin.userId);
    resetSettingsCache();

    return jsonOk({
      settings,
      message: settings.isEnabled
        ? "Réglages IBX AI mis à jour."
        : "IBX AI est maintenant COUPÉ pour tous les comptes : les nouvelles demandes sont refusées côté serveur.",
    });
  } catch (error) {
    return handleApiError(error);
  }
}

