/**
 * IBXpress – Livraison « sur devis » : le vendeur propose, le client accepte
 * (SERVEUR UNIQUEMENT).
 *
 * POURQUOI CE MODULE (spec §7)
 * Quand le vendeur a choisi « sur devis », le client ne doit PAS payer un prix
 * incertain. Le prix suit donc un chemin explicite :
 *
 * quote_requested → le client demande (à la commande)
 * quote_proposed → le vendeur propose un montant
 * quote_confirmed → le client accepte : le montant entre dans le total
 *
 * Tant que le client n'a pas accepté, rien n'est facturé. Chaque étape laisse
 * une trace dans la conversation et prévient l'autre partie.
 */

import { HttpError } from "../http";
import type { ServiceClient } from "../delivery/missionService";
import { notifyChat } from "../chat/notify";
import { formatOrderReference } from "./orderReference";

type DbRow = Record<string, unknown>;

/** Bornes : un devis de livraison reste un montant plausible. */
export const QUOTE_MIN_AMOUNT = 1;
export const QUOTE_MAX_AMOUNT = 10_000_000;

function asString(value: unknown, fallback = ""): string {
  return typeof value === "string" ? value : fallback;
}

function asNullableString(value: unknown): string | null {
  return typeof value === "string" && value.length > 0 ? value : null;
}

function asNumber(value: unknown): number {
  const parsed = typeof value === "number" ? value : Number(value);
  return Number.isFinite(parsed) ? parsed : 0;
}

/** La table `order_deliveries` existe-t-elle ? (migration 56) */
function tableMissing(message: string): boolean {
  return /order_deliveries|does not exist|schema cache/i.test(message);
}

async function loadDelivery(
  supabase: ServiceClient,
  orderId: string,
  sellerId: string,
): Promise<DbRow> {
  const { data, error } = await supabase
    .from("order_deliveries")
    .select("*")
    .eq("order_id", orderId)
    .eq("seller_id", sellerId)
    .maybeSingle();

  if (error) {
    if (tableMissing(error.message ?? "")) {
      throw new HttpError(503, "Le prix de livraison n'est pas encore activé .");
    }
    throw new HttpError(500, `Livraison illisible : ${error.message}`);
  }
  if (!data) throw new HttpError(404, "Aucune livraison n'est enregistrée pour cette commande.");
  return data as DbRow;
}

/** Le vendeur connecté est-il bien LE vendeur de cette ligne ? */
async function requireSellerOwns(
  supabase: ServiceClient,
  sellerId: string,
  userId: string,
): Promise<void> {
  const { data } = await supabase
    .from("seller_profiles")
    .select("id, user_id")
    .eq("id", sellerId)
    .maybeSingle();

  if (!data || String(data.user_id) !== userId) {
    throw new HttpError(403, "Cette livraison ne concerne pas votre boutique.");
  }
}

async function loadOrderBuyer(supabase: ServiceClient, orderId: string): Promise<string> {
  const { data, error } = await supabase
    .from("orders")
    .select("user_id")
    .eq("id", orderId)
    .maybeSingle();

  if (error) throw new HttpError(500, `Commande illisible : ${error.message}`);
  if (!data) throw new HttpError(404, "Commande introuvable.");
  return String(data.user_id);
}

async function loadSellerUserId(supabase: ServiceClient, sellerId: string): Promise<string | null> {
  const { data } = await supabase
    .from("seller_profiles")
    .select("user_id")
    .eq("id", sellerId)
    .maybeSingle();
  return data?.user_id ? String(data.user_id) : null;
}

/** Trace l'étape dans la conversation liée à la commande, et prévient l'autre. */
async function trace(
  supabase: ServiceClient,
  params: {
    orderId: string;
    buyerId: string;
    sellerId: string;
    body: string;
    notifyUserId: string | null;
    notifyAudience: "buyer" | "seller";
    notifyTitle: string;
    notifyBody: string;
  },
): Promise<void> {
  const conversationsRes = await supabase
    .from("conversations")
    .select("id")
    .eq("order_id", params.orderId);

  const conversations = (conversationsRes.data ?? []) as DbRow[];
  const conversationId = conversations.length > 0 ? String(conversations[0].id) : null;

  if (conversationId) {
    const { error } = await supabase.from("messages").insert({
      conversation_id: conversationId,
      sender_id: null,
      sender_role: "system",
      type: "system",
      body: params.body,
      metadata: {
        order: { order_id: params.orderId, reference: formatOrderReference(params.orderId) },
      },
    });

    if (error) console.warn(`[orders] trace de devis non écrite : ${error.message}`);
  }

  if (params.notifyUserId && conversationId) {
    await notifyChat(supabase, {
      userId: params.notifyUserId,
      audience: params.notifyAudience,
      type: "chat_order",
      title: params.notifyTitle,
      body: params.notifyBody,
      conversationId,
      orderId: params.orderId,
    });
  }
}

