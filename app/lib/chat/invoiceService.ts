/**
 * IBXpress – Chat : factures et paiement PASSIF (SERVEUR UNIQUEMENT).
 *
 * CYCLE COMPLET
 * 1. le VENDEUR compose une facture (produits + quantités + frais + remise) ;
 * les prix sont relus dans le catalogue — le vendeur ne saisit jamais un
 * prix à la main ;
 * 2. le CLIENT annonce son paiement (Mobile Money, carte, espèces à la
 * livraison, virement) : la facture passe à `declared` ;
 * 3. le VENDEUR confirme la réception : la facture passe à `paid` et la
 * COMMANDE RÉELLE est créée avec les lignes facturées (`create_invoice_order`,
 * atomique et idempotente) ;
 * 4. chacun peut annuler tant que rien n'est confirmé.
 *
 * Aucun prestataire de paiement n'est branché : l'étape 3 est une confirmation
 * humaine. Rien ne part vers l'extérieur, aucun argent ne circule tout seul.
 *
 * SÉCURITÉ
 * * le côté (acheteur / vendeur) est déduit de la conversation, jamais du
 * corps de la requête ;
 * * un vendeur ne peut facturer que SES produits ;
 * * les montants sont calculés ici, à partir de la base.
 */

import { HttpError } from "../http";
import { amountsMatch } from "../currency";
import { STORAGE_BUCKETS } from "../storage";
import type { ServiceClient } from "../delivery/missionService";
import { CHAT_PAYMENT_METHODS } from "./types";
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
  items: { productId: string; quantity: number }[];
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

