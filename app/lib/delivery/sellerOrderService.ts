/**
 * IBXpress – Livraison : commandes à expédier, côté vendeur (SERVEUR UNIQUEMENT).
 *
 * POURQUOI CE MODULE (§6) : pour créer une expédition, le vendeur devait
 * auparavant COLLER l'identifiant UUID de la commande et RETAPER l'adresse de
 * livraison. Résultat concret observé en production : des commandes restaient
 * « pending » sans aucune expédition, donc invisibles pour les livreurs, sans
 * qu'aucun message ne l'explique.
 *
 * Ici, le serveur désigne lui-même les commandes réellement expédiables :
 *  - dont au moins un article appartient AU VENDEUR CONNECTÉ ;
 *  - dont le statut autorise encore une expédition (ORDER_STATUSES_ALLOWING_DELIVERY) ;
 *  - avec l'adresse de livraison de la commande, indispensable au colis.
 *
 * L'adresse du client n'est renvoyée QUE dans ce contexte : côté navigateur, la
 * RLS `addresses_own` l'interdit à tout autre compte.
 */

import { assertDbOk } from "../supabaseServer";
import { ORDER_STATUSES_ALLOWING_DELIVERY, type ServiceClient } from "./missionService";
import { asNullableString, asNumber, asString, type DbRow } from "./mappers";
import type { DeliveryStatus } from "./constants";
import { DELIVERY_MODES } from "./constants";
import type { ShippableOrder, ShippableOrderItem } from "./types";

/** Nombre maximal de commandes renvoyées (les plus récentes d'abord). */
const MAX_SHIPPABLE_ORDERS = 50;

function mapItemRow(row: DbRow): ShippableOrderItem {
  return {
    productId: asString(row.product_id),
    productName: asString(row.product_name),
    quantity: Number(row.quantity ?? 0),
    unitPrice: asNumber(row.unit_price) ?? 0,
    /* Variante achetée (instantané figé dans order_items). */
    variantLabel: asString(row.variant_label),
    variantSku: asString(row.variant_sku),
    /* Image choisie par l'acheteur (migration 133 ; NULL si non requis). */
    selectedImage: asString(row.selected_image),
  };
}

/**
 * Commandes du vendeur connecté qui peuvent encore recevoir une expédition.
 * Les commandes déjà expédiées restent visibles, marquées par `missionId`, afin
 * que l'interface puisse les écarter ou les signaler.
 */
