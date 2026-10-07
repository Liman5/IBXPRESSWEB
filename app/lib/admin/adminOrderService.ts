/**
 * IBXpress – Administration : commandes de la plateforme (§20, §30, §33).
 *
 * SERVEUR UNIQUEMENT (service role). L'écran « Commandes » de l'administration
 * doit voir TOUTES les commandes : acheteur, adresse de livraison, lignes par
 * vendeur, expéditions et montants.
 *
 * POURQUOI PAS UNE LECTURE CLIENT (RLS) : côté navigateur, les politiques
 * `orders` / `order_items` se référençaient mutuellement (erreur PostgreSQL
 * 42P17) — y compris pour un administrateur — et l'écran restait vide. Toute la
 * lecture passe donc ici, agrégée côté serveur, sans dépendre d'une politique.
 */

import { assertDbOk } from "../supabaseServer";
import { asNullableString, asNumber, asString, type DbRow } from "../delivery/mappers";
import type { ServiceClient } from "../delivery/missionService";

/** Nombre maximal de commandes renvoyées à l'interface. */
export const ADMIN_ORDERS_PAGE_SIZE = 100;

/**
 * Nombre maximal de lignes lues pour les indicateurs (statuts, chiffre
 * d'affaires). Borne honnête : au-delà, les indicateurs devront passer par un
 * agrégat SQL dédié, jamais par un chiffre inventé.
 */
export const ADMIN_ORDERS_STATS_LIMIT = 500;

/** Statuts pour lesquels la commande est considérée comme engagée (revenu). */
export const ADMIN_REVENUE_STATUSES: readonly string[] = [
  "confirmed",
  "preparing",
  "processing",
  "shipped",
  "in_delivery",
  "delivered",
];

export interface AdminOrderItemView {
  productId: string;
  productName: string;
  quantity: number;
  unitPrice: number;
  lineTotal: number;
  sellerId: string | null;
  sellerName: string | null;
}

export interface AdminOrderMissionView {
  id: string;
  status: string;
  mode: string;
  driverId: string | null;
  driverName: string | null;
  deliveryFee: number | null;
  driverAmount: number | null;
  currency: string;
  createdAt: string;
}

export interface AdminOrderView {
  id: string;
  /** Référence courte affichée à l'administration (8 premiers caractères). */
  reference: string;
  status: string;
  totalAmount: number;
  currency: string;
  paymentMethod: string | null;
  paymentRef: string | null;
  note: string | null;
  createdAt: string;
  updatedAt: string;
  buyer: { id: string; fullName: string | null; email: string | null };
  dropoff: {
    address: string;
    city: string | null;
    countryCode: string | null;
    contactName: string | null;
    contactPhone: string | null;
  } | null;
  items: AdminOrderItemView[];
  /** Montant des articles de la commande (somme des lignes réelles). */
  itemsAmount: number;
  missions: AdminOrderMissionView[];
}

export interface AdminOrdersStats {
  /** Nombre de commandes par statut réel. */
  byStatus: Record<string, number>;
  ordersCount: number;
  /** Somme des montants des commandes engagées (statuts listés ci-dessus). */
  revenue: number;
  currency: string;
  /** `true` si la borne de lecture est atteinte : les indicateurs sont partiels. */
  truncated: boolean;
}

export interface AdminOrdersResult {
  orders: AdminOrderView[];
  stats: AdminOrdersStats;
}

export interface ListAdminOrdersParams {
  /** Filtre statut exact (`pending`, `confirmed`, …). */
  status?: string | null;
  /** Recherche : nom ou e-mail de l'acheteur, ou identifiant UUID exact. */
  search?: string | null;
  limit?: number;
}

const UUID_RE = /^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$/;

/** Acheteurs correspondant à la recherche (nom ou e-mail). */
async function resolveBuyerIds(supabase: ServiceClient, search: string): Promise<string[]> {
  const { data, error } = await supabase
    .from("profiles")
    .select("id")
    .or(`full_name.ilike.%${search}%,email.ilike.%${search}%`)
    .limit(50);

  assertDbOk(error, "profiles");
  return (data ?? []).map((row) => String(row.id));
}

