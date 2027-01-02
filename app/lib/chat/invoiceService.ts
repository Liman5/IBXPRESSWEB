/** Factures du chat, avec validation des montants et des participants côté serveur. */

import { loadSalesCommissionPolicy } from "../salesCommission";
import { HttpError } from "../http";
import { STORAGE_BUCKETS } from "../storage";
import type { ServiceClient } from "../delivery/missionService";
import type { ChatInvoice, ChatInvoiceItem, ChatInvoiceView, ChatPaymentMethod } from "./types";
import { computeInvoiceTotals, INVOICE_LIMITS, invoiceDisplayStatus } from "./validation";
import { addressSnapshot, ensureCompleteAddress } from "../addresses/addressService";
import { formatOrderReference } from "../orders/orderReference";
import { loadConversationAccess, loadSellerUserId } from "./service";
import { isRecipientActive, notifyChat } from "./notify";

type DbRow = Record<string, unknown>;

const DEFAULT_CURRENCY = "XOF";
const DEFAULT_EXPIRY_HOURS = 72;
const MAX_EXPIRY_HOURS = 24 * 14;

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

/** Nombre, ou `null` quand la valeur est absente (jamais 0 à la place de « rien »). */
function asNullableNumber(value: unknown): number | null {
  if (value === null || value === undefined || value === "") return null;
  const parsed = typeof value === "number" ? value : Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

function asIso(value: unknown): string | null {
  if (typeof value !== "string" || value.length === 0) return null;
  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime()) ? null : parsed.toISOString();
}

function asItems(value: unknown): ChatInvoiceItem[] {
  if (!Array.isArray(value)) return [];
  return value.map((entry) => {
    const row = (entry ?? {}) as DbRow;
    return {
      product_id: asNullableString(row.product_id),
      variant_id: asNullableString(row.variant_id),
      name: asString(row.name, "Article"),
      quantity: Math.trunc(asNumber(row.quantity)),
      unit_price: asNumber(row.unit_price),
    };
  });
}

/** Instantané d'adresse enregistré sur la facture (JSONB). */
function asAddressSnapshot(value: unknown): ChatInvoiceView["delivery_address"] {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return null;
  const row = value as DbRow;

  return {
    id: asNullableString(row.id),
    street: asNullableString(row.street),
    city: asNullableString(row.city),
    country: asNullableString(row.country),
    contact_name: asNullableString(row.contact_name),
    contact_phone: asNullableString(row.contact_phone),
    formatted_address: asNullableString(row.formatted_address),
    lat: typeof row.lat === "number" ? row.lat : null,
    lng: typeof row.lng === "number" ? row.lng : null,
    at: asNullableString(row.at),
  };
}

/** Ligne de facture enregistrée → objet du domaine. */
export function mapInvoiceRow(row: DbRow): ChatInvoiceView {
  const status = asString(row.status, "sent") as ChatInvoice["status"];
  const expiresAt = asIso(row.expires_at);

  return {
    invoice_id: String(row.id),
    conversation_id: String(row.conversation_id),
    buyer_id: String(row.buyer_id),
    seller_id: String(row.seller_id),
    product_amount: asNumber(row.product_amount),
    delivery_fee: asNumber(row.delivery_fee),
    discount: asNumber(row.discount),
    additional_fee: asNumber(row.additional_fee),
    total_amount: asNumber(row.total_amount),
    currency: asString(row.currency, DEFAULT_CURRENCY),
    description: asNullableString(row.description),
    status: invoiceDisplayStatus(status, expiresAt),
    expires_at: expiresAt,
    items: asItems(row.items),
    payment_method: (asNullableString(row.payment_method) as ChatPaymentMethod | null) ?? null,
    payment_note: asNullableString(row.payment_note),
    /**
     * Montant ANNONCÉ par le client, dans SA devise (la facture reste en FCFA).
     * `declared_matches` dit si le serveur a reconnu l'équivalence.
     * `null` = aucun montant annoncé (ou migration 68 non exécutée).
     */
    declared_amount: asNullableNumber(row.declared_amount),
    declared_currency: asNullableString(row.declared_currency),
    declared_matches: typeof row.declared_matches === "boolean" ? row.declared_matches : null,
    declared_at: asIso(row.declared_at),
    paid_at: asIso(row.paid_at),
    payment_verified: Boolean(row.wallet_transaction_id),
    order_reference: row.order_id ? orderReference(String(row.order_id)) : null,
    order_id: asNullableString(row.order_id),
    delivery_address: asAddressSnapshot(row.delivery_address),
    created_at: asIso(row.created_at) ?? new Date().toISOString(),
  };
}

