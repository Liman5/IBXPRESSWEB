import {
  createServiceClient,
  requireAdmin,
} from "../../../../lib/supabaseServer";
import {
  handleApiError,
  jsonError,
  jsonOk,
  readJsonBody,
} from "../../../../lib/http";
export async function GET(request: Request) {
  try {
    await requireAdmin(request);
    const db = createServiceClient();
    const page = Math.max(
      0,
      Number(new URL(request.url).searchParams.get("page")) || 0,
    );
    const [issues, history, heartbeat] = await Promise.all([
      db
        .from("ads_incidents")
        .select("*")
        .order("starts_at")
        .order("id")
        .order("issue")
        .range(50 * page, 50 * page + 49),
      db
        .from("ads_interventions")
        .select("*")
        .order("id", { ascending: false })
        .range(50 * page, 50 * page + 49),
      db
        .from("ads_rotation_state")
        .select("last_success")
        .eq("id", 1)
        .maybeSingle(),
    ]);
    if (issues.error || history.error || heartbeat.error)
      return jsonError(
        503,
        "Supervision indisponible. Vérifiez les migrations 152 et 155.",
      );
    return jsonOk({
      issues: issues.data,
      history: history.data,
      tick: heartbeat.data?.last_success,
    });
  } catch (e) {
    return handleApiError(e);
  }
}
export async function POST(request: Request) {
  try {
    const user = await requireAdmin(request),
      db = createServiceClient(),
      body = await readJsonBody(request);
    const note =
      typeof body.note === "string" ? body.note.trim().slice(0, 500) : "";
    const { data } = await db
      .from("banner_campaigns")
      .select("id")
      .eq("id", body.id)
      .maybeSingle();
    if (!data || !note) return jsonError(400, "Campagne ou note manquante.");
    const { error } = await db
      .from("ads_interventions")
      .insert({
        campaign_id: data.id,
        actor: user.id,
        action: "Intervention",
        note,
      });
    if (error) throw error;
    return jsonOk({ saved: true });
  } catch (e) {
    return handleApiError(e);
  }
}
