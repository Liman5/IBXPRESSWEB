/**
 * IBXpress – Live shopping : HISTORIQUE DES PERFORMANCES DU VENDEUR.
 *
 * Le vendeur doit pouvoir consulter ses chiffres **même quand il n'est pas en
 * direct** (page membre / espace vendeur). On renvoie donc la liste de SES
 * directs avec, pour chacun, les commandes réellement rattachées.
 *
 * Aucun chiffre inventé : tout vient de `live_sessions` et `orders`.
 * Économie de requêtes : 1 lecture des directs + 1 lecture des commandes.
 */

import { HttpError } from "../http";
import type { ServiceClient } from "../delivery/missionService";
import { assertLiveEnabled } from "./config";
import { loadLiveSeller } from "./service";

type Row = Record<string, unknown>;

function asString(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

export interface LivePerformanceRow {
  id: string;
  title: string;
  status: "live" | "ended" | "blocked";
  startedAt: string;
  endedAt: string | null;
  viewerPeak: number;
  orderCount: number;
  revenue: number;
  discountTotal: number;
  currency: string;
}

export async function listSellerPerformances(
  supabase: ServiceClient,
  userId: string,
  limit = 20,
): Promise<LivePerformanceRow[]> {
  assertLiveEnabled();

  const seller = await loadLiveSeller(supabase, userId);
  if (!seller) throw new HttpError(403, "Espace vendeur requis pour voir vos performances.");

  const { data: lives, error } = await supabase
    .from("live_sessions")
    .select("id, title, status, started_at, ended_at, viewer_peak")
    .eq("seller_id", seller.sellerId)
    .order("started_at", { ascending: false })
    .limit(Math.min(Math.max(1, limit), 50));

  if (error) {
    console.error("[live/performances] lecture live_sessions impossible:", error);
    throw new HttpError(500, "Impossible de charger vos directs pour le moment.");
  }

  const rows = (lives ?? []) as Row[];
  if (rows.length === 0) return [];

  const ids = rows.map((row) => asString(row.id)).filter(Boolean);

  /*
   * Commandes rattachées (migration 96). Si la colonne `live_id` n'existe pas
   * encore, on renvoie simplement des compteurs à zéro : la liste des directs
   * reste consultable, aucune erreur visible.
   */
  const buckets = new Map<string, { count: number; revenue: number; discount: number; currency: string }>();

  if (ids.length > 0) {
    const { data: orders, error: ordersError } = await supabase
      .from("orders")
      .select("live_id, total_amount, discount_amount, status, currency")
      .in("live_id", ids);

    if (ordersError) {
      console.error("[live/performances] lecture orders impossible:", ordersError);
    } else {
      for (const raw of (orders ?? []) as Row[]) {
        const liveId = asString(raw.live_id);
        if (!liveId) continue;

        const status = asString(raw.status).toLowerCase();
        if (status.includes("cancel")) continue;

        const bucket =
          buckets.get(liveId) ?? { count: 0, revenue: 0, discount: 0, currency: asString(raw.currency) || "XOF" };
        bucket.count += 1;
        bucket.revenue += Number(raw.total_amount ?? 0);
        bucket.discount += Number(raw.discount_amount ?? 0);
        buckets.set(liveId, bucket);
      }
    }
  }

  return rows.map((row) => {
    const id = asString(row.id);
    const bucket = buckets.get(id) ?? { count: 0, revenue: 0, discount: 0, currency: "XOF" };
    const status = asString(row.status);
    return {
      id,
      title: asString(row.title) || "Live",
      status: (["live", "ended", "blocked"].includes(status) ? status : "ended") as
        | "live"
        | "ended"
        | "blocked",
      startedAt: asString(row.started_at),
      endedAt: row.ended_at ? asString(row.ended_at) : null,
      viewerPeak: Number(row.viewer_peak ?? 0),
      orderCount: bucket.count,
      revenue: Math.round(bucket.revenue),
      discountTotal: Math.round(bucket.discount),
      currency: bucket.currency,
    };
  });
}