/** Référence courte d'une commande, telle qu'affichée partout dans l'app. */
export function orderReference(orderId: string): string {
  return formatOrderReference(orderId);
}

/* ───────────────────────────── Accès ───────────────────────────── */

export interface InvoiceAccess {
  invoice: DbRow;
  /** Côté de l'appelant : `buyer` ou `seller` (jamais deviné du corps). */
  side: "buyer" | "seller";
}

/** Charge une facture SI l'appelant participe à sa conversation. */
export async function loadInvoiceAccess(
  supabase: ServiceClient,
  invoiceId: string,
  userId: string,
): Promise<InvoiceAccess> {
  if (typeof invoiceId !== "string" || invoiceId.trim().length === 0) {
    throw new HttpError(400, "Facture manquante.");
  }

  const { data, error } = await supabase
    .from("chat_invoices")
    .select("*")
    .eq("id", invoiceId)
    .maybeSingle();

  if (error) throw new HttpError(500, `Facture illisible : ${error.message}`);
  if (!data) throw new HttpError(404, "Facture introuvable.");

  const invoice = data as DbRow;
  const { side } = await loadConversationAccess(
    supabase,
    asString(invoice.conversation_id),
    userId,
  );

  // Le côté vient de la conversation : une facture adressée à quelqu'un d'autre
  // reste inaccessible même en connaissant son identifiant.
  const expected = side === "buyer" ? asString(invoice.buyer_id) : null;
  if (expected !== null && expected !== userId) {
    throw new HttpError(403, "Cette facture ne vous appartient pas.");
  }

  return { invoice, side };
}

/* ─────────────────────────── Création ─────────────────────────── */

export interface CreateInvoiceInput {
  items: { productId: string; variantId?: string; quantity: number }[];
  deliveryFee: number;
  additionalFee: number;
  discount: number;
  description: string | null;
  currency: string | null;
  expiresInHours: number | null;
  /**
   * Moyen de règlement prévu, posé par le VENDEUR au moment de la facture.
   * `cash_on_delivery` = « espèces à la remise » : la commande créée à la
   * confirmation partira en `cod_pending` et le livreur encaissera le montant.
   */
  paymentMethod?: ChatPaymentMethod | null;
}

function normalizeItems(raw: unknown): { productId: string; variantId?: string; quantity: number }[] {
  if (!Array.isArray(raw) || raw.length === 0) {
    throw new HttpError(400, "Ajoutez au moins un produit à la facture.");
  }
  if (raw.length > INVOICE_LIMITS.maxItems) {
    throw new HttpError(400, `${INVOICE_LIMITS.maxItems} lignes maximum par facture.`);
  }

  const merged = new Map<string, {productId:string;variantId?:string;quantity:number}>();
  for (const entry of raw) {
    const row = (entry ?? {}) as DbRow;
    const productId = asString(row.productId).trim();
    const quantity = Number(row.quantity);
    const variantId = asString(row.variantId).trim() || undefined;

    if (productId.length === 0) throw new HttpError(400, "Produit manquant dans la facture.");
    if (!Number.isSafeInteger(quantity) || quantity <= 0 || quantity > INVOICE_LIMITS.maxQuantityPerLine) {
      throw new HttpError(400, `Quantité invalide (1 à ${INVOICE_LIMITS.maxQuantityPerLine}).`);
    }

    const key = JSON.stringify([productId,variantId]);
    const count=(merged.get(key)?.quantity??0)+quantity;
    if(count>INVOICE_LIMITS.maxQuantityPerLine) throw new HttpError(400,"Quantité excessive.");
    merged.set(key,{productId,variantId,quantity:count});
  }
  return [...merged.values()];
}

function normalizeAmount(value: number, label: string): number {
  if (!Number.isFinite(value) || value < 0) {
    throw new HttpError(400, `${label} invalide.`);
  }
  return Math.round(value * 100) / 100;
}

