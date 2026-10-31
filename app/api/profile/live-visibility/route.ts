/**
 * IBXpress – Préférence « apparaître dans le live ».
 *
 * GET  → { show } : la personne accepte-t-elle d'apparaître dans les avatars
 *                    récents et les messages d'arrivée ?
 * POST { show }   → enregistre le choix (compte obligatoire).
 *
 * Cette préférence ne change JAMAIS le compteur de spectateurs : elle masque
 * seulement le nom et la photo.
 */

import { handleApiError, jsonError, jsonOk, readJsonBody } from "../../../lib/http";
import { createServiceClient, requireUser } from "../../../lib/supabaseServer";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function GET(request: Request): Promise<Response> {
  try {
    const user = await requireUser(request);
    const supabase = createServiceClient();

    const { data, error } = await supabase
      .from("profiles")
      .select("show_in_live")
      .eq("id", user.id)
      .maybeSingle();

    // Migration 94 absente : on garde le comportement par défaut (visible).
    if (error) return jsonOk({ show: true, migrationMissing: true });

    return jsonOk({ show: data?.show_in_live !== false });
  } catch (error) {
    return handleApiError(error);
  }
}

export async function POST(request: Request): Promise<Response> {
  try {
    const user = await requireUser(request);
    const payload = await readJsonBody(request);
    const show = payload.show !== false;

    const supabase = createServiceClient();
    const { error } = await supabase
      .from("profiles")
      .update({ show_in_live: show })
      .eq("id", user.id);

    if (error) {
      return jsonError(
        503,
        "Cette préférence nécessite la migration 94 (colonne show_in_live).",
      );
    }

    return jsonOk({ show });
  } catch (error) {
    return handleApiError(error);
  }
}
