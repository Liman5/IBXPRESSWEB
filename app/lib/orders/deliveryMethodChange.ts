/**
 * IBXpress – Changement de méthode de livraison après la commande (spec §22).
 * SERVEUR UNIQUEMENT.
 *
 * CAS RÉEL : le vendeur a proposé « réseau de livreurs IBXpress » mais aucun
 * livreur n'est disponible. Il bascule sur son équipe, un transporteur externe
 * ou le retrait — sinon la commande reste bloquée.
 *
 * RÈGLES
 *   * seul le vendeur concerné peut changer SA livraison ;
 *   * une commande terminée (livrée, annulée, remboursée) ne change plus ;
 *   * une expédition en cours doit être réglée d'abord (aucun livreur ne doit se
 *     déplacer pour une méthode qui n'existe plus) ;
 *   * le nouveau prix est recalculé par le SERVEUR avec les tarifs du vendeur ;
 *   * le changement est TRACÉ : message dans la conversation + notification.
 */

import { HttpError } from "../http";
import { DELIVERY_MODE_LABELS } from "../delivery/constants";
import { listDeliveryOptions } from "../delivery/deliveryOptionService";
import { optionNeedsQuote } from "../delivery/deliveryOptions";
import type { ServiceClient } from "../delivery/missionService";
import { notifyChat } from "../chat/notify";
import { formatOrderReference } from "./orderReference";

type DbRow = Record<string, unknown>;

/** Libellé d'un mode, sans supposer qu'il est connu (mode inconnu → tel quel). */
function labelFor(mode: string): string {
  const labels = DELIVERY_MODE_LABELS as Record<string, string>;
  return labels[mode] ?? mode;
}

/** Statuts de commande pour lesquels la méthode ne se change plus. */
const ORDER_STATUSES_FROZEN = ["delivered", "cancelled", "refunded"];

export interface MethodChangeResult {
  mode: string;
  label: string;
  amount: number | null;
  currency: string;
  priceKind: string;
  /** Nouveau total de la commande, après remplacement de la livraison. */
  totalAmount: number;
}

/** Destination de livraison d'une adresse enregistrée, pour recalculer le prix. */
async function loadDestination(
  supabase: ServiceClient,
  addressId: string,
): Promise<{ lat: number | null; lng: number | null; city: string | null; countryCode: string | null }> {
  const { data } = await supabase
    .from("addresses")
    .select("lat, lng, city, country")
    .eq("id", addressId)
    .maybeSingle();

  return {
    lat: data?.lat === null || data?.lat === undefined ? null : Number(data.lat),
    lng: data?.lng === null || data?.lng === undefined ? null : Number(data.lng),
    city: typeof data?.city === "string" ? data.city : null,
    countryCode: typeof data?.country === "string" ? data.country : null,
  };
}

/**
 * Le vendeur change la méthode de livraison d'une commande.
 * Le prix suit la nouvelle méthode : il n'est jamais déduit d'un réglage courant.
 */