/** Devise acceptée seulement si elle est réellement configurée sur la plateforme. */
async function resolveCurrency(supabase: ServiceClient, requested: string | null): Promise<string> {
  const candidate = (requested ?? "").trim().toUpperCase();
  if (!/^[A-Z]{3}$/.test(candidate)) return DEFAULT_CURRENCY;

  const { data } = await supabase
    .from("delivery_countries")
    .select("currency")
    .ilike("currency", candidate)
    .limit(1)
    .maybeSingle();

  return data ? candidate : DEFAULT_CURRENCY;
}

/**
 * Crée une facture dans un fil dont l'appelant est LE VENDEUR.
 * Les prix unitaires viennent du catalogue ; le total est calculé ici.
 */
export async function createInvoice(
  supabase: ServiceClient,
  conversationId: string,
  userId: string,
  input: CreateInvoiceInput,
): Promise<ChatInvoiceView> {
  const { conversation, side } = await loadConversationAccess(supabase, conversationId, userId);
  if (side !== "seller") {
    throw new HttpError(403, "Seul le vendeur peut envoyer une facture.");
  }

  const sellerId = asString(conversation.seller_id);
  const buyerId = asString(conversation.buyer_id);
  const items = normalizeItems(input.items);

  const { data: products, error } = await supabase
    .from("products")
    .select("id, name, price, seller_id, is_active, stock, product_variants(id,option1_value,option2_value,option3_value,price,stock,is_active)")
    .in(
      "id",
      items.map((item) => item.productId),
    );

  if (error) throw new HttpError(500, `Produits illisibles : ${error.message}`);

  const byId = new Map<string, DbRow>(
    ((products ?? []) as DbRow[]).map((row) => [String(row.id), row]),
  );

  const invoiceItems: ChatInvoiceItem[] = [];
  for (const item of items) {
    const product = byId.get(item.productId);
    if (!product) throw new HttpError(404, "Un produit de la facture n'existe plus.");
    if (asString(product.seller_id) !== sellerId) {
      throw new HttpError(403, "Un produit de la facture n'appartient pas à votre boutique.");
    }
    if (product.is_active === false) {
      throw new HttpError(409, `« ${asString(product.name)} » n'est plus en vente.`);
    }

    const variants=(product.product_variants??[]) as DbRow[];
    const variant=variants.find(row=>row.id===item.variantId && row.is_active===true);
    if((variants.length || item.variantId) && !variant) throw new HttpError(409,"Sélectionnez une variante disponible.");
    if(Number((variant??product).stock??0)<item.quantity) throw new HttpError(409,"Stock insuffisant pour cette ligne.");
    const label=variant?[variant.option1_value,variant.option2_value,variant.option3_value].filter(Boolean).join(" / "):"";
    const price=Number(variant?.price??product.price);
    if(!Number.isFinite(price)||price<0) throw new HttpError(409,"Prix du catalogue invalide.");
    invoiceItems.push({
      product_id:String(product.id), variant_id:item.variantId??null,
      name:[asString(product.name,"Article"),label].filter(Boolean).join(" · "),
      quantity:item.quantity, unit_price:Math.round(price*100)/100,
    });
  }

  const deliveryFee = normalizeAmount(input.deliveryFee ?? 0, "Frais de livraison");

  /**
   * PAIEMENT À LA LIVRAISON : il ne porte QUE sur les frais de livraison (le
   * produit se règle sur IBXpress). Sans frais, il n'y a rien à encaisser à la
   * remise : on refuse au lieu d'enregistrer une promesse vide.
   */
  if (input.paymentMethod === "cash_on_delivery" && deliveryFee <= 0) {
    throw new HttpError(
      400,
      "Le paiement à la livraison ne porte que sur les frais de livraison : indiquez-les (champ « Livraison ») pour l'accorder.",
    );
  }
  const additionalFee = normalizeAmount(input.additionalFee ?? 0, "Frais supplémentaires");
  const requestedDiscount = normalizeAmount(input.discount ?? 0, "Remise");
  const { productAmount, totalAmount } = computeInvoiceTotals({
    items: invoiceItems,
    deliveryFee,
    additionalFee,
    discount: requestedDiscount,
  });
  if (totalAmount <= 0 || (input.paymentMethod === "cash_on_delivery" && totalAmount <= deliveryFee)) {
    throw new HttpError(400, "La facture doit conserver un montant positif à régler sur IBXpress.");
  }
  // La remise réellement appliquée est celle qui a servi au calcul (bornée).
  const discount =
    Math.round((productAmount + deliveryFee + additionalFee - totalAmount) * 100) / 100;

  const currency = await resolveCurrency(supabase, input.currency);
  const hours = Math.min(
    Math.max(Math.trunc(input.expiresInHours ?? DEFAULT_EXPIRY_HOURS), 1),
    MAX_EXPIRY_HOURS,
  );
  const expiresAt = new Date(Date.now() + hours * 3600_000).toISOString();

  const description =
    typeof input.description === "string" && input.description.trim().length > 0
      ? input.description.trim().slice(0, INVOICE_LIMITS.maxDescriptionLength)
      : null;

  const { data: created, error: insertError } = await supabase
    .from("chat_invoices")
    .insert({
      conversation_id: conversationId,
      buyer_id: buyerId,
      seller_id: sellerId,
      status: "sent",
      currency,
      product_amount: productAmount,
      delivery_fee: deliveryFee,
      additional_fee: additionalFee,
      discount,
      total_amount: totalAmount,
      description,
      items: invoiceItems,
      expires_at: expiresAt,
      /**
       * Règlement annoncé par le VENDEUR (facultatif) : « espèces à la
       * livraison » arme l'encaissement par le livreur à la remise. Une valeur
       * inconnue n'est jamais enregistrée : on garde NULL.
       */
      payment_method: input.paymentMethod === "cash_on_delivery" ? "cash_on_delivery" : null,
    })
    .select("*")
    .maybeSingle();

  if (insertError)
    throw new HttpError(500, `Création de la facture impossible : ${insertError.message}`);
  if (!created) throw new HttpError(500, "La facture n'a pas pu être créée.");

  const invoice = created as DbRow;
  const invoiceId = String(invoice.id);

  // La carte affichée dans le fil est un message de type `invoice` : il porte
  // l'identifiant de la facture, dont l'état est toujours relu à la source.
  const { data: message, error: messageError } = await supabase
    .from("messages")
    .insert({
      conversation_id: conversationId,
      sender_id: userId,
      sender_role: "seller",
      type: "invoice",
      body: description,
      metadata: {
        invoice: {
          invoice_id: invoiceId,
          product_amount: productAmount,
          delivery_fee: deliveryFee,
          discount,
          additional_fee: additionalFee,
          total_amount: totalAmount,
          currency,
          description,
          status: "sent",
          expires_at: expiresAt,
          items: invoiceItems,
        },
      },
    })
    .select("id")
    .maybeSingle();

  if (messageError) {
    throw new HttpError(
      500,
      `Facture enregistrée mais message illisible : ${messageError.message}`,
    );
  }

  if (message?.id) {
    await supabase
      .from("chat_invoices")
      .update({ message_id: String(message.id) })
      .eq("id", invoiceId);
  }

  await notifyChat(supabase, {
    userId: buyerId,
    audience: "buyer",
    type: "chat_invoice",
    title: "Nouvelle facture",
    body: `${totalAmount.toLocaleString("fr-FR")} ${currency} — à consulter dans la conversation.`,
    conversationId,
    invoiceId,
  });

  return mapInvoiceRow(invoice);
}

