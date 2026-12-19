/**
 * IBXpress – Commandes : service serveur (§20, §33).
 *
 * La création passe par la fonction SQL `public.create_order` (migration 27) :
 * - elle se déroule dans UNE transaction (commande + lignes + stock) ;
 * - elle relit les prix en base : un montant envoyé par le client est ignoré ;
 * - elle échoue entièrement si un article est indisponible ou en stock
 * insuffisant, ce qui évite les commandes partielles.
 *
 * Aucun paiement n'est déclenché ici : le statut de paiement reste la
 * responsabilité du prestataire choisi par IBXpress (aucun n'est configuré).
 */

import { HttpError } from "../http";
import { internationalOrderIds } from "./deliveryWording";
import type { ServiceClient } from "../delivery/missionService";
import {
  describeOrderDatabaseError,
  mapOrderDeliveryRow,
  mapOrderItemRow,
  mapOrderRow,
  type OrderDeliveryView,
  type OrderItemView,
  type OrderView,
} from "./orderMappers";
import type { OrderCreateValue } from "./orderValidation";
import { loadPickupInstructions } from "./orderPickupService";
import { buildOrderSummary, type OrderSummary } from "./orderSummary";

function assertDbOk(error: { message: string } | null, table: string): void {
  if (error) {
    throw new HttpError(500, `Lecture impossible (${table}) : ${error.message}`);
  }
}

/**
 * La base signale-t-elle que `create_order` n'accepte pas encore le code promo ?
 * (migration 47 non exécutée : la fonction à 7 arguments n'existe pas.)
 */
function isPromoArgumentMissing(error: { code?: string; message?: string } | null): boolean {
  if (!error) return false;
  const code = error.code ?? "";
  const message = error.message ?? "";
  return (
    code === "PGRST202" ||
    (/create_order/i.test(message) && /(could not find|schema cache)/i.test(message))
  );
}

export async function createOrder(
  supabase: ServiceClient,
  params: { userId: string; value: OrderCreateValue },
): Promise<OrderView> {
  const { userId, value } = params;

  const baseArgs = {
    p_user_id: userId,
    p_items: value.items.map((item) => ({
      productId: item.productId,
      quantity: item.quantity,
    })),
    p_address_id: value.addressId,
    p_payment_method: value.paymentMethod,
    p_note: value.note,
    p_currency: value.currency,
  };

  let { data, error } = await supabase.rpc("create_order", {
    ...baseArgs,
    // Seul le CODE est transmis : la remise est validée et calculée en base
    // (migration 47), jamais fournie par le client.
    p_promo_code: value.promoCode,
  });

  /**
   * Migration 47 pas encore appliquée : une commande SANS code promo doit
   * continuer de fonctionner exactement comme avant (aucune régression). Avec
   * un code, on refuse clairement au lieu de laisser passer une commande dont
   * la remise serait ignorée.
   */
  if (isPromoArgumentMissing(error as { code?: string; message?: string } | null)) {
    if (value.promoCode) {
      throw new HttpError(409, "Les codes promo ne sont pas encore activés sur la plateforme .");
    }

    const retry = await supabase.rpc("create_order", baseArgs);
    data = retry.data;
    error = retry.error;
  }

  if (error) {
    const described = describeOrderDatabaseError(error.message);
    throw new HttpError(described.status, described.message);
  }

  const created = Array.isArray(data)
    ? (data[0] as Record<string, unknown> | undefined)
    : undefined;
  const orderId = created?.order_id ? String(created.order_id) : null;

  if (!orderId) {
    throw new HttpError(500, "La commande a été créée mais son identifiant est introuvable.");
  }

  const bundle = await loadOrderBundle(supabase, orderId);
  if (!bundle) {
    throw new HttpError(500, "La commande a été créée mais reste illisible.");
  }

  return bundle.order;
}

async function loadItems(
  supabase: ServiceClient,
  orderIds: string[],
): Promise<Map<string, OrderItemView[]>> {
  const map = new Map<string, OrderItemView[]>();
  if (orderIds.length === 0) return map;

  for (const id of orderIds) map.set(id, []);

  const { data, error } = await supabase
    .from("order_items")
    .select("*")
    .in("order_id", orderIds)
    .order("created_at", { ascending: true });

  assertDbOk(error, "order_items");

  const rows = (data ?? []) as Array<Record<string, unknown>>;

  /**
   * Photos des produits commandés : lues depuis `products` (le libellé et le prix
   * sont figés dans la ligne de commande, mais l'image reste celle du produit).
   * Les deux clients — web et mobile — reçoivent donc `imageUrl`.
   */
  const productIds = [...new Set(rows.map((row) => String(row.product_id ?? "")).filter(Boolean))];
  const images = new Map<string, string>();
  if (productIds.length > 0) {
    const { data: products } = await supabase
      .from("products")
      .select("id, image_url")
      .in("id", productIds);
    for (const product of products ?? []) {
      const url = typeof product.image_url === "string" ? product.image_url : "";
      if (url) images.set(String(product.id), url);
    }
  }

  for (const row of rows) {
    const item = mapOrderItemRow(row, images.get(String(row.product_id ?? "")) ?? null);
    const list = map.get(item.orderId);
    if (list) list.push(item);
  }

  return map;
}

/**
 * Livraisons enregistrées pour ces commandes (migration 56).
 *
 * Lecture TOLÉRANTE : si la table n'existe pas encore, on renvoie une liste vide
 * au lieu de faire échouer l'affichage d'une commande. Aucune livraison n'est
 * inventée pour autant.
 */
