import {
  requireActivePermission,
  createServiceClient,
  assertDbOk,
} from "@/app/lib/supabaseServer";
import {
  jsonOk,
  jsonError,
  handleApiError,
  readJsonBody,
} from "@/app/lib/http";
import {
  invalidSettings,
  initial,
  type Values,
} from "@/app/lib/trust/settings";
import { uuidPattern } from "@/app/lib/trust/legal";
export const dynamic = "force-dynamic";
async function context(req: Request) {
  const user = await requireActivePermission(req, "trust.supervise"),
    db = createServiceClient();
  const staff = await db
    .from("admins")
    .select("level")
    .eq("user_id", user.id)
    .eq("is_active", true)
    .single();
  assertDbOk(staff.error, "administration");
  return { db, user, owner: staff.data?.level === "owner" };
}
export async function GET(req: Request) {
  try {
    const { db, user, owner } = await context(req);
    const [current, draft, history] = await Promise.all([
      db.from("trust_config").select("*").maybeSingle(),
      db
        .from("trust_settings")
        .select("id,author,reason,values_json")
        .eq("status", "pending")
        .maybeSingle(),
      db
        .from("trust_audit")
        .select("id,action,actor,recorded_at,after_state")
        .in("action", [
          "settings.submit",
          "settings.approve",
          "settings.reject",
        ])
        .order("id", { ascending: false })
        .limit(30),
    ]);
    for (const r of [current, draft, history])
      assertDbOk(r.error, "paramètres");
    return jsonOk({
      current: current.data?.values_json ?? initial,
      id: current.data?.id ?? null,
      draft: draft.data,
      owner,
      reviewer: draft.data?.author !== user.id,
      enabled: process.env.TRUST_SETTINGS_APPLY === "enabled",
      history: history.data?.map(({ after_state, ...row }) => ({
        ...row,
        reason: after_state.reason,
        status: after_state.status,
      })),
    });
  } catch (e) {
    return handleApiError(e);
  }
}
export async function POST(req: Request) {
  try {
    const { db, user, owner } = await context(req);
    const { action, id, values, reason } = await readJsonBody(req);
    if (
      !["submit", "approve", "reject"].includes(String(action)) ||
      typeof reason !== "string" ||
      reason.trim().length < 10 ||
      reason.length > 500 ||
      (id !== null && (typeof id !== "string" || !uuidPattern.test(id)))
    )
      return jsonError(400, "Référence ou motif incorrect.");
    if (action === "submit" && !owner)
      return jsonError(403, "Réservé au propriétaire.");
    if (action === "approve" && process.env.TRUST_SETTINGS_APPLY !== "enabled")
      return jsonError(403, "Activation verrouillée.");
    if (action !== "reject") {
      let input = values;
      if (action === "approve") {
        const draft = await db
          .from("trust_settings")
          .select("values_json")
          .eq("id", id)
          .eq("status", "pending")
          .single();
        assertDbOk(draft.error, "paramètres");
        input = draft.data?.values_json;
      }
      const error = invalidSettings(input as Values);
      if (error) return jsonError(400, error);
    }
    const r = await db.rpc("trust_configure", {
      p_actor: user.id,
      p_action: action,
      p_version: id,
      p_values: action === "submit" ? values : null,
      p_reason: reason.trim(),
    });
    if (r.error)
      return jsonError(
        409,
        "Révision ou habilitation invalide. Rechargez les paramètres.",
      );
    return jsonOk({ id: r.data });
  } catch (e) {
    return handleApiError(e);
  }
}