export async function listSellerShippableOrders(
  supabase: ServiceClient,
  sellerId: string,
): Promise<ShippableOrder[]> {
  // 1. Les lignes de commande de CE vendeur (source de l'autorisation).
  const itemsRes = await supabase
    .from("order_items")
    .select("*")
    .eq("seller_id", sellerId)
    .limit(500);
  assertDbOk(itemsRes.error, "order_items");

  const itemsByOrder = new Map<string, ShippableOrderItem[]>();
  for (const row of (itemsRes.data ?? []) as DbRow[]) {
    const orderId = asString(row.order_id);
    if (orderId.length === 0) continue;
    const list = itemsByOrder.get(orderId) ?? [];
    list.push(mapItemRow(row));
    itemsByOrder.set(orderId, list);
  }

  /*
   * IMAGES des articles : UNE seule requête pour tous les produits (aucun N+1),
   * aucune image n'est téléchargée ni réuploadée : on réutilise l'URL R2 déjà
   * enregistrée. Ancienne commande sans image → null (repli côté interface).
   */
  const productIds = [
    ...new Set(
      [...itemsByOrder.values()].flat().map((item) => item.productId).filter(Boolean),
    ),
  ] as string[];

  if (productIds.length > 0) {
    const { data: productRows } = await supabase
      .from("products")
      .select("id, image_url, images")
      .in("id", productIds);

    const imageByProduct = new Map<string, string | null>();
    for (const productRow of (productRows ?? []) as Array<Record<string, unknown>>) {
      const gallery = Array.isArray(productRow.images) ? (productRow.images as string[]) : [];
      imageByProduct.set(
        String(productRow.id),
        (productRow.image_url as string | null) ?? gallery[0] ?? null,
      );
    }

    for (const list of itemsByOrder.values()) {
      for (const item of list) {
        item.imageUrl = imageByProduct.get(item.productId) ?? null;
      }
    }
  }

  const orderIds = [...itemsByOrder.keys()];
  if (orderIds.length === 0) return [];

  // 2. Les commandes encore expédiables.
  const ordersRes = await supabase
    .from("orders")
    .select("id, status, total_amount, currency, address_id, created_at, delivery_method")
    .in("id", orderIds)
    .in("status", [...ORDER_STATUSES_ALLOWING_DELIVERY])
    .order("created_at", { ascending: false })
    .limit(MAX_SHIPPABLE_ORDERS);
  assertDbOk(ordersRes.error, "orders");

  const orders = (ordersRes.data ?? []) as DbRow[];
  if (orders.length === 0) return [];

  const shippableOrderIds = orders.map((row) => asString(row.id));

  // 3. Une expédition existe-t-elle déjà pour ces commandes ?
  const missionsRes = await supabase
    .from("delivery_orders")
    .select("id, order_id, status")
    .eq("seller_id", sellerId)
    .in("order_id", shippableOrderIds);
  assertDbOk(missionsRes.error, "delivery_orders");

  const missionByOrder = new Map<string, { id: string; status: DeliveryStatus }>();
  for (const row of (missionsRes.data ?? []) as DbRow[]) {
    missionByOrder.set(asString(row.order_id), {
      id: asString(row.id),
      status: asString(row.status, "created") as DeliveryStatus,
    });
  }

  /**
   * Livraison choisie par le client au panier (migration 56). Lecture
   * TOLÉRANTE : sans cette table, le vendeur choisit simplement le mode
   * lui-même — rien n'échoue.
   */
  const deliveryByOrder = new Map<string, DbRow>();
  const deliveriesRes = await supabase
    .from("order_deliveries")
    .select("order_id, mode, status, amount, currency")
    .eq("seller_id", sellerId)
    .in("order_id", shippableOrderIds);

  if (!deliveriesRes.error) {
    for (const row of (deliveriesRes.data ?? []) as DbRow[]) {
      deliveryByOrder.set(asString(row.order_id), row);
    }
  }

  /*
   * ═══ E6 — LE RETRAIT N'EST PAS UNE EXPÉDITION ═══════════════════════════════
   *
   * Une commande en retrait chez le vendeur se prépare dans la liste des
   * commandes (code de retrait), jamais dans la file « à expédier ». Elle est
   * écartée ici, côté serveur : le vendeur ne peut donc pas la voir dans son
   * écran d'expédition, même si son statut (`pending` / `confirmed`) la rendait
   * techniquement « expédiable ».
   *
   * Deux sources sont vérifiées : `orders.delivery_method` (legacy, rempli à la
   * création) et `order_deliveries.mode` (choix courant du client).
   */
  const shippableOrders = orders.filter((row) => {
    if (asString(row.delivery_method, "") === DELIVERY_MODES.SELLER_PICKUP) return false;
    const mode = asNullableString(deliveryByOrder.get(asString(row.id))?.mode ?? null);
    return mode !== DELIVERY_MODES.SELLER_PICKUP;
  });
  if (shippableOrders.length === 0) return [];

  // 4. Les adresses de livraison (lecture serveur uniquement).
  const addressIds = [
    ...new Set(
      shippableOrders
        .map((row) => asNullableString(row.address_id))
        .filter((id): id is string => id !== null && id.length > 0),
    ),
  ];

  const addresses = new Map<string, DbRow>();
  if (addressIds.length > 0) {
    const addressesRes = await supabase.from("addresses").select("*").in("id", addressIds);
    assertDbOk(addressesRes.error, "addresses");
    for (const row of (addressesRes.data ?? []) as DbRow[]) addresses.set(asString(row.id), row);
  }

  return shippableOrders.map((row) => {
    const orderId = asString(row.id);
    const items = itemsByOrder.get(orderId) ?? [];
    const address = addresses.get(asNullableString(row.address_id) ?? "") ?? null;
    const mission = missionByOrder.get(orderId) ?? null;
    const delivery = deliveryByOrder.get(orderId) ?? null;

    const sellerAmount = items.reduce(
      (total, item) => total + item.unitPrice * item.quantity,
      0,
    );
    const description = items
      .map((item) => item.productName)
      .filter((name) => name.length > 0)
      .join(", ");

    return {
      orderId,
      status: asString(row.status),
      createdAt: asString(row.created_at),
      totalAmount: asNumber(row.total_amount) ?? sellerAmount,
      currency: asString(row.currency, "XOF"),
      sellerAmount,
      parcelDescription: description.length > 0 ? description : null,
      dropoff: {
        address: address ? asString(address.street) : "",
        city: address ? asNullableString(address.city) : null,
        countryCode: address ? asString(address.country, "TG") : "TG",
        contactName: address ? asNullableString(address.contact_name) : null,
        contactPhone: address ? asNullableString(address.contact_phone) : null,
        lat: address ? asNumber(address.lat) : null,
        lng: address ? asNumber(address.lng) : null,
      },
      items,
      missionId: mission ? mission.id : null,
      missionStatus: mission ? mission.status : null,
      deliveryMode: delivery ? asNullableString(delivery.mode) : null,
      deliveryStatus: delivery ? asNullableString(delivery.status) : null,
      deliveryAmount: delivery ? asNumber(delivery.amount) : null,
      deliveryCurrency: delivery ? asNullableString(delivery.currency) : null,
    };
  });
}
