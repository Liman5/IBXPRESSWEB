/**
 * IBXpress – Commandes passées pendant un live (Phase 5).
 *
 * Source de vérité : `orders.live_id`, rempli par `create_order` (migration 96)
 * quand la commande utilise un coupon rattaché à un live. Aucun montant n'est
 * recalculé ici : on lit ce qui a été facturé.
 *
 * Le vendeur propriétaire voit SES commandes ; personne d'autre.
 */

import type { SupabaseClient } from "@supabase/supabase-js";

import { HttpError } from "../http";
import { loadLiveSeller } from "./service";

type ServiceClient = SupabaseClient;

interface Row {
  [key: string]: unknown;
}

export interface LiveOrderItemView {
  productId: string | null;
  name: string;
  quantity: number;
  unitPrice: number;
  totalPrice: number;
}

export interface LiveOrderView {
  id: string;
  createdAt: string;
  status: string;
  totalAmount: number;
  discountAmount: number;
  currency: string;
  promoCode: string | null;
  buyerName: string;
  items: LiveOrderItemView[];
}

export interface LiveOrderSummary {
  orderCount: number;
  itemCount: number;
  revenue: number;
  discountTotal: number;
  currency: string;
}

function asNumber(value: unknown, fallback = 0): number {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : fallback;
}

function asString(value: unknown): string {
  return typeof value === "string" ? value : "";
}

function missingMigration(error: { message?: string } | null | undefined): boolean {
  const message = error?.message ?? "";
  return /live_id|source|column|schema cache/i.test(message);
}

/**
 * Commandes du live + récapitulatif. Réservé au vendeur propriétaire.
 * Un échec de lecture des lignes ne masque jamais la commande elle-même.
 */
export async function listLiveOrders(
  supabase: ServiceClient,
  params: { liveId: string; userId: string },
): Promise<{ orders: LiveOrderView[]; summary: LiveOrderSummary }> {
  const seller = await loadLiveSeller(supabase, params.userId);

  const { data: live, error: liveError } = await supabase
    .from("live_sessions")
    .select("id, seller_id")
    .eq("id", params.liveId)
    .maybeSingle();

  if (liveError) {
    /*
     * Le détail technique reste dans les journaux du serveur ; l'interface
     * affiche un message compréhensible pour le vendeur.
     */
    console.error("[live/orders] lecture live_sessions impossible:", liveError);
    throw new HttpError(
      500,
      "Impossible de charger les ventes du live pour le moment. Réessayez dans un instant.",
    );
  }
  if (!live) throw new HttpError(404, "Ce live n'existe pas.");
  if (!seller || asString(live.seller_id) !== seller.sellerId) {
    throw new HttpError(403, "Seul le vendeur de ce live peut voir ses commandes.");
  }

  const { data, error } = await supabase
    .from("orders")
    .select(
      "id, user_id, status, total_amount, discount_amount, currency, promo_code, created_at",
    )
    .eq("live_id", params.liveId)
    .order("created_at", { ascending: false })
    .limit(200);

  if (error) {
    if (missingMigration(error)) {
      throw new HttpError(
        503,
        "Les ventes du live ne sont pas encore activées (mise à jour de la base requise).",
      );
    }
    console.error("[live/orders] lecture orders impossible:", error);
    throw new HttpError(
      500,
      "Impossible de charger les ventes du live pour le moment. Réessayez dans un instant.",
    );
  }

  const rows = (data ?? []) as Row[];
  const orderIds = rows.map((row) => asString(row.id)).filter(Boolean);
  const buyerIds = Array.from(
    new Set(rows.map((row) => asString(row.user_id)).filter(Boolean)),
  );

  const itemsByOrder = new Map<string, LiveOrderItemView[]>();
  if (orderIds.length > 0) {
    const { data: items } = await supabase
      .from("order_items")
      .select("order_id, product_id, product_name, quantity, unit_price, total_price")
      .in("order_id", orderIds);

    for (const item of (items ?? []) as Row[]) {
      const orderId = asString(item.order_id);
      const list = itemsByOrder.get(orderId) ?? [];
      list.push({
        productId: item.product_id ? asString(item.product_id) : null,
        name: asString(item.product_name),
        quantity: asNumber(item.quantity),
        unitPrice: asNumber(item.unit_price),
        totalPrice: asNumber(item.total_price),
      });
      itemsByOrder.set(orderId, list);
    }
  }

  const namesById = new Map<string, string>();
  if (buyerIds.length > 0) {
    const { data: profiles } = await supabase
      .from("profiles")
      .select("id, full_name")
      .in("id", buyerIds);

    for (const profile of (profiles ?? []) as Row[]) {
      const name = asString(profile.full_name).trim();
      if (name) namesById.set(asString(profile.id), name.slice(0, 40));
    }
  }

  const orders: LiveOrderView[] = rows.map((row) => ({
    id: asString(row.id),
    createdAt: asString(row.created_at),
    status: asString(row.status),
    totalAmount: asNumber(row.total_amount),
    discountAmount: asNumber(row.discount_amount),
    currency: asString(row.currency) || "XOF",
    promoCode: row.promo_code ? asString(row.promo_code) : null,
    buyerName: namesById.get(asString(row.user_id)) ?? "Client",
    items: itemsByOrder.get(asString(row.id)) ?? [],
  }));

  const summary: LiveOrderSummary = {
    orderCount: orders.length,
    itemCount: orders.reduce(
      (sum, order) => sum + order.items.reduce((count, item) => count + item.quantity, 0),
      0,
    ),
    revenue: orders
      .filter((order) => order.status !== "cancelled")
      .reduce((sum, order) => sum + order.totalAmount, 0),
    discountTotal: orders
      .filter((order) => order.status !== "cancelled")
      .reduce((sum, order) => sum + order.discountAmount, 0),
    currency: orders[0]?.currency ?? "XOF",
  };

  return { orders, summary };
}
