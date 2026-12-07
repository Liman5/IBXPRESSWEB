/**
 * IBXpress – SCÈNE PUBLIQUE de la page internationale (lecture seule).
 *
 * GET /api/international → { gradient, scene }
 *
 * Ne renvoie QUE la version PUBLIÉE : le brouillon du studio n'est jamais
 * exposé. Aucune authentification : c'est un contenu public, comme la page.
 */

import { handleApiError, jsonOk } from "../../lib/http";
import { createServiceClient } from "../../lib/supabaseServer";

export const dynamic = "force-dynamic";

export async function GET(): Promise<Response> {
  try {
    const { data } = await createServiceClient()
      .from("international_settings")
      .select("gradient_start, gradient_middle, gradient_end, published")
      .eq("id", "international")
      .maybeSingle();

    const row = (data ?? {}) as Record<string, unknown>;
    return jsonOk({
      gradient: [
        typeof row.gradient_start === "string" ? row.gradient_start : "#f7c7c7",
        typeof row.gradient_middle === "string" ? row.gradient_middle : "#fbdddd",
        typeof row.gradient_end === "string" ? row.gradient_end : "#ffffff",
      ],
      scene: (row.published as Record<string, unknown> | null) ?? { layers: [], strips: [] },
    });
  } catch (error) {
    return handleApiError(error);
  }
}
