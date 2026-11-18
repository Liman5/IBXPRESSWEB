/**
 * IBXpress – Livraison : HISTORIQUE des expéditions d'un vendeur (SERVEUR).
 *
 * Une expédition terminée ne disparaît pas de l'espace vendeur : elle est
 * conservée avec sa date, son mode, son prix et le nom du client. C'est la
 * mémoire de son activité (litiges, comptabilité, questions des clients).
 *
 * Lecture seule, autorisation par propriété (`seller_id` = vendeur connecté).
 */

import { assertDbOk } from "../supabaseServer";
import type { ServiceClient } from "./missionService";
import { asNullableString, asNumber, asString, type DbRow } from "./mappers";
import { DELIVERY_MODE_LABELS, type DeliveryMode } from "./constants";

/** Statuts d'une expédition TERMINÉE. */
const CLOSED_STATUSES = ["delivered", "cancelled", "returned_to_seller", "failed"] as const;

const MAX_HISTORY = 60;

export interface SellerDeliveryHistoryItem {
  missionId: string;
  orderId: string;
  status: string;
  mode: string;
  modeLabel: string;
  createdAt: string | null;
  deliveredAt: string | null;
  customerName: string | null;
  dropoffCity: string | null;
  deliveryFee: number | null;
  currency: string;
  sellerAmount: number | null;
  driverAmount: number | null;
}

export async function listSellerDeliveryHistory(
  supabase: ServiceClient,
  sellerId: string,
): Promise<SellerDeliveryHistoryItem[]> {
  const { data, error } = await supabase
    .from("delivery_orders")
    .select(
      "id, order_id, status, mode, created_at, delivered_at, dropoff_city, dropoff_contact_name, delivery_fee, currency, seller_amount, driver_amount",
    )
    .eq("seller_id", sellerId)
    .in("status", CLOSED_STATUSES as unknown as string[])
    .order("created_at", { ascending: false })
    .limit(MAX_HISTORY);

  if (error) {
    console.warn("[delivery-api] historique vendeur indisponible :", error.message);
    return [];
  }

  return ((data ?? []) as DbRow[]).map((row) => {
    const mode = asString(row.mode, "");
    return {
      missionId: asString(row.id),
      orderId: asString(row.order_id),
      status: asString(row.status, ""),
      mode,
      modeLabel: DELIVERY_MODE_LABELS[mode as DeliveryMode] ?? mode,
      createdAt: asNullableString(row.created_at),
      deliveredAt: asNullableString(row.delivered_at),
      customerName: asNullableString(row.dropoff_contact_name),
      dropoffCity: asNullableString(row.dropoff_city),
      deliveryFee: asNumber(row.delivery_fee),
      currency: asString(row.currency, "XOF"),
      sellerAmount: asNumber(row.seller_amount),
      driverAmount: asNumber(row.driver_amount),
    };
  });
}
