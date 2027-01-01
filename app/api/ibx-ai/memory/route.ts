import { cloud, enrolled, safeText } from "../../../lib/ibx-ai/continuity";
import { requireUser, createServiceClient } from "../../../lib/supabaseServer";
import {
  HttpError,
  handleApiError,
  jsonOk,
  readJsonBody,
} from "../../../lib/http";
export async function POST(request: Request) {
  try {
    const { id } = await requireUser(request);
    const b = await readJsonBody(request);
    const op = String(b.op);
    if (!["list", "save", "clear", "forget"].includes(op))
      throw new HttpError(400, "Opération inconnue.");
    if (!enrolled(id) && op === "list")
      return jsonOk({ available: false, facts: [] });
    if (!enrolled(id)) throw new HttpError(403, "Mémoire indisponible pour ce compte.");
    const db = createServiceClient();
    const gate = await db.rpc("consume_rate_limit", {
      p_key: "memory:" + id,
      p_limit: 30,
      p_window_seconds: 60,
    });
    if (!gate.data) throw new HttpError(429, "Réessayez dans un instant.");
    const slot = String(b.slot || "").trim(),
      value = String(b.value || "").trim();
    if (op === "save") {
      if (
        !enrolled(id) ||
        !(
          await db
            .from("ibx_ai_preferences")
            .select("enabled")
            .eq("user_id", id)
            .maybeSingle()
        ).data?.enabled
      )
        throw new HttpError(403, "Activez et enregistrez la mémoire.");
      if (
        !slot ||
        !value ||
        slot.length > 80 ||
        value.length > 512 ||
        safeText(slot + " " + value) !== slot + " " + value
      )
        throw new HttpError(
          400,
          "Indiquez une préférence courte, sans secret.",
        );
    }
    return jsonOk({
      available: true,
      ...(await cloud(id, {
        op,
        slot,
        value,
        offset: Math.max(0, Math.trunc(Number(b.offset) || 0)),
        days: b.days === 30 ? 30 : null,
      })),
    });
  } catch (e) {
    return handleApiError(e);
  }
}