/** Factures d'un fil (les participants seulement). */
export async function listInvoices(
  supabase: ServiceClient,
  conversationId: string,
  userId: string,
): Promise<ChatInvoiceView[]> {
  await loadConversationAccess(supabase, conversationId, userId);

  const { data, error } = await supabase
    .from("chat_invoices")
    .select("*")
    .eq("conversation_id", conversationId)
    .order("created_at", { ascending: true })
    .limit(50);

  if (error) throw new HttpError(500, `Factures illisibles : ${error.message}`);
  const invoices = ((data ?? []) as DbRow[]).map(mapInvoiceRow);
  const orderIds = invoices.flatMap((invoice) => invoice.payment_verified && invoice.order_id ? [invoice.order_id] : []);
  if (orderIds.length === 0) return invoices;
  const { data: orders } = await supabase.from("orders").select("id,status").in("id", orderIds);
  const statuses = new Map((orders ?? []).map((order) => [String(order.id), String(order.status)]));
  return invoices.map((invoice) => ({ ...invoice, order_status: statuses.get(invoice.order_id ?? "") ?? null }));
}

/* ─────────────────────── Transitions d'état ─────────────────────── */

/** Message système : visible des deux côtés, jamais signé par une personne. */
async function postSystemMessage(
  supabase: ServiceClient,
  conversationId: string,
  body: string,
  metadata: Record<string, unknown> = {},
): Promise<void> {
  const { error } = await supabase.from("messages").insert({
    conversation_id: conversationId,
    sender_id: null,
    sender_role: "system",
    type: "system",
    body,
    metadata,
  });

  if (error) console.warn(`[chat] message système refusé : ${error.message}`);
}