async function loadDeliveries(
  supabase: ServiceClient,
  orderIds: string[],
): Promise<Map<string, OrderDeliveryView[]>> {
  const map = new Map<string, OrderDeliveryView[]>();
  if (orderIds.length === 0) return map;

  const { data, error } = await supabase
    .from("order_deliveries")
    .select("*")
    .in("order_id", orderIds);

  if (error) {
    if (!/order_deliveries|does not exist|schema cache/i.test(error.message ?? "")) {
      console.warn(`[orders] livraisons illisibles : ${error.message}`);
    }
    return map;
  }

  for (const row of (data ?? []) as Record<string, unknown>[]) {
    const orderId = String(row.order_id);
    const list = map.get(orderId) ?? [];
    list.push(mapOrderDeliveryRow(row));
    map.set(orderId, list);
  }

  return map;
}

async function loadInternationalOrders(supabase: ServiceClient, orderIds: string[]): Promise<Set<string>> {
  if (orderIds.length === 0) return new Set();
  const result = await supabase.from("delivery_orders")
    .select("order_id,coverage_level")
    .in("order_id", orderIds)
    .not("status", "in", "(cancelled,failed,returned_to_seller)");
  return internationalOrderIds(result.error ? [] : result.data ?? []);
}

export interface OrderBundle {
  order: OrderView;
  /**
   * E7 — Récapitulatif calculé CÔTÉ SERVEUR : le web et le mobile lisent le même
   * résultat (montant des articles, remise, livraison réglée en ligne, reste à
   * payer à la réception, réconciliation avec le total enregistré).
   */
  summary: OrderSummary;
}

export async function loadOrderBundle(
  supabase: ServiceClient,
  orderId: string,
): Promise<OrderBundle | null> {
  const { data, error } = await supabase.from("orders").select("*").eq("id", orderId).maybeSingle();
  assertDbOk(error, "orders");
  if (!data) return null;

  const [itemsByOrder, deliveriesByOrder, internationalOrders] = await Promise.all([
    loadItems(supabase, [orderId]),
    loadDeliveries(supabase, [orderId]),
    loadInternationalOrders(supabase, [orderId]),
  ]);

  const [order] = await attachPickupInstructions(supabase, [
    {
      ...mapOrderRow(
        data as Record<string, unknown>,
        itemsByOrder.get(orderId) ?? [],
        deliveriesByOrder.get(orderId) ?? [],
      ),
      isInternationalDelivery: internationalOrders.has(orderId),
    },
  ]);

  return {
    order,
    /* Construit depuis la vue déjà mappée : une seule source de vérité. */
    summary: buildOrderSummary({
      currency: order.currency,
      totalAmount: order.totalAmount,
      discountAmount: order.discountAmount,
      paymentStatus: order.paymentStatus,
      codExpectedAmount: order.codExpectedAmount,
      items: order.items.map((item) => ({ lineTotal: item.lineTotal, sellerId: item.sellerId })),
      deliveries: order.deliveries.map((delivery) => ({
        mode: delivery.mode,
        priceKind: delivery.priceKind,
        status: delivery.status,
        amount: delivery.amount,
        currency: delivery.currency,
        sellerId: delivery.sellerId,
      })),
    }),
  };
}

/**
 * E6 — Ajoute « où se présenter » aux commandes en RETRAIT.
 *
 * Une seule requête supplémentaire, et uniquement s'il existe un retrait : les
 * commandes livrées ne paient rien. En cas d'échec (table absente, colonne
 * manquante), `pickup` reste `null` et l'affichage retombe sur le texte générique
 * — jamais d'erreur pour une information complémentaire.
 */
async function attachPickupInstructions(
  supabase: ServiceClient,
  views: OrderView[],
): Promise<OrderView[]> {
  const pickupSellerIds = [
    ...new Set(
      views.flatMap((view) =>
        view.deliveries
          .filter((delivery) => delivery.mode === "seller_pickup")
          .map((delivery) => delivery.sellerId),
      ),
    ),
  ];

  if (pickupSellerIds.length === 0) return views;

  const instructions = await loadPickupInstructions(supabase, pickupSellerIds);

  return views.map((view) => {
    const pickup = view.deliveries.find((delivery) => delivery.mode === "seller_pickup");
    if (!pickup) return view;
    return { ...view, pickup: instructions.get(pickup.sellerId) ?? null };
  });
}

export async function listOrdersForUser(
  supabase: ServiceClient,
  userId: string,
  options: { limit?: number } = {},
): Promise<OrderView[]> {
  const { data, error } = await supabase
    .from("orders")
    .select("*")
    .eq("user_id", userId)
    .order("created_at", { ascending: false })
    .limit(options.limit ?? 50);

  assertDbOk(error, "orders");

  const rows = (data ?? []) as Array<Record<string, unknown>>;
  const orderIds = rows.map((row) => String(row.id));
  const [itemsByOrder, deliveriesByOrder, internationalOrders] = await Promise.all([
    loadItems(supabase, orderIds),
    loadDeliveries(supabase, orderIds),
    loadInternationalOrders(supabase, orderIds),
  ]);

  const views = rows.map((row) => ({
    ...mapOrderRow(
      row,
      itemsByOrder.get(String(row.id)) ?? [],
      deliveriesByOrder.get(String(row.id)) ?? [],
    ),
    isInternationalDelivery: internationalOrders.has(String(row.id)),
  }));

  /* E6 — « où se présenter » pour les commandes en retrait (aucune requête sinon). */
  return attachPickupInstructions(supabase, views);
}

/*
 * La vérification d'adresse vit désormais dans `app/lib/addresses/addressService.ts`
 * (`requireCompleteAddress`) : elle contrôle à la fois l'appartenance ET le
 * caractère complet (rue, ville, pays, nom, téléphone). Une seule règle, un seul
 * endroit — c'est ce qui rend une commande réellement expédiable.
 */
