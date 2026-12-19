"use client";

/**
 * IBXpress – Commandes et statistiques du vendeur (client web).
 *
 * Lit la base via les politiques RLS existantes :
 *   * `order_items_read`   → le vendeur lit SES lignes de commande ;
 *   * `orders_seller_read` → le vendeur lit les commandes contenant ses articles.
 *
 * Aucune donnée n'est inventée : les montants sont la somme des lignes du vendeur,
 * la note moyenne vient de la table `reviews`, les vues du compteur réel
 * `products.views_count`. Un indicateur sans donnée affiche « — ».
 */

import { supabase } from "../supabaseClient";
import { internationalOrderIds } from "./deliveryWording";

/** Statuts pour lesquels la vente est considérée comme acquise. */
const REVENUE_STATUSES = [
  "paid",
  "preparing",
  "processing",
  "shipped",
  "in_delivery",
  "delivered",
  "confirmed",
];

function num(value) {
  const parsed = typeof value === "number" ? value : Number(value);
  return Number.isFinite(parsed) ? parsed : 0;
}

export async function fetchSellerOrders() {
  if (!supabase) return { ok: false, reason: "configuration" };

  const { data: session } = await supabase.auth.getSession();
  const userId = session?.session?.user?.id;
  if (!userId) return { ok: false, reason: "signed_out" };

  try {
    const sellerRes = await supabase
      .from("seller_profiles")
      .select("id, shop_name")
      .eq("user_id", userId)
      .maybeSingle();

    if (sellerRes.error) return { ok: false, reason: sellerRes.error.message };
    if (!sellerRes.data?.id) return { ok: false, reason: "not_seller" };

    const sellerId = String(sellerRes.data.id);

    // 1) Mes lignes de commande (RLS : seller_id = ma boutique).
    const itemsRes = await supabase.from("order_items").select("*").eq("seller_id", sellerId);
    if (itemsRes.error) return { ok: false, reason: itemsRes.error.message };

    const items = itemsRes.data ?? [];
    const orderIds = [...new Set(items.map((row) => String(row.order_id)))];

    // 2) Les commandes correspondantes.
    const ordersRes =
      orderIds.length > 0
        ? await supabase.from("orders").select("*").in("id", orderIds)
        : { data: [], error: null };

    if (ordersRes.error) return { ok: false, reason: ordersRes.error.message };

    const ordersById = new Map((ordersRes.data ?? []).map((row) => [String(row.id), row]));

    /**
     * Livraison choisie par le client (migration 56) : la RLS n'autorise le
     * vendeur à lire que SES lignes. Lecture tolérante : sans cette table, la
     * commande s'affiche normalement, simplement sans livraison.
     */
    const deliveriesByOrder = new Map();
    if (orderIds.length > 0) {
      const deliveriesRes = await supabase
        .from("order_deliveries")
        .select("order_id, mode, status, amount, currency, quote_amount")
        .eq("seller_id", sellerId)
        .in("order_id", orderIds);

      for (const row of deliveriesRes?.data ?? []) {
        deliveriesByOrder.set(String(row.order_id), {
          mode: String(row.mode ?? ""),
          status: String(row.status ?? ""),
          amount: row.amount === null || row.amount === undefined ? null : Number(row.amount),
          currency: String(row.currency ?? "XOF"),
          quoteAmount:
            row.quote_amount === null || row.quote_amount === undefined
              ? null
              : Number(row.quote_amount),
        });
      }
    }

    const coverage = orderIds.length > 0
      ? await supabase.from("delivery_orders").select("order_id,coverage_level")
          .eq("seller_id", sellerId).in("order_id", orderIds).not("status", "in", "(cancelled,failed,returned_to_seller)")
      : { data: [] };
    const internationalOrders = internationalOrderIds(coverage.data ?? []);

    const orders = orderIds
      .map((orderId) => {
        const order = ordersById.get(orderId);
        if (!order) return null;

        const myItems = items.filter((row) => String(row.order_id) === orderId);

        return {
          id: orderId,
          reference: orderId.slice(0, 8).toUpperCase(),
          status: String(order.status ?? "pending"),
          isInternationalDelivery: internationalOrders.has(orderId),
          total: myItems.reduce((sum, row) => sum + num(row.total_price), 0),
          quantity: myItems.reduce((sum, row) => sum + num(row.quantity), 0),
          product: myItems[0]?.product_name ?? `${myItems.length} article(s)`,
          extraItems: Math.max(myItems.length - 1, 0),
          customer: order.shipping_name ?? order.contact_name ?? "Client IBXpress",
          // Acheteur de la commande (`orders.user_id`) : permet au vendeur de lui
          // écrire. Sans identifiant, aucune conversation ne peut être ouverte.
          buyerId: order.user_id ? String(order.user_id) : null,
          /** Boutique concernée : nécessaire pour proposer un prix de livraison. */
          sellerId,
          /** Livraison choisie par le client : mode, état et prix. */
          delivery: deliveriesByOrder.get(orderId) ?? null,
          date: order.created_at ?? null,
          paymentMethod: order.payment_method ?? null,
          /**
           * DEVISE de la commande : un montant ne doit JAMAIS s'afficher nu.
           * On lit `orders.currency` ; à défaut, FCFA (devise de référence).
           */
          currency: String(order.currency ?? "XOF"),
        };
      })
      .filter(Boolean)
      .sort((a, b) => String(b.date).localeCompare(String(a.date)));

    return { ok: true, sellerId, orders };
  } catch (error) {
    return {
      ok: false,
      reason: error instanceof Error ? error.message : "commandes indisponibles",
    };
  }
}

