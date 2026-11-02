/**
 * IBXpress – Statistiques d'un live (après le direct).
 *
 * GET /api/live/{liveId}/stats → vendeur propriétaire uniquement.
 *
 * Aucun chiffre inventé : tout vient de la base (live_sessions) ou des commandes
 * réellement rattachées au live (`orders.live_id`).
 */

import { handleApiError, jsonError, jsonOk } from "../../../../lib/http";
import { createServiceClient, requireUser } from "../../../../lib/supabaseServer";
import { isUuid } from "../../../../lib/live/policy";
import { loadLiveSeller } from "../../../../lib/live/service";
import { listLiveOrders } from "../../../../lib/live/orders";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

interface RouteContext {
  params: Promise<{ liveId: string }>;
}

export async function GET(request: Request, context: RouteContext): Promise<Response> {
  try {
    const { liveId } = await context.params;
    if (!isUuid(liveId)) return jsonError(400, "Identifiant de live invalide.");

    const user = await requireUser(request);
    const supabase = createServiceClient();

    const { data: live, error } = await supabase
      .from("live_sessions")
      .select(
        "id, title, status, started_at, ended_at, viewer_peak, seller_id, currency, size_guide, labels",
      )
      .eq("id", liveId)
      .maybeSingle();

    if (error) return jsonError(500, "Base de données indisponible.");
    if (!live) return jsonError(404, "Ce live n'existe pas.");

    const seller = await loadLiveSeller(supabase, user.id);
    if (!seller || String(live.seller_id) !== seller.sellerId) {
      return jsonError(403, "Seul le vendeur de ce live peut voir ses statistiques.");
    }

    const orders = await listLiveOrders(supabase, { liveId, userId: user.id });

    const startedAt = live.started_at ? String(live.started_at) : null;
    const endedAt = live.ended_at ? String(live.ended_at) : null;
    const durationMinutes =
      startedAt && endedAt
        ? Math.max(0, Math.round((new Date(endedAt).getTime() - new Date(startedAt).getTime()) / 60000))
        : null;

    return jsonOk({
      live: {
        id: String(live.id),
        title: String(live.title ?? ""),
        status: String(live.status ?? ""),
        startedAt,
        endedAt,
        durationMinutes,
        viewerPeak: Number(live.viewer_peak ?? 0),
        currency: String(live.currency ?? "XOF"),
      },
      orders: orders.summary,
      recentOrders: orders.orders.slice(0, 10),
    });
  } catch (err) {
    return handleApiError(err);
  }
}