/** Répercute l'état courant de la facture sur la carte affichée dans le fil. */
async function syncInvoiceMessage(
  supabase: ServiceClient,
  invoice: DbRow,
  status: ChatInvoice["status"],
): Promise<void> {
  const messageId = asNullableString(invoice.message_id);
  if (!messageId) return;

  const { data: message } = await supabase
    .from("messages")
    .select("metadata")
    .eq("id", messageId)
    .maybeSingle();

  const metadata = ((message?.metadata ?? {}) as Record<string, unknown>) ?? {};
  const currentInvoice = (metadata.invoice ?? {}) as Record<string, unknown>;

  const { error } = await supabase
    .from("messages")
    .update({
      metadata: {
        ...metadata,
        invoice: {
          ...currentInvoice,
          invoice_id: String(invoice.id),
          status,
          payment_method: asNullableString(invoice.payment_method),
          payment_note: asNullableString(invoice.payment_note),
          /**
           * Montant annoncé par le client dans SA devise + reconnaissance :
           * la carte de facture peut ainsi afficher « Annoncé : 3,21 $ ».
           */
          declared_amount: asNullableNumber(invoice.declared_amount),
          declared_currency: asNullableString(invoice.declared_currency),
          declared_matches:
            typeof invoice.declared_matches === "boolean" ? invoice.declared_matches : null,
          declared_at: asIso(invoice.declared_at),
          paid_at: asIso(invoice.paid_at),
          payment_verified: Boolean(invoice.wallet_transaction_id),
          order_id: asNullableString(invoice.order_id),
          order_reference: asNullableString(invoice.order_id)
            ? orderReference(asString(invoice.order_id))
            : null,
          delivery_address: asAddressSnapshot(invoice.delivery_address),
        },
      },
      edited_at: new Date().toISOString(),
    })
    .eq("id", messageId);

  if (error) console.warn(`[chat] état de facture non répercuté : ${error.message}`);
}

function describeInvoiceOrderError(message: string): { status: number; message: string } {
  if (/STOCK_INSUFFISANT/i.test(message)) {
    return {
      status: 409,
      message: message.replace(/^.*STOCK_INSUFFISANT:\s*/i, "Stock insuffisant : "),
    };
  }
  if (/PRODUIT_INDISPONIBLE/i.test(message)) {
    return {
      status: 409,
      message: message.replace(/^.*PRODUIT_INDISPONIBLE:\s*/i, "Produit indisponible : "),
    };
  }
  if (/PRODUIT_INTROUVABLE/i.test(message)) {
    return { status: 404, message: "Un produit de la facture n'existe plus." };
  }
  if (/FACTURE_INTERDITE|FACTURE_ETAT/i.test(message)) {
    return { status: 409, message: message.replace(/^.*FACTURE_(INTERDITE|ETAT):\s*/i, "") };
  }
  if (/FACTURE_INVALIDE|FACTURE_INTROUVABLE/i.test(message)) {
    return { status: 400, message: message.replace(/^.*FACTURE_(INVALIDE|INTROUVABLE):\s*/i, "") };
  }
  if (/ADRESSE_MANQUANTE/i.test(message)) {
    return {
      status: 409,
      message:
        "Le client n'a pas encore fourni d'adresse de livraison : demandez-la dans la conversation avant de confirmer.",
    };
  }
  if (/ADRESSE_INTROUVABLE/i.test(message)) {
    return {
      status: 409,
      message:
        "L'adresse de livraison de cette facture n'existe plus : demandez au client de la redonner.",
    };
  }
  // Migration 53 absente : le dire clairement plutôt que d'échouer sans raison.
  if (/create_invoice_order|does not exist|schema cache/i.test(message)) {
    return {
      status: 503,
      message: "La création de commande depuis une facture n'est pas encore activée .",
    };
  }
  return { status: 500, message: `Confirmation impossible : ${message}` };
}

/**
 * Le VENDEUR confirme la réception du paiement : la facture passe à `paid` et la
 * commande réelle est créée avec les lignes facturées (atomique, idempotente).
 */
