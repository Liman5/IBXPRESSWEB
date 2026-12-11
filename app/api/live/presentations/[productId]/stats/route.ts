/**
 * IBXpress – COMPTEURS D'UNE PRÉSENTATION PRODUIT (vues / j'aime).
 *
 * POST /api/live/presentations/{productId}/stats
 *   { viewerKey: string, action: "view" | "like" | "unlike" }
 *   → { views, likes, liked }
 *
 * RÈGLES
 *   * `viewerKey` est un identifiant ALÉATOIRE stocké sur l'appareil : aucune
 *     donnée personnelle, aucun lien avec le compte ;
 *   * une vue / un j'aime ne compte QU'UNE FOIS par appareil (contrainte
 *     UNIQUE en base) : le compteur ne peut pas être gonflé par des appels
 *     répétés ;
 *   * limitation de débit partagée (fail-open) pour éviter le matraquage.
 */

import { handleApiError, jsonError, jsonOk, readJsonBody } from "../../../../../lib/http";
import { createServiceClient } from "../../../../../lib/supabaseServer";
import {
  clientIpFromRequest,
  consumeRateLimit,
  rateLimitKey,
} from "../../../../../lib/live/rateLimit";

export const dynamic = "force-dynamic";

const UUID_RE = /^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$/;
const KEY_RE = /^[A-Za-z0-9_-]{6,80}$/;

interface RouteContext {
  params: Promise<{ productId: string }>;
}

async function counts(
  supabase: ReturnType<typeof createServiceClient>,
  productId: string,
  viewerKey: string,
): Promise<{ views: number; likes: number; liked: boolean }> {
  const [viewsRes, likesRes, mineRes] = await Promise.all([
    supabase
      .from("live_presentation_views")
      .select("id", { count: "exact", head: true })
      .eq("product_id", productId),
    supabase
      .from("live_presentation_likes")
      .select("id", { count: "exact", head: true })
      .eq("product_id", productId),
    supabase
      .from("live_presentation_likes")
      .select("id")
      .eq("product_id", productId)
      .eq("viewer_key", viewerKey)
      .maybeSingle(),
  ]);

  return {
    views: viewsRes.error ? 0 : Number(viewsRes.count ?? 0),
    likes: likesRes.error ? 0 : Number(likesRes.count ?? 0),
    liked: Boolean(mineRes.data),
  };
}

export async function POST(request: Request, context: RouteContext): Promise<Response> {
  try {
    const { productId } = await context.params;
    if (!UUID_RE.test(productId)) return jsonError(400, "Présentation inconnue.");

    const payload = await readJsonBody(request);
    const viewerKey = String(payload.viewerKey ?? "").trim();
    if (!KEY_RE.test(viewerKey)) return jsonError(400, "Identifiant de visiteur invalide.");

    const action = String(payload.action ?? "view");
    if (!["view", "like", "unlike"].includes(action)) {
      return jsonError(400, "Action inconnue.");
    }

    const supabase = createServiceClient();

    const allowed = await consumeRateLimit(
      supabase,
      rateLimitKey(`lps:${action}`, `${productId}:${viewerKey}`),
      20,
      60_000,
    );
    if (!allowed) return jsonError(429, "Trop d'actions. Patientez un instant.");

    /* Le produit doit exister et être actif (aucun compteur sur un produit mort). */
    const { data: product } = await supabase
      .from("products")
      .select("id, is_active")
      .eq("id", productId)
      .maybeSingle();
    if (!product || (product as Record<string, unknown>).is_active !== true) {
      return jsonError(404, "Cette présentation n'est plus disponible.");
    }

    const table =
      action === "view" ? "live_presentation_views" : "live_presentation_likes";

    if (action === "unlike") {
      await supabase
        .from("live_presentation_likes")
        .delete()
        .eq("product_id", productId)
        .eq("viewer_key", viewerKey);
    } else {
      /* `ON CONFLICT DO NOTHING` : une seule ligne par appareil. */
      const { error } = await supabase
        .from(table)
        .upsert(
          { product_id: productId, viewer_key: viewerKey },
          { onConflict: "product_id,viewer_key", ignoreDuplicates: true },
        );
      /* Table absente (migration non appliquée) : on répond des compteurs à 0. */
      if (error && error.code !== "42P01") {
        throw new Error(`Compteur non enregistré : ${error.message}`);
      }
    }

    const values = await counts(supabase, productId, viewerKey);
    return jsonOk(values);
  } catch (error) {
    return handleApiError(error);
  }
}


/**
 * GET /api/live/presentations/{productId}/stats
 *
 * Compteurs SEULS (aucune vue enregistrée) : utilisé par la fiche produit pour
 * afficher « N personnes ont aimé ce produit » sans gonfler le compteur de vues.
 */
export async function GET(_request: Request, context: RouteContext): Promise<Response> {
  try {
    const { productId } = await context.params;
    if (!UUID_RE.test(productId)) return jsonError(400, "Présentation inconnue.");

    const supabase = createServiceClient();
    const values = await counts(supabase, productId, "");
    return jsonOk({ views: values.views, likes: values.likes });
  } catch (error) {
    return handleApiError(error);
  }
}
