/**
 * IBXpress – enregistrement des jetons de notification push (migration 31).
 *
 * POST   : enregistre (ou rafraîchit) le jeton Expo de l'appareil connecté.
 * DELETE : désactive le jeton (`?token=…`), par exemple à la déconnexion.
 *
 * Le jeton appartient toujours à l'utilisateur de la session : impossible
 * d'enregistrer un appareil pour quelqu'un d'autre.
 */

import { getQueryParam, handleApiError, jsonError, jsonOk, readJsonBody } from "../../../lib/http";
import { createServiceClient, requireUser } from "../../../lib/supabaseServer";

export const dynamic = "force-dynamic";

const TOKEN_RE = /^(ExponentPushToken|ExpoPushToken)\[[A-Za-z0-9_\-]+\]$/;

export async function POST(request: Request): Promise<Response> {
  try {
    const user = await requireUser(request);
    const payload = await readJsonBody(request);

    const token = typeof payload.token === "string" ? payload.token.trim() : "";
    if (!TOKEN_RE.test(token)) {
      return jsonError(400, "Jeton de notification invalide.");
    }

    const platform =
      payload.platform === "ios" ? "ios" : payload.platform === "web" ? "web" : "android";
    const deviceName =
      typeof payload.deviceName === "string" && payload.deviceName.trim().length > 0
        ? payload.deviceName.trim().slice(0, 80)
        : null;

    const supabase = createServiceClient();
    const { error } = await supabase.from("push_tokens").upsert(
      {
        user_id: user.id,
        token,
        platform,
        device_name: deviceName,
        is_active: true,
        last_seen_at: new Date().toISOString(),
      },
      { onConflict: "user_id,token" },
    );

    if (error) return jsonError(500, `Jeton non enregistré : ${error.message}`);

    // Un appareil peut avoir changé de compte depuis sa dernière inscription.
    await supabase.from("push_tokens").update({is_active:false}).eq("token",token).neq("user_id",user.id).eq("is_active",true);
    return jsonOk({ registered: true }, 201);
  } catch (error) {
    return handleApiError(error);
  }
}

export async function DELETE(request: Request): Promise<Response> {
  try {
    const user = await requireUser(request);
    const token = getQueryParam(request, "token");
    if (!token) return jsonError(400, "Jeton manquant.");

    const supabase = createServiceClient();
    const { error } = await supabase
      .from("push_tokens")
      .update({ is_active: false })
      .eq("user_id", user.id)
      .eq("token", token);

    if (error) return jsonError(500, `Désactivation impossible : ${error.message}`);

    return jsonOk({ disabled: true });
  } catch (error) {
    return handleApiError(error);
  }
}
