/**
 * IBXpress – Administration : commandes anormales (E8). SERVEUR UNIQUEMENT.
 *
 * LECTURE : `listOrderHealthForAdmin` croise commandes, lignes, livraisons et
 * missions, puis délègue le diagnostic au module PUR `orderHealth`.
 *
 * SUPPRESSION : `deleteOrderSafely` re-vérifie TOUT côté serveur (jamais la
 * décision du navigateur), refuse dès qu'une trace d'argent ou de logistique
 * existe, puis supprime la commande. Les lignes filles partent en cascade
 * (`order_items`, `order_deliveries`, `delivery_codes`) ; une mission bloquerait
 * la suppression au niveau de la base (`ON DELETE RESTRICT`).
 */

import { HttpError } from "../http";
import type { ServiceClient } from "../delivery/missionService";
import { assessOrderHealth, type OrderHealthResult } from "./orderHealth";

type DbRow = Record<string, unknown>;

function str(value: unknown, fallback = ""): string {
  return typeof value === "string" ? value : fallback;
}

function num(value: unknown): number {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : 0;
}

function nullable(value: unknown): string | null {
  return typeof value === "string" && value.length > 0 ? value : null;
}

export interface AdminOrderHealthRow {
  orderId: string;
  reference: string;
  createdAt: string | null;
  status: string;
  paymentStatus: string;
  currency: string;
  totalAmount: number;
  itemsAmount: number;
  itemsCount: number;
  deliveryModes: string[];
  missionIds: string[];
  buyerId: string | null;
  health: OrderHealthResult;
}

const MAX_ORDERS = 60;

/**
 * File « à vérifier » : uniquement les commandes qui présentent au moins un
 * problème. Les 60 plus récentes sont analysées (lecture bornée, pas de scan
 * complet de la table).
 */
export async function listOrderHealthForAdmin(supabase: ServiceClient): Promise<{
  rows: AdminOrderHealthRow[];
  scanned: number;
  available: boolean;
}> {
  const ordersRes = await supabase
    .from("orders")
    .select(
      "id, user_id, status, payment_status, total_amount, discount_amount, currency, created_at, delivery_method, cod_expected_amount, wallet_transaction_id",
    )
    .order("created_at", { ascending: false })
    .limit(MAX_ORDERS);

  if (ordersRes.error) {
    return { rows: [], scanned: 0, available: false };
  }

  const orders = (ordersRes.data ?? []) as DbRow[];
  if (orders.length === 0) return { rows: [], scanned: 0, available: true };

  const orderIds = orders.map((row) => str(row.id));

  const [itemsRes, deliveriesRes, missionsRes] = await Promise.all([
    supabase.from("order_items").select("order_id, total_price").in("order_id", orderIds),
    supabase
      .from("order_deliveries")
      .select("order_id, mode, amount, price_kind, status")
      .in("order_id", orderIds),
    supabase.from("delivery_orders").select("id, order_id, status").in("order_id", orderIds),
  ]);

  const itemsByOrder = new Map<string, { amount: number; count: number }>();
  if (!itemsRes.error) {
    for (const row of (itemsRes.data ?? []) as DbRow[]) {
      const key = str(row.order_id);
      const current = itemsByOrder.get(key) ?? { amount: 0, count: 0 };
      itemsByOrder.set(key, {
        amount: current.amount + num(row.total_price),
        count: current.count + 1,
      });
    }
  }

  const deliveriesByOrder = new Map<
    string,
    { mode: string; amount: number | null; priceKind: string; status: string }[]
  >();
  if (!deliveriesRes.error) {
    for (const row of (deliveriesRes.data ?? []) as DbRow[]) {
      const key = str(row.order_id);
      const list = deliveriesByOrder.get(key) ?? [];
      list.push({
        mode: str(row.mode),
        amount: row.amount === null || row.amount === undefined ? null : num(row.amount),
        priceKind: str(row.price_kind, "fixed"),
        status: str(row.status, "selected"),
      });
      deliveriesByOrder.set(key, list);
    }
  }

  const missionsByOrder = new Map<string, { id: string; status: string }[]>();
  if (!missionsRes.error) {
    for (const row of (missionsRes.data ?? []) as DbRow[]) {
      const key = str(row.order_id);
      const list = missionsByOrder.get(key) ?? [];
      list.push({ id: str(row.id), status: str(row.status) });
      missionsByOrder.set(key, list);
    }
  }

  const rows: AdminOrderHealthRow[] = [];

  for (const order of orders) {
    const orderId = str(order.id);
    const items = itemsByOrder.get(orderId) ?? { amount: 0, count: 0 };
    const deliveries = deliveriesByOrder.get(orderId) ?? [];
    const missions = missionsByOrder.get(orderId) ?? [];

    const health = assessOrderHealth({
      id: orderId,
      status: str(order.status, "pending"),
      paymentStatus: str(order.payment_status, "unpaid"),
      createdAt: nullable(order.created_at),
      totalAmount: num(order.total_amount),
      discountAmount: num(order.discount_amount),
      itemsAmount: items.amount,
      deliveries,
      deliveryMethod: nullable(order.delivery_method),
      codExpectedAmount:
        order.cod_expected_amount === null || order.cod_expected_amount === undefined
          ? null
          : num(order.cod_expected_amount),
      walletTransactionId: nullable(order.wallet_transaction_id),
      missions,
    });

    if (health.reasons.length === 0) continue;

    rows.push({
      orderId,
      reference: orderId.slice(0, 8).toUpperCase(),
      createdAt: nullable(order.created_at),
      status: str(order.status, "pending"),
      paymentStatus: str(order.payment_status, "unpaid"),
      currency: str(order.currency, "XOF"),
      totalAmount: num(order.total_amount),
      itemsAmount: items.amount,
      itemsCount: items.count,
      deliveryModes: deliveries.map((delivery) => delivery.mode),
      missionIds: missions.map((mission) => mission.id),
      buyerId: nullable(order.user_id),
      health,
    });
  }

  return { rows, scanned: orders.length, available: true };
}