function normalizeItems(raw: unknown): { productId: string; quantity: number }[] {
  if (!Array.isArray(raw) || raw.length === 0) {
    throw new HttpError(400, "Ajoutez au moins un produit à la facture.");
  }
  if (raw.length > INVOICE_LIMITS.maxItems) {
    throw new HttpError(400, `${INVOICE_LIMITS.maxItems} lignes maximum par facture.`);
  }

  const merged = new Map<string, number>();
  for (const entry of raw) {
    const row = (entry ?? {}) as DbRow;
    const productId = asString(row.productId).trim();
    const quantity = Math.trunc(asNumber(row.quantity));

    if (productId.length === 0) throw new HttpError(400, "Produit manquant dans la facture.");
    if (quantity <= 0 || quantity > INVOICE_LIMITS.maxQuantityPerLine) {
      throw new HttpError(400, `Quantité invalide (1 à ${INVOICE_LIMITS.maxQuantityPerLine}).`);
    }

    merged.set(productId, (merged.get(productId) ?? 0) + quantity);
  }

  return [...merged].map(([productId, quantity]) => ({
    productId,
    quantity: Math.min(quantity, INVOICE_LIMITS.maxQuantityPerLine),
  }));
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
    .select("id, name, price, seller_id, is_active, stock")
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

    invoiceItems.push({
      product_id: String(product.id),
      name: asString(product.name, "Article"),
      quantity: item.quantity,
      // Prix du CATALOGUE : jamais une valeur envoyée par le client.
      unit_price: Math.round(asNumber(product.price) * 100) / 100,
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
  return ((data ?? []) as DbRow[]).map(mapInvoiceRow);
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

export interface DeclarePaymentInput {
  paymentMethod: ChatPaymentMethod;
  note: string | null;
  /**
   * Adresse de livraison : une adresse ENREGISTRÉE (`addressId`) ou une adresse
   * saisie (`address`), qui sera créée. Obligatoire — une commande sans adresse
   * ne peut pas être expédiée.
   */
  addressId?: string | null;
  address?: unknown;
  /**
   * Ce que le client déclare avoir payé, DANS SA DEVISE d'affichage.
   *
   * La facture est libellée en FCFA : un client qui a choisi le dollar lit
   * « 3,21 $ » pour 2 000 FCFA et paie ce montant. Le serveur convertit et
   * reconnaît l'équivalence (`amountsMatch`) au lieu de comparer des nombres de
   * devises différentes.
   */
  paidAmount?: number | null;
  paidCurrency?: string | null;
}

/**
 * Phrase du message système à l'annonce du paiement.
 *
 * Trois cas, parce qu'ils n'appellent pas la même réaction :
 * * aucun montant annoncé → simple déclaration (comportement d'origine) ;
 * * montant annoncé reconnu comme l'équivalent du total facturé (conversion) →
 * on l'écrit, le vendeur sait qu'il n'a rien à recalculer ;
 * * montant annoncé différent → le vendeur doit vérifier : les deux montants
 * sont affichés, on ne tranche pas à sa place.
 */
function buildDeclareMessage(params: {
  effectiveMethod: ChatPaymentMethod;
  hasDeclaration: boolean;
  declaredMatches: boolean | null;
  paidLabel: string | null;
  expectedLabel: string;
}): string {
  const { effectiveMethod, hasDeclaration, declaredMatches, paidLabel, expectedLabel } = params;

  if (!hasDeclaration || paidLabel === null) {
    return effectiveMethod === "cash_on_delivery"
      ? "Le client confirme qu'il paiera à la livraison (espèces à la remise). En attente de confirmation du vendeur."
      : `Le client a annoncé son paiement (${effectiveMethod}). En attente de confirmation du vendeur.`;
  }

  if (declaredMatches) {
    return `Le client a annoncé son paiement de ${paidLabel} — montant reconnu comme équivalent du total facturé (${expectedLabel}). En attente de confirmation du vendeur.`;
  }

  return `Le client a annoncé un paiement de ${paidLabel}, différent du total facturé (${expectedLabel}) : vérifiez avant de confirmer.`;
}

/**
 * Le CLIENT annonce son paiement. Aucun encaissement : c'est une déclaration,
 * que le vendeur devra confirmer après vérification.
 *
 * L'ADRESSE DE LIVRAISON est exigée ICI, avant tout paiement : c'est le dernier
 * moment où on peut la demander sans bloquer une commande déjà créée.
 */
export async function declareInvoicePayment(
  supabase: ServiceClient,
  invoiceId: string,
  userId: string,
  input: DeclarePaymentInput,
): Promise<ChatInvoiceView> {
  const { invoice, side } = await loadInvoiceAccess(supabase, invoiceId, userId);

  if (side !== "buyer" || asString(invoice.buyer_id) !== userId) {
    throw new HttpError(403, "Seul le client peut annoncer le paiement de cette facture.");
  }

  const status = asString(invoice.status, "sent");
  if (status === "paid") throw new HttpError(409, "Cette facture est déjà payée.");
  if (status === "cancelled") throw new HttpError(409, "Cette facture a été annulée.");
  if (invoiceDisplayStatus("sent", asIso(invoice.expires_at)) === "expired") {
    throw new HttpError(409, "Cette facture a expiré : demandez-en une nouvelle au vendeur.");
  }
  if (status === "declared") {
    throw new HttpError(409, "Votre paiement est déjà annoncé : le vendeur doit le confirmer.");
  }

  if (!CHAT_PAYMENT_METHODS.includes(input.paymentMethod)) {
    throw new HttpError(400, "Moyen de paiement inconnu.");
  }

  // Adresse EXIGÉE avant le paiement : une adresse enregistrée complète, ou une
  // adresse saisie (enregistrée au passage pour être réutilisée).
  const { addressId, address } = await ensureCompleteAddress(supabase, userId, {
    addressId: input.addressId ?? null,
    address: input.address,
  });

  const note =
    typeof input.note === "string" && input.note.trim().length > 0
      ? input.note.trim().slice(0, 200)
      : null;

  /**
   * Moyen retenu : si le VENDEUR a posé « espèces à la livraison » dans la
   * facture, le client ne peut pas le transformer en paiement en ligne — il peut
   * seulement annoncer qu'il réglera à la remise. Sinon, c'est son choix.
   */
  const sellerMethod = asNullableString(invoice.payment_method);
  const effectiveMethod: ChatPaymentMethod =
    sellerMethod === "cash_on_delivery" ? "cash_on_delivery" : input.paymentMethod;

  /**
   * RECONNAISSANCE DU MONTANT PAYÉ.
   *
   * La facture est libellée en FCFA (`invoice.currency`) — c'est la devise dans
   * laquelle elle est ENREGISTRÉE. Mais l'acheteur qui a choisi le dollar la lit
   * convertie : il voit « 3,21 $ » pour 2 000 FCFA et paie 3,21 $. On convertit
   * donc son montant vers la devise de la facture avant de comparer, avec une
   * tolérance d'arrondi. Sans cela, ce paiement serait refusé comme « incomplet »
   * alors qu'il correspond exactement à ce qui était demandé.
   *
   * Aucune conclusion n'est tirée quand le montant ou la devise manquent : on
   * garde alors le comportement d'origine (déclaration simple).
   */
  const invoiceCurrency = asString(invoice.currency, DEFAULT_CURRENCY);
  const expectedTotal = asNumber(invoice.total_amount);
  const paidAmount = asNullableNumber(input.paidAmount);
  const paidCurrency = asNullableString(input.paidCurrency);
  const declaredCurrency = paidCurrency ? paidCurrency.toUpperCase() : null;
  const hasDeclaration = paidAmount !== null && declaredCurrency !== null;
  const declaredMatches = hasDeclaration
    ? amountsMatch(paidAmount, declaredCurrency, expectedTotal, invoiceCurrency, {
        minTolerance: 1,
      })
    : null;

  /** Comparaison lisible pour les messages (jamais utilisée pour décider). */
  const paidLabel = hasDeclaration
    ? `${paidAmount.toLocaleString("fr-FR")} ${declaredCurrency}`
    : null;
  const expectedLabel = `${expectedTotal.toLocaleString("fr-FR")} ${invoiceCurrency}`;

  const patch: Record<string, unknown> = {
    status: "declared",
    payment_method: effectiveMethod,
    payment_note: note,
    declared_at: new Date().toISOString(),
    delivery_address_id: addressId,
    delivery_address: addressSnapshot(address),
  };

  /**
   * Colonnes de la migration 68. Si elle n'est pas encore exécutée, l'annonce de
   * paiement doit RESTER POSSIBLE : on réessaie sans ces colonnes plutôt que de
   * bloquer le client à cause d'une migration manquante.
   */
  const withDeclaration: Record<string, unknown> = {
    ...patch,
    declared_amount: paidAmount,
    declared_currency: declaredCurrency,
    declared_matches: declaredMatches,
  };

  let { data, error } = await supabase
    .from("chat_invoices")
    .update(withDeclaration)
    .eq("id", invoiceId)
    .select("*")
    .maybeSingle();

  if (error && /declared_amount|declared_currency|declared_matches/i.test(error.message)) {
    const retry = await supabase
      .from("chat_invoices")
      .update(patch)
      .eq("id", invoiceId)
      .select("*")
      .maybeSingle();
    data = retry.data;
    error = retry.error;
  }

  if (error) throw new HttpError(500, `Annonce du paiement impossible : ${error.message}`);
  if (!data) throw new HttpError(500, "L'annonce de paiement n'a pas pu être enregistrée.");

  const updated = data as DbRow;

  await syncInvoiceMessage(supabase, updated, "declared");
  await postSystemMessage(
    supabase,
    String(updated.conversation_id),
    buildDeclareMessage({
      effectiveMethod,
      hasDeclaration,
      declaredMatches,
      paidLabel,
      expectedLabel,
    }),
    { invoice_id: invoiceId, status: "declared" },
  );

  // Le vendeur est prévenu : il doit vérifier la réception.
  const { data: sellerRow } = await supabase
    .from("seller_profiles")
    .select("user_id")
    .eq("id", asString(updated.seller_id))
    .maybeSingle();

  const sellerUserId = sellerRow?.user_id ? String(sellerRow.user_id) : null;
  if (sellerUserId) {
    await notifyChat(supabase, {
      userId: sellerUserId,
      audience: "seller",
      type: "chat_invoice",
      title: "Paiement annoncé",
      body: hasDeclaration
        ? `Un client annonce avoir payé ${paidLabel}${
            declaredMatches
              ? " — montant reconnu, équivalent du total facturé."
              : ` — différent du total facturé (${expectedLabel}) : à vérifier.`
          }`
        : `Un client annonce avoir payé ${asNumber(updated.total_amount).toLocaleString("fr-FR")} ${asString(updated.currency)}. À confirmer.`,
      conversationId: String(updated.conversation_id),
      invoiceId,
    });
  }

  return mapInvoiceRow(updated);
}

/** Erreurs de la fonction SQL → messages lisibles pour l'interface. */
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
export async function confirmInvoicePayment(
  supabase: ServiceClient,
  invoiceId: string,
  userId: string,
): Promise<{ invoice: ChatInvoiceView; orderId: string }> {
  const { invoice, side } = await loadInvoiceAccess(supabase, invoiceId, userId);
  if (side !== "seller") {
    throw new HttpError(403, "Seul le vendeur peut confirmer la réception du paiement.");
  }

  const status = asString(invoice.status, "sent");
  if (status === "cancelled") throw new HttpError(409, "Cette facture a été annulée.");
  if (status === "paid" && asNullableString(invoice.order_id)) {
    // Déjà confirmée : on renvoie la commande existante, sans en créer une autre.
    return { invoice: mapInvoiceRow(invoice), orderId: asString(invoice.order_id) };
  }
  if (status !== "declared") {
    throw new HttpError(409, "Le client n'a pas encore annoncé son paiement.");
  }

  /**
   * « Payer à la livraison » ne concerne QUE les frais de livraison : sans frais
   * sur la facture, il n'y a rien à encaisser. On refuse avant de créer la
   * commande, plutôt que d'annoncer au client un montant nul.
   */
  if (
    asNullableString(invoice.payment_method) === "cash_on_delivery" &&
    asNumber(invoice.delivery_fee) <= 0
  ) {
    throw new HttpError(
      409,
      "Frais de livraison absents : le paiement à la livraison ne porte que sur ces frais. Annulez la facture et renvoyez-en une avec les frais.",
    );
  }

  const { data, error } = await supabase.rpc("create_invoice_order", {
    p_invoice_id: invoiceId,
    p_actor_id: userId,
  });

  if (error) {
    const described = describeInvoiceOrderError(error.message ?? "");
    throw new HttpError(described.status, described.message);
  }

  const row = Array.isArray(data) ? (data[0] as DbRow | undefined) : undefined;
  const orderId = row?.order_id ? String(row.order_id) : null;
  if (!orderId) throw new HttpError(500, "La commande a été créée mais reste introuvable.");

  /**
   * PAIEMENT À LA LIVRAISON (facture « frais de livraison à la remise »).
   *
   * Le client a réglé les PRODUITS sur IBXpress (c'est ce que le vendeur vient de
   * confirmer). Seuls les FRAIS DE LIVRAISON seront encaissés par le livreur à la
   * remise : on fige ce montant sur la commande (`cod_expected_amount`), et la
   * commande passe en `cod_pending`.
   *
   * `cod_amount` reste NULL : il porte le montant RÉELLEMENT encaissé, écrit par
   * le livreur. Tant qu'il est vide, `expectedAmount` = frais de livraison.
   */
  const paymentMethod = asNullableString(invoice.payment_method);
  const cashOnDelivery = paymentMethod === "cash_on_delivery";
  const deliveryFee = asNumber(invoice.delivery_fee);
  const totalAmount =
    row?.total !== undefined ? asNumber(row.total) : asNumber(invoice.total_amount);
  const currency = row?.currency
    ? String(row.currency)
    : asString(invoice.currency, DEFAULT_CURRENCY);

  if (cashOnDelivery) {
    const { error: codError } = await supabase
      .from("orders")
      .update({
        payment_status: "cod_pending",
        payment_method: "cash_on_delivery",
        cod_expected_amount: deliveryFee,
      })
      .eq("id", orderId);

    if (codError) {
      // Migrations 58/62 absentes : la commande existe, mais l'encaissement des
      // frais à la remise ne pourra pas être déclaré. On le dit, on ne le cache pas.
      console.warn(
        `[chat] frais de livraison non armés (migrations 58/62 à exécuter ?) : ${codError.message}`,
      );
    }
  }

  const { data: refreshed } = await supabase
    .from("chat_invoices")
    .select("*")
    .eq("id", invoiceId)
    .maybeSingle();

  const updated = (refreshed as DbRow | null) ?? invoice;
  const conversationId = String(updated.conversation_id);
  const reference = orderReference(orderId);
  const feeLabel = `${deliveryFee.toLocaleString("fr-FR")} ${currency}`;
  const paidLabel = `${Math.max(0, totalAmount - deliveryFee).toLocaleString("fr-FR")} ${currency}`;

  await syncInvoiceMessage(supabase, updated, "paid");

  // Le fil est rattaché à la commande : le panneau d'informations la montre.
  await supabase.from("conversations").update({ order_id: orderId }).eq("id", conversationId);

  const { error: orderMessageError } = await supabase.from("messages").insert({
    conversation_id: conversationId,
    sender_id: null,
    sender_role: "system",
    type: "order_reference",
    body: cashOnDelivery
      ? `Commande ${reference} créée depuis la facture — produits réglés sur IBXpress (${paidLabel}), frais de livraison à payer au livreur à la remise (${feeLabel}).`
      : `Commande ${reference} créée depuis la facture.`,
    metadata: { order: { order_id: orderId, reference } },
  });

  if (orderMessageError) {
    console.warn(`[chat] référence de commande non publiée : ${orderMessageError.message}`);
  }

  await notifyChat(supabase, {
    userId: asString(updated.buyer_id),
    audience: "buyer",
    type: "chat_order",
    title: cashOnDelivery ? "Commande enregistrée — frais à la livraison" : "Commande confirmée",
    body: cashOnDelivery
      ? `Votre commande ${reference} est enregistrée. Préparez ${feeLabel} pour les frais de livraison : le livreur encaisse ce montant à la remise.`
      : `Le vendeur a confirmé votre paiement : commande ${reference}.`,
    conversationId,
    invoiceId,
    orderId,
  });

  return { invoice: mapInvoiceRow(updated), orderId };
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
    .select("*")
    .maybeSingle();

  if (error) throw new HttpError(500, `Annulation impossible : ${error.message}`);
  if (!data) throw new HttpError(500, "L'annulation n'a pas pu être enregistrée.");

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
