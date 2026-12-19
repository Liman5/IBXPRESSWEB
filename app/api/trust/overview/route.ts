import {
  requireActivePermission,
  createServiceClient,
  assertDbOk,
} from "@/app/lib/supabaseServer";
import {
  handleApiError,
  jsonError,
  jsonOk,
  readJsonBody,
} from "@/app/lib/http";
export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  try {
    await requireActivePermission(request, "trust.supervise");
    const q = new URL(request.url).searchParams;
    const days = Number(q.get("days") ?? 30),
      offset = Number(q.get("offset") ?? 0);
    if (
      ![7, 30, 90, 365].includes(days) ||
      !Number.isSafeInteger(offset) ||
      offset < 0 ||
      offset > 100000
    )
      return jsonError(400, "Filtre invalide.");
    const since = new Date(Date.now() - days * 86400000).toISOString();
    const db = createServiceClient();
    const agents =
      process.env.TRUST_MEDIATION === "enabled"
        ? await db
            .from("admins")
            .select("user_id,email,level,permissions")
            .eq("is_active", true)
            .order("email")
            .limit(200)
        : null;
    if (agents) assertDbOk(agents.error, "médiateurs");
    const [stats, risk, levels] = await Promise.all([
      db.rpc("trust_overview", { p_since: since }),
      db.rpc("trust_risk_review", { p_since: since }),
      db
        .from("trust_progression")
        .select("id,driver,previous,target,reason,delivery_drivers(full_name)")
        .eq("state", "pending")
        .order("created_at")
        .limit(30),
    ]);
    assertDbOk(risk.error, "rapprochement");
    assertDbOk(levels.error, "progression");
    assertDbOk(stats.error, "indicateurs");
    let query = db
      .from("delivery_disputes")
      .select(
        "id,category,status,created_at,subject,trust_assignee,trust_priority,trust_routing",
      )
      .gte("created_at", since);
    if (q.get("status")) query = query.eq("status", q.get("status")!);
    const filter = q.get("q")?.slice(0, 80).replace(/[%_]/g, "");
    if (filter) query = query.ilike("subject", "%" + filter + "%");
    const r = await query
      .order("trust_priority", { ascending: false })
      .order("created_at", { ascending: false })
      .order("id")
      .range(offset, offset + 20);
    assertDbOk(r.error, "dossiers");
    return jsonOk({
      agents: agents?.data
        ?.filter(
          (a) =>
            a.level === "owner" || a.permissions?.includes("trust.mediate"),
        )
        .map((a) => ({ id: a.user_id, name: a.email })),
      stats: stats.data,
      risk: risk.data,
      levels: levels.data,
      businessEnabled: process.env.TRUST_BUSINESS_KYC === "enabled",
      levelEnabled: process.env.TRUST_LEVELS === "enabled",
      cases: r.data?.slice(0, 20),
      more: (r.data?.length ?? 0) > 20,
    });
  } catch (e) {
    return handleApiError(e);
  }
}

export async function POST(request: Request) {
  try {
    const user = await requireActivePermission(request, "trust.supervise");
    const body = await readJsonBody(request);
    if (
      body.step === "assign" &&
      body.confirm === true &&
      process.env.TRUST_MEDIATION === "enabled"
    ) {
      const r = await createServiceClient().rpc("trust_assign", {
        p_actor: user.id,
        p_case: body.id,
        p_agent: body.agent,
        p_priority: Number(body.priority),
        p_revision: body.revision,
        p_reason: body.reason,
      });
      if (r.error)
        return jsonError(
          409,
          "Attribution refusée. Actualisez la file et vérifiez les rôles.",
        );
      return jsonOk({ recorded: true });
    }
    if (process.env.TRUST_LEVELS !== "enabled")
      return jsonError(403, "Progression désactivée.");
    if (
      body.confirm !== true ||
      typeof body.reason !== "string" ||
      body.reason.length < 10 ||
      typeof body.driver !== "string" ||
      !["submit", "approve", "reject"].includes(String(body.step))
    )
      return jsonError(400, "Vérifiez le dossier et le motif.");
    const r = await createServiceClient().rpc("trust_progress", {
      p_actor: user.id,
      p_action: body.step,
      p_driver: body.driver,
      p_id: body.id || null,
      p_reason: body.reason,
    });
    if (r.error)
      return jsonError(
        409,
        "Vérifiez le niveau, les justificatifs, l’historique et le contrôle indépendant du propriétaire.",
      );
    return jsonOk({ recorded: true });
  } catch (e) {
    return handleApiError(e);
  }
}