/**
 * Le VENDEUR propose un prix de livraison.
 * Le montant ne devient payable qu'après acceptation du client.
 */
export async function proposeDeliveryQuote(
  supabase: ServiceClient,
  params: { orderId: string; sellerId: string; userId: string; amount: number },
): Promise<{ amount: number; currency: string; status: string }> {
  await requireSellerOwns(supabase, params.sellerId, params.userId);

  const amount = Math.round(params.amount * 100) / 100;
  if (!Number.isFinite(amount) || amount < QUOTE_MIN_AMOUNT || amount > QUOTE_MAX_AMOUNT) {
    throw new HttpError(400, "Montant de livraison invalide.");
  }

  const delivery = await loadDelivery(supabase, params.orderId, params.sellerId);
  const status = asString(delivery.status, "quote_requested");

  if (status === "quote_confirmed" || status === "selected") {
    throw new HttpError(409, "Cette livraison a déjà un prix accepté.");
  }
  if (status === "cancelled") {
    throw new HttpError(409, "Cette livraison a été annulée.");
  }

  const { data, error } = await supabase
    .from("order_deliveries")
    .update({
      status: "quote_proposed",
      quote_amount: amount,
      quote_proposed_at: new Date().toISOString(),
      quote_proposed_by: params.userId,
    })
    .eq("order_id", params.orderId)
    .eq("seller_id", params.sellerId)
    .select("*")
    .maybeSingle();

  if (error) throw new HttpError(500, `Proposition impossible : ${error.message}`);
  if (!data) throw new HttpError(500, "La proposition n'a pas pu être enregistrée.");

  const updated = data as DbRow;
  const currency = asString(updated.currency, "XOF");
  const buyerId = await loadOrderBuyer(supabase, params.orderId);
  const reference = formatOrderReference(params.orderId);

  await trace(supabase, {
    orderId: params.orderId,
    buyerId,
    sellerId: params.sellerId,
    body: `Le vendeur propose ${amount.toLocaleString("fr-FR")} ${currency} pour la livraison de la commande ${reference} — à accepter par le client.`,
    notifyUserId: buyerId,
    notifyAudience: "buyer",
    notifyTitle: "Prix de livraison proposé",
    notifyBody: `${amount.toLocaleString("fr-FR")} ${currency} — à accepter pour la commande ${reference}.`,
  });

  return { amount, currency, status: "quote_proposed" };
}

/**
 * Le CLIENT accepte le prix proposé : c'est SEULEMENT ici que le montant entre
 * dans le total de la commande (spec §7 : jamais un prix incertain facturé).
 */