export async function changeDeliveryMethod(
  supabase: ServiceClient,
  params: { orderId: string; sellerId: string; userId: string; mode: string; reason: string | null },
): Promise<MethodChangeResult> {
  const sellerRes = await supabase
    .from("seller_profiles")
    .select("id, user_id")
    .eq("id", params.sellerId)
    .maybeSingle();

  if (!sellerRes.data || String(sellerRes.data.user_id) !== params.userId) {
    throw new HttpError(403, "Cette commande ne concerne pas votre boutique.");
  }

  const orderRes = await supabase
    .from("orders")
    .select("id, status, total_amount, currency, user_id, address_id")
    .eq("id", params.orderId)
    .maybeSingle();

  if (orderRes.error) throw new HttpError(500, `Commande illisible : ${orderRes.error.message}`);
  if (!orderRes.data) throw new HttpError(404, "Commande introuvable.");

  const order = orderRes.data as DbRow;
  if (ORDER_STATUSES_FROZEN.includes(String(order.status))) {
    throw new HttpError(409, "Cette commande est terminée : sa livraison ne change plus.");
  }
  if (!order.address_id) {
    throw new HttpError(409, "Cette commande n'a pas d'adresse de livraison : recalcul impossible.");
  }

  const missionsRes = await supabase
    .from("delivery_orders")
    .select("id, status")
    .eq("order_id", params.orderId)
    .eq("seller_id", params.sellerId)
    .not("status", "in", "(cancelled,failed,delivered)");

  if ((missionsRes.data ?? []).length > 0) {
    throw new HttpError(
      409,
      "Une expédition est en cours sur cette commande : réglez-la avant de changer de méthode.",
    );
  }

  const existingRes = await supabase
    .from("order_deliveries")
    .select("*")
    .eq("order_id", params.orderId)
    .eq("seller_id", params.sellerId)
    .maybeSingle();

  if (existingRes.error) throw new HttpError(500, `Livraison illisible : ${existingRes.error.message}`);
  if (!existingRes.data) {
    throw new HttpError(404, "Aucune livraison n'est enregistrée pour cette commande.");
  }

  const previous = existingRes.data as DbRow;
  const previousAmount =
    previous.amount === null || previous.amount === undefined ? 0 : Number(previous.amount);
  const previousWeight =
    previous.weight_kg === null || previous.weight_kg === undefined ? null : Number(previous.weight_kg);

  // Le nouveau prix vient du SERVEUR : tarifs du vendeur + distance réelle.
  const { sellers } = await listDeliveryOptions(supabase, {
    sellerIds: [params.sellerId],
    destination: await loadDestination(supabase, String(order.address_id)),
    productAmountBySeller: { [params.sellerId]: 0 },
    weightKg: previousWeight,
    parcelValue: null,
  });

  const option =
    sellers[0]?.options.find((entry) => entry.mode === params.mode && entry.available) ?? null;

  if (!option) {
    throw new HttpError(
      409,
      `Ce vendeur ne propose pas « ${labelFor(params.mode)} » pour cette commande.`,
    );
  }

  const needsQuote = optionNeedsQuote(option);
  const currency = option.currency || String(order.currency ?? "XOF");

  const { error: updateError } = await supabase
    .from("order_deliveries")
    .update({
      mode: option.mode,
      rate_id: option.rateId,
      rate_model: option.rateModel,
      price_kind: option.priceKind,
      amount: needsQuote ? null : option.amount,
      currency,
      distance_km: option.distanceKm,
      breakdown: option.breakdown,
      status: needsQuote ? "quote_requested" : "selected",
      quote_amount: null,
      quote_validated_at: null,
      pricing_source: option.rateModel,
      selected_zone_id: option.zoneId,
      zone_name: option.zoneName,
      seller_configuration_snapshot: sellers[0]?.configurationSnapshot ?? null,
    })
    .eq("order_id", params.orderId)
    .eq("seller_id", params.sellerId);

  if (updateError) {
    throw new HttpError(500, `Changement de méthode impossible : ${updateError.message}`);
  }

  // Total recalculé par différence : les articles ne bougent pas, la livraison
  // est remplacée. Jamais de total négatif.
  const newAmount = needsQuote ? 0 : option.amount ?? 0;
  const totalAmount = Math.max(
    0,
    Math.round((Number(order.total_amount) - previousAmount + newAmount) * 100) / 100,
  );

  const { error: orderError } = await supabase
    .from("orders")
    .update({ total_amount: totalAmount, delivery_method: option.mode })
    .eq("id", params.orderId);

  if (orderError) {
    console.warn(`[orders] total non mis à jour après changement : ${orderError.message}`);
  }

  const reference = formatOrderReference(params.orderId);
  const label = labelFor(option.mode);

  await traceChange(supabase, {
    orderId: params.orderId,
    buyerId: String(order.user_id),
    body: params.reason
      ? `Le vendeur a changé la livraison pour « ${label} » (commande ${reference}) — motif : ${params.reason}`
      : `Le vendeur a changé la livraison pour « ${label} » (commande ${reference}).`,
    notifyTitle: "Livraison modifiée",
    notifyBody: `Nouvelle méthode : ${label}${needsQuote ? " (prix à confirmer)" : ""} — commande ${reference}.`,
  });

  return {
    mode: option.mode,
    label,
    amount: needsQuote ? null : option.amount,
    currency,
    priceKind: option.priceKind,
    totalAmount,
  };
}

/** Trace du changement dans la conversation liée à la commande. */
async function traceChange(
  supabase: ServiceClient,
  params: { orderId: string; buyerId: string; body: string; notifyTitle: string; notifyBody: string },
): Promise<void> {
  const conversationsRes = await supabase
    .from("conversations")
    .select("id")
    .eq("order_id", params.orderId);

  const rows = (conversationsRes.data ?? []) as DbRow[];
  const conversationId = rows.length > 0 ? String(rows[0].id) : null;
  if (!conversationId) return;

  const { error } = await supabase.from("messages").insert({
    conversation_id: conversationId,
    sender_id: null,
    sender_role: "system",
    type: "system",
    body: params.body,
    metadata: { order: { order_id: params.orderId, reference: formatOrderReference(params.orderId) } },
  });

  if (error) console.warn(`[orders] trace de changement non écrite : ${error.message}`);

  await notifyChat(supabase, {
    userId: params.buyerId,
    audience: "buyer",
    type: "chat_order",
    title: params.notifyTitle,
    body: params.notifyBody,
    conversationId,
    orderId: params.orderId,
  });
}
