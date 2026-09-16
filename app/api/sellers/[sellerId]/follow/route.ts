/**
 * IBXpress – Abonnement à un vendeur (migration 41).
 *
 * POST { following: true|false } → s'abonner ou se désabonner
 * GET                            → savoir si l'utilisateur est abonné + total
 *
 * L'utilisateur est déduit de la session. Un vendeur ne peut pas s'abonner à
 * lui-même.
 */

import { getQueryParam, handleApiError, jsonError, jsonOk, readJsonBody } from "../../../../lib/http";
import { createServiceClient, requireUser } from "../../../../lib/supabaseServer";

export const dynamic = "force-dynamic";

interface RouteContext {
  params: Promise<{ sellerId: string }>;
}

const UUID_RE = /^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$/;

export async function GET(request: Request, context: RouteContext): Promise<Response> {
  try {
    const { sellerId } = await context.params;
    if (!UUID_RE.test(sellerId)) return jsonError(400, "Vendeur invalide.");

    const supabase = createServiceClient();
    const { count } = await supabase
      .from("seller_follows")
      .select("user_id", { count: "exact", head: true })
      .eq("seller_id", sellerId);

    let following = false;
    try {
      const user = await requireUser(request);
      const { data } = await supabase
        .from("seller_follows")
        .select("user_id")
        .eq("seller_id", sellerId)
        .eq("user_id", user.id)
        .maybeSingle();
      following = Boolean(data);
    } catch {
      // Visiteur non connecté : il voit seulement le total.
    }

    return jsonOk({ following, followers: count ?? 0 });
  } catch (error) {
    return handleApiError(error);
  }
}

export async function POST(request: Request, context: RouteContext): Promise<Response> {
  try {
    const user = await requireUser(request);
    const { sellerId } = await context.params;
    if (!UUID_RE.test(sellerId)) return jsonError(400, "Vendeur invalide.");

    const payload = await readJsonBody(request);
    const following = payload.following !== false;

    const supabase = createServiceClient();

    const { data: seller } = await supabase
      .from("seller_profiles")
      .select("id, user_id")
      .eq("id", sellerId)
      .maybeSingle();
    if (!seller) return jsonError(404, "Vendeur introuvable.");
    if (String(seller.user_id) === user.id) {
      return jsonError(400, "Vous ne pouvez pas vous abonner à votre propre boutique.");
    }

    if (following) {
      const { error } = await supabase
        .from("seller_follows")
        .upsert({ user_id: user.id, seller_id: sellerId }, { onConflict: "user_id,seller_id" });
      if (error) return jsonError(500, `Abonnement impossible : ${error.message}`);
    } else {
      const { error } = await supabase
        .from("seller_follows")
        .delete()
        .eq("seller_id", sellerId)
        .eq("user_id", user.id);
      if (error) return jsonError(500, `Désabonnement impossible : ${error.message}`);
    }

    const { count } = await supabase
      .from("seller_follows")
      .select("user_id", { count: "exact", head: true })
      .eq("seller_id", sellerId);

    return jsonOk({ following, followers: count ?? 0 });
  } catch (error) {
    return handleApiError(error);
  }
}