export async function payInvoiceWithWallet(
  supabase: ServiceClient,
  invoiceId: string,
  userId: string,
  input: { addressId: string | null; address: unknown },
): Promise<{ invoice: ChatInvoiceView; orderId: string }> {
  const access = await loadInvoiceAccess(supabase, invoiceId, userId);
  const invoice = access.invoice;
  if (access.side !== "buyer" || invoice.buyer_id !== userId) {
    throw new HttpError(403, "Seul le client de la facture peut la régler.");
  }
  if (invoice.wallet_transaction_id && invoice.order_id) {
    return { invoice: mapInvoiceRow(invoice), orderId: String(invoice.order_id) };
  }
  if (invoice.status !== "sent" || invoiceDisplayStatus("sent", asIso(invoice.expires_at)) === "expired") {
    throw new HttpError(409, "Cette facture ne peut plus être réglée dans le chat.");
  }
  const { addressId, address } = await ensureCompleteAddress(supabase, userId, input);
  const commissionPolicy=await loadSalesCommissionPolicy(supabase);
  const { data, error } = await supabase.rpc("pay_chat_invoice_wallet", {
    p_invoice_id: invoiceId,
    p_buyer_id: userId,
    p_address_id: addressId,
    p_address: addressSnapshot(address),
    p_fee_percent: commissionPolicy.default_bps/100,
  });
  if (error) {
    if (/solde insuffisant/i.test(error.message)) throw new HttpError(409, "Solde Wallet insuffisant.");
    if (error.code === "PGRST202") throw new HttpError(503, "Le paiement Wallet des factures est temporairement indisponible.");
    const described = describeInvoiceOrderError(error.message);
    throw new HttpError(described.status, described.message);
  }
  const result = (data as { order_id: string; applied: boolean }[] | null)?.[0];
  if (!result?.order_id) throw new HttpError(500, "Paiement indisponible.");
  const { invoice: updated } = await loadInvoiceAccess(supabase, invoiceId, userId);
  const conversationId = String(updated.conversation_id);
  const orderId = result.order_id;
  await syncInvoiceMessage(supabase, updated, "paid");
  if (result.applied) {
    const seller = await loadSellerUserId(supabase, String(updated.seller_id));
    await Promise.allSettled([
      postSystemMessage(supabase, conversationId,
        "Paiement Wallet vérifié. La commande attend la confirmation du vendeur.",
        { invoice_id: invoiceId, order_id: orderId }),
      notifyChat(supabase, {
        userId, audience: "buyer", type: "chat_invoice", title: "Paiement vérifié",
        body: "Votre reçu de paiement est disponible dans la conversation.",
        conversationId, invoiceId, orderId,
      }),
      ...(seller ? [notifyChat(supabase, {
        userId: seller, audience: "seller", type: "chat_order", title: "Nouveau paiement reçu",
        body: "Ouvrez la commande pour confirmer sa prise en charge.",
        conversationId, invoiceId, orderId,
      })] : []),
    ]);
  }
  return { invoice: mapInvoiceRow(updated), orderId };
}

export async function loadInvoiceWalletProof(supabase: ServiceClient, invoice: DbRow) {
  if (!invoice.wallet_transaction_id || !invoice.order_id) return null;
  const [order, transaction] = await Promise.all([
    supabase.from("orders").select("id,status,user_id,total_amount,currency,payment_status,wallet_transaction_id,cod_expected_amount")
      .eq("id", invoice.order_id).maybeSingle(),
    supabase.from("ledger_transactions").select("id,reference,order_id,amount,currency,created_at")
      .eq("id", invoice.wallet_transaction_id).eq("order_id", invoice.order_id)
      .eq("created_by", invoice.buyer_id).eq("tx_type", "purchase").eq("status", "posted").maybeSingle(),
  ]);
  if (order.error || transaction.error) throw new HttpError(503, "Vérification du paiement indisponible.");
  const isMixed = invoice.payment_method === "cash_on_delivery";
  const remaining = isMixed ? Number(invoice.delivery_fee) : 0;
  if (!order.data || !transaction.data ||
      order.data.wallet_transaction_id !== transaction.data.id || order.data.user_id !== invoice.buyer_id ||
      (isMixed ? !["cod_pending", "cod_collected"].includes(String(order.data.payment_status)) ||
        remaining <= 0 || Number(order.data.cod_expected_amount) !== remaining : order.data.payment_status !== "paid") ||
      transaction.data.currency !== invoice.currency ||
      Math.round(Number(transaction.data.amount) * 100) !== Math.round(Number(invoice.total_amount) * 100) - Math.round(remaining * 100)) return null;
  return { order: order.data, transaction: transaction.data };
}