/* ═══════════════════════════════════════════════════════════════════════════════
 * SUPPRESSION (manuelle, contrôlée)
 *
 * La décision est RE-CALCULÉE ici : un appel forgé depuis le navigateur ne peut
 * pas contourner les règles. La suppression n'est possible que si la commande
 * n'a produit aucun effet (rien d'encaissé, rien d'expédié, rien de récupéré).
 * ═══════════════════════════════════════════════════════════════════════════════ */

export interface DeletedOrderReport {
  orderId: string;
  reference: string;
  /** Lignes filles parties en cascade (contrôle après suppression). */
  remainingItems: number;
  remainingDeliveries: number;
}

export async function deleteOrderSafely(
  supabase: ServiceClient,
  orderId: string,
): Promise<DeletedOrderReport> {
  const orderRes = await supabase
    .from("orders")
    .select(
      "id, status, payment_status, total_amount, discount_amount, created_at, delivery_method, cod_expected_amount, wallet_transaction_id",
    )
    .eq("id", orderId)
    .maybeSingle();

  if (orderRes.error) throw new HttpError(500, `Commande illisible : ${orderRes.error.message}`);
  if (!orderRes.data) throw new HttpError(404, "Commande introuvable.");

  const order = orderRes.data as DbRow;

  const [itemsRes, deliveriesRes, missionsRes] = await Promise.all([
    supabase.from("order_items").select("total_price").eq("order_id", orderId),
    supabase.from("order_deliveries").select("mode, amount, price_kind, status").eq("order_id", orderId),
    supabase.from("delivery_orders").select("id, status").eq("order_id", orderId),
  ]);

  const items = (itemsRes.data ?? []) as DbRow[];
  const deliveries = ((deliveriesRes.data ?? []) as DbRow[]).map((row) => ({
    mode: str(row.mode),
    amount: row.amount === null || row.amount === undefined ? null : num(row.amount),
    priceKind: str(row.price_kind, "fixed"),
    status: str(row.status, "selected"),
  }));
  const missions = ((missionsRes.data ?? []) as DbRow[]).map((row) => ({
    id: str(row.id),
    status: str(row.status),
  }));

  const health = assessOrderHealth({
    id: orderId,
    status: str(order.status, "pending"),
    paymentStatus: str(order.payment_status, "unpaid"),
    createdAt: nullable(order.created_at),
    totalAmount: num(order.total_amount),
    discountAmount: num(order.discount_amount),
    itemsAmount: items.reduce((sum, row) => sum + num(row.total_price), 0),
    deliveries,
    deliveryMethod: nullable(order.delivery_method),
    codExpectedAmount:
      order.cod_expected_amount === null || order.cod_expected_amount === undefined
        ? null
        : num(order.cod_expected_amount),
    walletTransactionId: nullable(order.wallet_transaction_id),
    missions,
  });

  if (!health.deletable) {
    throw new HttpError(409, "Cette commande ne peut pas être supprimée.", {
      blockers: health.blockers,
      reasons: health.reasons,
    });
  }

  /*
   * Suppression de la SEULE ligne `orders` : les enfants partent en cascade.
   * Une mission éventuelle ferait échouer la requête (RESTRICT) — mais les
   * blocages ci-dessus l'ont déjà interdite.
   */
  const { error: deleteError } = await supabase.from("orders").delete().eq("id", orderId);
  if (deleteError) {
    throw new HttpError(500, `Suppression impossible : ${deleteError.message}`);
  }

  /* Contrôle APRÈS coup : aucun orphelin ne doit subsister. */
  const [leftItems, leftDeliveries] = await Promise.all([
    supabase.from("order_items").select("id").eq("order_id", orderId).limit(1),
    supabase.from("order_deliveries").select("id").eq("order_id", orderId).limit(1),
  ]);

  const remainingItems = (leftItems.data ?? []).length;
  const remainingDeliveries = (leftDeliveries.data ?? []).length;

  if (remainingItems > 0 || remainingDeliveries > 0) {
    console.warn(
      `[admin] suppression partielle pour ${orderId} : lignes=${remainingItems} livraisons=${remainingDeliveries}`,
    );
  }

  return {
    orderId,
    reference: orderId.slice(0, 8).toUpperCase(),
    remainingItems,
    remainingDeliveries,
  };
}