export async function acceptDeliveryQuote(
  supabase: ServiceClient,
  params: { orderId: string; sellerId: string; userId: string },
): Promise<{ amount: number; currency: string; totalAmount: number }> {
  const delivery = await loadDelivery(supabase, params.orderId, params.sellerId);

  const buyerId = await loadOrderBuyer(supabase, params.orderId);
  if (buyerId !== params.userId) {
    throw new HttpError(403, "Seul le client de cette commande peut accepter ce prix.");
  }
  if (asString(delivery.status) !== "quote_proposed") {
    throw new HttpError(409, "Aucun prix de livraison n'est en attente d'acceptation.");
  }

  const quoteAmount = asNumber(delivery.quote_amount);
  if (quoteAmount <= 0) {
    throw new HttpError(409, "Le prix proposé est invalide : demandez au vendeur de le renvoyer.");
  }

  const currency = asString(delivery.currency, "XOF");

  const { error: updateError } = await supabase
    .from("order_deliveries")
    .update({
      status: "quote_confirmed",
      amount: quoteAmount,
      quote_validated_at: new Date().toISOString(),
    })
    .eq("order_id", params.orderId)
    .eq("seller_id", params.sellerId);

  if (updateError) throw new HttpError(500, `Acceptation impossible : ${updateError.message}`);

  // Le total de la commande intègre enfin cette livraison.
  const orderRes = await supabase
    .from("orders")
    .select("total_amount, currency")
    .eq("id", params.orderId)
    .maybeSingle();

  if (orderRes.error) throw new HttpError(500, `Commande illisible : ${orderRes.error.message}`);

  const currentTotal = asNumber(orderRes.data?.total_amount);
  const totalAmount = Math.round((currentTotal + quoteAmount) * 100) / 100;

  const { error: orderError } = await supabase
    .from("orders")
    .update({ total_amount: totalAmount })
    .eq("id", params.orderId);

  if (orderError) {
    console.warn(`[orders] total non mis à jour après acceptation : ${orderError.message}`);
  }

  const reference = formatOrderReference(params.orderId);
  const sellerUserId = await loadSellerUserId(supabase, params.sellerId);

  await trace(supabase, {
    orderId: params.orderId,
    buyerId,
    sellerId: params.sellerId,
    body: `Le client a accepté ${quoteAmount.toLocaleString("fr-FR")} ${currency} de frais de livraison pour la commande ${reference}.`,
    notifyUserId: sellerUserId,
    notifyAudience: "seller",
    notifyTitle: "Prix de livraison accepté",
    notifyBody: `Le client accepte ${quoteAmount.toLocaleString("fr-FR")} ${currency} — commande ${reference}.`,
  });

  return { amount: quoteAmount, currency, totalAmount };
}

/**
 * Le CLIENT refuse le prix proposé : le devis repart en attente, et le vendeur
 * peut proposer un autre montant. Rien n'a jamais été facturé à ce stade.
 */
export async function declineDeliveryQuote(
  supabase: ServiceClient,
  params: { orderId: string; sellerId: string; userId: string; reason: string | null },
): Promise<{ status: string; amount: null; currency: string }> {
  const delivery = await loadDelivery(supabase, params.orderId, params.sellerId);
  const currency = asString(delivery.currency, "XOF");

  const buyerId = await loadOrderBuyer(supabase, params.orderId);
  if (buyerId !== params.userId) {
    throw new HttpError(403, "Seul le client de cette commande peut refuser ce prix.");
  }
  if (asString(delivery.status) !== "quote_proposed") {
    throw new HttpError(409, "Aucun prix de livraison n'est en attente de votre réponse.");
  }

  const proposed = asNumber(delivery.quote_amount);
  const reason =
    typeof params.reason === "string" && params.reason.trim().length > 0
      ? params.reason.trim().slice(0, 300)
      : null;

  /**
   * Le devis repart en attente : le montant proposé est CONSERVÉ (`quote_amount`)
   * pour que le vendeur retrouve sa dernière proposition, mais il ne compte
   * jamais dans le total tant qu'il n'est pas accepté.
   */
  const { error } = await supabase
    .from("order_deliveries")
    .update({ status: "quote_requested" })
    .eq("order_id", params.orderId)
    .eq("seller_id", params.sellerId);

  if (error) throw new HttpError(500, `Refus impossible : ${error.message}`);

  const reference = formatOrderReference(params.orderId);
  const sellerUserId = await loadSellerUserId(supabase, params.sellerId);

  await trace(supabase, {
    orderId: params.orderId,
    buyerId,
    sellerId: params.sellerId,
    body: reason
      ? `Le client a refusé le prix de livraison de ${proposed.toLocaleString("fr-FR")} ${currency} (commande ${reference}) — motif : ${reason}`
      : `Le client a refusé le prix de livraison de ${proposed.toLocaleString("fr-FR")} ${currency} (commande ${reference}).`,
    notifyUserId: sellerUserId,
    notifyAudience: "seller",
    notifyTitle: "Prix de livraison refusé",
    notifyBody: `Le client refuse ${proposed.toLocaleString("fr-FR")} ${currency} — vous pouvez proposer un autre montant.`,
  });

  return { status: "quote_requested", amount: null, currency };
}