/** Confirme la prise en charge commerciale d'une commande déjà payée. */
export async function confirmInvoicePayment(
  supabase: ServiceClient,
  invoiceId: string,
  userId: string,
): Promise<{ invoice: ChatInvoiceView; orderId: string }> {
  const { invoice, side } = await loadInvoiceAccess(supabase, invoiceId, userId);
  if (side !== "seller") throw new HttpError(403, "Seul le vendeur peut confirmer la commande.");
  const proof = await loadInvoiceWalletProof(supabase, invoice);
  if (!proof) throw new HttpError(409, "Cette facture ne dispose pas d'un paiement Wallet vérifié.");
  const orderId = String(proof.order.id);
  const { data, error } = await supabase.from("orders").update({ status: "confirmed" })
    .eq("id", orderId).in("payment_status", ["paid", "cod_pending", "cod_collected"]).eq("wallet_transaction_id", proof.transaction.id)
    .eq("status", "pending").select("id").maybeSingle();
  if (error) throw new HttpError(503, "Confirmation de la commande indisponible.");
  const conversationId = String(invoice.conversation_id);
  if (data) {
    await Promise.allSettled([
      postSystemMessage(supabase, conversationId, "Le vendeur a confirmé la prise en charge de la commande.",
        { invoice_id: invoiceId, order_id: orderId }),
      notifyChat(supabase, {
        userId: String(invoice.buyer_id), audience: "buyer", type: "chat_order", title: "Commande confirmée",
        body: "Le vendeur a confirmé la prise en charge de la commande.",
        conversationId, invoiceId, orderId,
      }),
    ]);
  }
  return { invoice: { ...mapInvoiceRow(invoice), order_status: data ? "confirmed" : String(proof.order.status) }, orderId };
}

/** Annulation (vendeur ou client) tant que le paiement n'est pas confirmé. */
export async function cancelInvoice(
  supabase: ServiceClient,
  invoiceId: string,
  userId: string,
): Promise<ChatInvoiceView> {
  const { invoice, side } = await loadInvoiceAccess(supabase, invoiceId, userId);

  const status = asString(invoice.status, "sent");
  if (status === "paid") {
    throw new HttpError(
      409,
      "Cette facture est payée : la commande doit être annulée depuis les commandes.",
    );
  }
  if (status === "cancelled") return mapInvoiceRow(invoice);

  const { data, error } = await supabase
    .from("chat_invoices")
    .update({ status: "cancelled", cancelled_at: new Date().toISOString() })
    .eq("id", invoiceId)
    .in("status", ["sent", "declared"])
    .is("order_id", null)
    .select("*")
    .maybeSingle();

  if (error) throw new HttpError(500, `Annulation impossible : ${error.message}`);
  if (!data) throw new HttpError(409, "L’état de la facture a changé. Actualisez la conversation.");

  const updated = data as DbRow;
  const conversationId = String(updated.conversation_id);

  await syncInvoiceMessage(supabase, updated, "cancelled");
  await postSystemMessage(
    supabase,
    conversationId,
    side === "seller" ? "Le vendeur a annulé la facture." : "Le client a annulé la facture.",
    { invoice_id: invoiceId, status: "cancelled" },
  );

  // Prévenir l'autre côté (jamais soi-même).
  const recipientId =
    side === "seller"
      ? asString(updated.buyer_id)
      : await loadSellerUserId(supabase, asString(updated.seller_id));

  if (recipientId) {
    await notifyChat(supabase, {
      userId: recipientId,
      audience: side === "seller" ? "buyer" : "seller",
      type: "chat_invoice",
      title: "Facture annulée",
      body: `La facture de ${asNumber(updated.total_amount).toLocaleString("fr-FR")} ${asString(updated.currency)} a été annulée.`,
      conversationId,
      invoiceId,
    });
  }

  return mapInvoiceRow(updated);
}

/** Bucket des pièces jointes du chat (rappel : privé). */
export const CHAT_ATTACHMENT_BUCKET = STORAGE_BUCKETS.PRIVATE;

/** Indique si un message entrant justifie une notification (lecture récente). */
export { isRecipientActive };