/** Chiffre d'affaires par mois (6 derniers mois) à partir des vraies commandes. */
export function buildMonthlyRevenue(orders, months = 6) {
  const labels = [
    "Jan", "Fév", "Mar", "Avr", "Mai", "Juin",
    "Juil", "Août", "Sep", "Oct", "Nov", "Déc",
  ];
  const now = new Date();
  const buckets = [];

  for (let index = months - 1; index >= 0; index -= 1) {
    const date = new Date(now.getFullYear(), now.getMonth() - index, 1);
    buckets.push({ month: labels[date.getMonth()], year: date.getFullYear(), value: 0 });
  }

  for (const order of orders ?? []) {
    if (!order.date) continue;
    const date = new Date(order.date);
    const bucket = buckets.find(
      (item) => item.year === date.getFullYear() && item.month === labels[date.getMonth()],
    );
    if (bucket) bucket.value += order.total;
  }

  return buckets;
}

/**
 * Statistiques réelles : commandes, revenus, vues, note, ruptures et courbe
 * mensuelle. Les valeurs absentes restent `null` (affichées « — »), jamais 0
 * présenté comme un résultat.
 */
export async function fetchSellerStats(orders) {
  const list = orders ?? [];
  const paidOrders = list.filter((order) => REVENUE_STATUSES.includes(order.status));

  /*
   * DEVISE des totaux : un chiffre d'affaires n'a pas de sens sans sa devise.
   * Si toutes les commandes payées partagent la même devise, on l'annonce ;
   * sinon `mixedCurrency` est levé et l'interface l'indique explicitement au
   * lieu d'additionner des devises différentes comme si elles étaient égales.
   */
  const currencies = [...new Set(paidOrders.map((order) => order.currency ?? "XOF"))];
  const currency = currencies.length === 1 ? currencies[0] : "XOF";

  return {
    ordersCount: list.length,
    pendingOrders: list.filter((order) => ["pending", "confirmed"].includes(order.status)).length,
    unitsSold: paidOrders.reduce((sum, order) => sum + order.quantity, 0),
    revenue: paidOrders.reduce((sum, order) => sum + order.total, 0),
    currency,
    mixedCurrency: currencies.length > 1,
    monthly: buildMonthlyRevenue(paidOrders, 6),
  };
}

/**
 * Indicateurs produits : vues cumulées (compteur réel), note moyenne issue des
 * avis réels, nombre de ruptures. Renvoie `null` pour un indicateur sans donnée.
 */
export async function fetchProductIndicators(products) {
  const list = products ?? [];
  const productIds = list.map((product) => String(product.id));

  const views = list.reduce((sum, product) => sum + num(product.views_count), 0);
  const outOfStock = list.filter((product) => Number(product.stock ?? 0) <= 0).length;

  let rating = null;
  if (productIds.length > 0 && supabase) {
    const reviewsRes = await supabase.from("reviews").select("rating").in("product_id", productIds);
    const ratings = (reviewsRes?.data ?? [])
      .map((row) => num(row.rating))
      .filter((value) => value > 0);
    if (ratings.length > 0) {
      rating = ratings.reduce((sum, value) => sum + value, 0) / ratings.length;
    }
  }

  return { views, outOfStock, rating };
}
