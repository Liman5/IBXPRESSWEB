/**
 * IBXpress – Commandes : service serveur (§20, §33).
 *
 * La création passe par la fonction SQL `public.create_order` (migration 27) :
 *  - elle se déroule dans UNE transaction (commande + lignes + stock) ;
 *  - elle relit les prix en base : un montant envoyé par le client est ignoré ;
 *  - elle échoue entièrement si un article est indisponible ou en stock
 *    insuffisant, ce qui évite les commandes partielles.
 *
 * Aucun paiement n'est déclenché ici : le statut de paiement reste la
 * responsabilité du prestataire choisi par IBXpress (aucun n'est configuré).
 */

import { HttpError } from "../http";
import type { ServiceClient } from "../delivery/missionService";
import {
  describeOrderDatabaseError,
  mapOrderItemRow,
  mapOrderRow,
  type OrderItemView,
  type OrderView,
} from "./orderMappers";
import type { OrderCreateValue } from "./orderValidation";

function assertDbOk(error: { message: string } | null, table: string): void {
  if (error) {
    throw new HttpError(500, `Lecture impossible (${table}) : ${error.message}`);
  }
}

export async function createOrder(
  supabase: ServiceClient,
  params: { userId: string; value: OrderCreateValue },
): Promise<OrderView> {
  const { userId, value } = params;

  const { data, error } = await supabase.rpc("create_order", {
    p_user_id: userId,
    p_items: value.items.map((item) => ({
      productId: item.productId,
      quantity: item.quantity,
    })),
    p_address_id: value.addressId,
    p_payment_method: value.paymentMethod,
    p_note: value.note,
    p_currency: value.currency,
  });

  if (error) {
    const described = describeOrderDatabaseError(error.message);
    throw new HttpError(described.status, described.message);
  }

  const created = Array.isArray(data) ? (data[0] as Record<string, unknown> | undefined) : undefined;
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

export interface OrderBundle {
  order: OrderView;
}

export async function loadOrderBundle(
  supabase: ServiceClient,
  orderId: string,
): Promise<OrderBundle | null> {
  const { data, error } = await supabase.from("orders").select("*").eq("id", orderId).maybeSingle();
  assertDbOk(error, "orders");
  if (!data) return null;

  const itemsByOrder = await loadItems(supabase, [orderId]);
  return { order: mapOrderRow(data as Record<string, unknown>, itemsByOrder.get(orderId) ?? []) };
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
  const itemsByOrder = await loadItems(
    supabase,
    rows.map((row) => String(row.id)),
  );

  return rows.map((row) => mapOrderRow(row, itemsByOrder.get(String(row.id)) ?? []));
}

/** Vérifie qu'une adresse appartient bien à l'acheteur avant de l'attacher. */
export async function isAddressOwnedBy(
  supabase: ServiceClient,
  addressId: string,
  userId: string,
): Promise<boolean> {
  const { data, error } = await supabase
    .from("addresses")
    .select("id")
    .eq("id", addressId)
    .eq("user_id", userId)
    .maybeSingle();

  assertDbOk(error, "addresses");
  return Boolean(data);
}