export async function listOrdersForAdmin(
  supabase: ServiceClient,
  params: ListAdminOrdersParams = {},
): Promise<AdminOrdersResult> {
  const limit = Math.min(Math.max(params.limit ?? ADMIN_ORDERS_PAGE_SIZE, 1), 200);

  /* ── 1. Indicateurs (bornés, jamais extrapolés) ─────────────────────────── */
  const statsRes = await supabase
    .from("orders")
    .select("status, total_amount, currency")
    .order("created_at", { ascending: false })
    .limit(ADMIN_ORDERS_STATS_LIMIT);
  assertDbOk(statsRes.error, "orders");

  const statsRows = (statsRes.data ?? []) as DbRow[];
  const byStatus: Record<string, number> = {};
  let revenue = 0;
  let currency = "XOF";
  for (const row of statsRows) {
    const status = asString(row.status, "pending");
    byStatus[status] = (byStatus[status] ?? 0) + 1;
    currency = asString(row.currency, currency);
    if (ADMIN_REVENUE_STATUSES.includes(status)) {
      revenue += asNumber(row.total_amount) ?? 0;
    }
  }

  const stats: AdminOrdersStats = {
    byStatus,
    ordersCount: statsRows.length,
    revenue,
    currency,
    truncated: statsRows.length >= ADMIN_ORDERS_STATS_LIMIT,
  };

  /* ── 2. Sélection des commandes ─────────────────────────────────────────── */
  let query = supabase
    .from("orders")
    .select(
      "id, user_id, address_id, status, total_amount, currency, payment_method, payment_ref, note, created_at, updated_at",
    )
    .order("created_at", { ascending: false })
    .limit(limit);

  if (params.status) query = query.eq("status", params.status);

  const search = typeof params.search === "string" ? params.search.trim() : "";
  if (search.length > 0) {
    const buyerIds = await resolveBuyerIds(supabase, search);
    // Un identifiant complet est cherché exactement ; sinon on filtre sur les
    // acheteurs trouvés (aucune recherche « préfixe » n'est simulée).
    const conditions: string[] = [];
    if (UUID_RE.test(search)) conditions.push(`id.eq.${search}`);
    if (buyerIds.length > 0) conditions.push(`user_id.in.(${buyerIds.join(",")})`);

    if (conditions.length === 0) return { orders: [], stats };
    query = query.or(conditions.join(","));
  }

  const ordersRes = await query;
  assertDbOk(ordersRes.error, "orders");

  const orderRows = (ordersRes.data ?? []) as DbRow[];
  if (orderRows.length === 0) return { orders: [], stats };

  const orderIds = orderRows.map((row) => asString(row.id));
  const userIds = [
    ...new Set(orderRows.map((row) => asString(row.user_id)).filter((id) => id.length > 0)),
  ];
  const addressIds = [
    ...new Set(
      orderRows
        .map((row) => asNullableString(row.address_id))
        .filter((id): id is string => id !== null && id.length > 0),
    ),
  ];

  /* ── 3. Données liées : lignes, acheteurs, adresses, expéditions ────────── */
  const itemsRes = await supabase
    .from("order_items")
    .select("order_id, product_id, product_name, quantity, unit_price, total_price, seller_id")
    .in("order_id", orderIds)
    .order("created_at", { ascending: true });
  assertDbOk(itemsRes.error, "order_items");

  const buyersRes = userIds.length
    ? await supabase.from("profiles").select("id, full_name, email").in("id", userIds)
    : { data: [], error: null };
  assertDbOk(buyersRes.error, "profiles");

  const addressesRes = addressIds.length
    ? await supabase.from("addresses").select("*").in("id", addressIds)
    : { data: [], error: null };
  assertDbOk(addressesRes.error, "addresses");

  const missionsRes = await supabase
    .from("delivery_orders")
    .select(
      "id, order_id, status, mode, driver_id, delivery_fee, driver_amount, currency, created_at",
    )
    .in("order_id", orderIds)
    .order("created_at", { ascending: true });
  assertDbOk(missionsRes.error, "delivery_orders");

  const missionRows = (missionsRes.data ?? []) as DbRow[];
  const itemRows = (itemsRes.data ?? []) as DbRow[];

  const sellerIds = [
    ...new Set(
      itemRows
        .map((row) => asNullableString(row.seller_id))
        .filter((id): id is string => id !== null && id.length > 0),
    ),
  ];
  const driverIds = [
    ...new Set(
      missionRows
        .map((row) => asNullableString(row.driver_id))
        .filter((id): id is string => id !== null && id.length > 0),
    ),
  ];

  const sellersRes = sellerIds.length
    ? await supabase.from("seller_profiles").select("id, shop_name").in("id", sellerIds)
    : { data: [], error: null };
  assertDbOk(sellersRes.error, "seller_profiles");

  const driversRes = driverIds.length
    ? await supabase.from("delivery_drivers").select("id, full_name").in("id", driverIds)
    : { data: [], error: null };
  assertDbOk(driversRes.error, "delivery_drivers");

  const buyerById = new Map(
    ((buyersRes.data ?? []) as DbRow[]).map((row) => [asString(row.id), row]),
  );
  const addressById = new Map(
    ((addressesRes.data ?? []) as DbRow[]).map((row) => [asString(row.id), row]),
  );
  const sellerNameById = new Map(
    ((sellersRes.data ?? []) as DbRow[]).map((row) => [asString(row.id), asString(row.shop_name)]),
  );
  const driverNameById = new Map(
    ((driversRes.data ?? []) as DbRow[]).map((row) => [asString(row.id), asString(row.full_name)]),
  );

  const itemsByOrder = new Map<string, AdminOrderItemView[]>();
  for (const row of itemRows) {
    const orderId = asString(row.order_id);
    const sellerId = asNullableString(row.seller_id);
    const list = itemsByOrder.get(orderId) ?? [];
    list.push({
      productId: asString(row.product_id),
      productName: asString(row.product_name, "(produit supprimé)"),
      quantity: Number(row.quantity ?? 0),
      unitPrice: asNumber(row.unit_price) ?? 0,
      lineTotal: asNumber(row.total_price) ?? 0,
      sellerId,
      sellerName: sellerId ? sellerNameById.get(sellerId) ?? null : null,
    });
    itemsByOrder.set(orderId, list);
  }

  const missionsByOrder = new Map<string, AdminOrderMissionView[]>();
  for (const row of missionRows) {
    const orderId = asString(row.order_id);
    const driverId = asNullableString(row.driver_id);
    const list = missionsByOrder.get(orderId) ?? [];
    list.push({
      id: asString(row.id),
      status: asString(row.status, "created"),
      mode: asString(row.mode, "ibxpress_driver"),
      driverId,
      driverName: driverId ? driverNameById.get(driverId) ?? null : null,
      deliveryFee: asNumber(row.delivery_fee),
      driverAmount: asNumber(row.driver_amount),
      currency: asString(row.currency, "XOF"),
      createdAt: asString(row.created_at),
    });
    missionsByOrder.set(orderId, list);
  }

  const orders: AdminOrderView[] = orderRows.map((row) => {
    const id = asString(row.id);
    const buyerId = asString(row.user_id);
    const buyer = buyerById.get(buyerId);
    const addressId = asNullableString(row.address_id);
    const address = addressId ? addressById.get(addressId) : undefined;
    const items = itemsByOrder.get(id) ?? [];

    return {
      id,
      reference: id.slice(0, 8),
      status: asString(row.status, "pending"),
      totalAmount: asNumber(row.total_amount) ?? 0,
      currency: asString(row.currency, "XOF"),
      paymentMethod: asNullableString(row.payment_method),
      paymentRef: asNullableString(row.payment_ref),
      note: asNullableString(row.note),
      createdAt: asString(row.created_at),
      updatedAt: asString(row.updated_at),
      buyer: {
        id: buyerId,
        fullName: buyer ? asNullableString(buyer.full_name) : null,
        email: buyer ? asNullableString(buyer.email) : null,
      },
      dropoff: address
        ? {
            address: asString(address.street),
            city: asNullableString(address.city),
            countryCode: asNullableString(address.country),
            contactName: asNullableString(address.contact_name),
            contactPhone: asNullableString(address.contact_phone),
          }
        : null,
      items,
      itemsAmount: items.reduce((total, item) => total + item.lineTotal, 0),
      missions: missionsByOrder.get(id) ?? [],
    };
  });

  return { orders, stats };
}
