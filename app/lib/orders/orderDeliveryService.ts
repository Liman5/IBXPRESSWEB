/**
 * IBXpress – Enregistrement du choix de livraison d'une commande
 * (SERVEUR UNIQUEMENT).
 *
 * CE QUI EST ÉCRIT, ET PAR QUI
 * * le client choisit un MODE par vendeur (jamais un montant) ;
 * * le serveur recalcule le prix à partir des tarifs du vendeur et de la
 * distance vendeur → acheteur, puis l'enregistre dans `order_deliveries` ;
 * * une livraison « sur devis » est enregistrée SANS montant : elle ne
 * s'ajoute donc jamais au total payé. Le vendeur est prévenu dans la
 * conversation pour donner son prix (spec §7 : ne pas facturer un prix
 * incertain).
 *
 * Le total de la commande est la somme des articles + les livraisons dont le
 * prix est CONNU. Le détail est conservé (`breakdown`) pour pouvoir l'expliquer.
 */

import { HttpError } from "../http";
import type { ServiceClient } from "../delivery/missionService";
import { listDeliveryOptions } from "../delivery/deliveryOptionService";
import { optionNeedsQuote, type DeliveryOption } from "../delivery/deliveryOptions";
import { DELIVERY_MODE_LABELS } from "../delivery/constants";
import { notifyChat } from "../chat/notify";
import { formatOrderReference } from "./orderReference";
import type { DeliverySelection } from "./orderDeliveryValidation";
import { QUOTE_ONLY_MODES } from "./orderDeliveryValidation";

type DbRow = Record<string, unknown>;

export interface AppliedDelivery {
  sellerId: string;
  mode: string;
  label: string;
  priceKind: string;
  amount: number | null;
  currency: string;
  status: string;
  details: string;
}

export interface ApplyDeliveriesResult {
  deliveries: AppliedDelivery[];
  /** Somme des livraisons dont le prix est connu (ajoutée au total). */
  knownTotal: number;
  hasQuote: boolean;
  currency: string;
}

function orderDeliveriesTableMissing(message: string): boolean {
  return /order_deliveries|does not exist|schema cache/i.test(message);
}

/**
 * Enregistre les livraisons choisies pour une commande fraîchement créée et
 * met à jour son total. Une erreur ici ne détruit pas la commande : elle est
 * signalée et la commande reste valable (sans livraison enregistrée).
 */
export async function applyDeliverySelections(
  supabase: ServiceClient,
  params: {
    orderId: string;
    buyerId: string;
    addressId: string;
    selections: DeliverySelection[];
    productAmountBySeller: Record<string, number>;
    /** Somme des articles déjà facturée sur la commande. */
    itemsTotal: number;
    currency: string;
  },
): Promise<ApplyDeliveriesResult> {
  const { orderId, buyerId, addressId, selections } = params;

  if (selections.length === 0) {
    return { deliveries: [], knownTotal: 0, hasQuote: false, currency: params.currency };
  }

  // Le vendeur ne peut pas être choisi s'il n'a pas d'article dans la commande.
  const wanted = selections.filter((selection) =>
    Object.prototype.hasOwnProperty.call(params.productAmountBySeller, selection.sellerId),
  );

  /*
   * DEVIS ≠ LIVRAISON (défense en profondeur).
   *
   * La validation du corps de requête refuse déjà `contact_seller` ; on le
   * refuse aussi ici, au moment d'écrire : une ligne `order_deliveries` ne doit
   * jamais représenter une simple conversation, et la table l'interdit par
   * contrainte (ce qui faisait échouer le paiement avant correction).
   */
  const quoteOnly = wanted.find((selection) =>
    (QUOTE_ONLY_MODES as readonly string[]).includes(selection.mode),
  );
  if (quoteOnly) {
    throw new HttpError(
      409,
      "La demande de devis se fait dans la messagerie avec le vendeur : ce n'est pas un mode de livraison.",
    );
  }

  if (wanted.length === 0) {
    throw new HttpError(
      400,
      "Aucun vendeur de cette commande ne correspond au choix de livraison.",
    );
  }

  // 1. Adresse : elle doit appartenir à l'acheteur (revérifié ici).
  const addressRes = await supabase
    .from("addresses")
    .select("lat, lng, city, country")
    .eq("id", addressId)
    .eq("user_id", buyerId)
    .maybeSingle();

  if (addressRes.error) {
    throw new HttpError(500, `Adresse illisible : ${addressRes.error.message}`);
  }
  if (!addressRes.data) {
    throw new HttpError(403, "Cette adresse de livraison ne vous appartient pas.");
  }

  const address = addressRes.data as DbRow;

  /**
   * Poids des articles commandés (renseigné par le vendeur sur ses fiches).
   * Il permet d'inclure le supplément au kilo dès l'achat — et de retrouver
   * exactement le montant que le client a vu au panier. Un vendeur dont un
   * article n'est pas pesé reste sans estimation de poids (jamais un poids
   * partiel présenté comme complet).
   */
  const weightBySeller = await loadWeightBySeller(supabase, orderId);

  // 2. Options recalculées par le SERVEUR : le montant envoyé par le client
  // n'est jamais lu, seulement le mode choisi.
  const { sellers } = await listDeliveryOptions(supabase, {
    sellerIds: wanted.map((selection) => selection.sellerId),
    destination: {
      lat: address.lat === null || address.lat === undefined ? null : Number(address.lat),
      lng: address.lng === null || address.lng === undefined ? null : Number(address.lng),
      city: typeof address.city === "string" ? address.city : null,
      countryCode: typeof address.country === "string" ? address.country : null,
    },
    productAmountBySeller: params.productAmountBySeller,
    weightKgBySeller: weightBySeller,
    // Le pays choisi par le client prime sur celui de son adresse (spec §6).
    countryCodeBySeller: Object.fromEntries(
      wanted.map((entry) => [entry.sellerId, entry.countryCode ?? null]),
    ),
    // Zone choisie par le client : le serveur vérifie qu'elle est bien au vendeur.
    zoneIdBySeller: Object.fromEntries(wanted.map((entry) => [entry.sellerId, entry.zoneId])),
    weightKg: null,
    parcelValue: null,
  });

  const applied: AppliedDelivery[] = [];
  const rows: DbRow[] = [];
  let knownTotal = 0;
  let hasQuote = false;
  let currency = params.currency;

  for (const selection of wanted) {
    const seller = sellers.find((entry) => entry.sellerId === selection.sellerId) ?? null;

    /**
     * Retrouve la méthode choisie. Le MODE est un repère : plusieurs modes
     * internes peuvent porter la même méthode cliente (« livraison »), et une
     * méthode « par zone » peut changer de mode selon la zone. On accepte donc
     * aussi la correspondance par zone — le serveur reste seul juge du prix.
     */
    const options = seller?.options ?? [];
    const option: DeliveryOption | null =
      /**
       * La ZONE choisie passe en premier : plusieurs zones du même vendeur
       * partagent le même mode d'exécution, et prendre le mode d'abord
       * facturerait la zone devinée au lieu de celle que le client a choisie.
       */
      (selection.zoneId
        ? (options.find((entry) => entry.zoneId === selection.zoneId && entry.available) ?? null)
        : null) ??
      options.find((entry) => entry.mode === selection.mode && entry.available) ??
      (selection.kind
        ? (options.find((entry) => entry.kind === selection.kind && entry.available) ?? null)
        : null);

    if (!option) {
      throw new HttpError(
        409,
        `Ce vendeur ne propose pas « ${DELIVERY_MODE_LABELS[selection.mode] ?? selection.mode} » pour votre adresse.`,
      );
    }

    /*
     * TARIF APPLICABLE UNIQUEMENT (E3).
     *
     * `estimated` (calcul au kilomètre) et `quote` (sur devis) ne sont PAS des
     * montants applicables : les facturer reviendrait à faire payer une
     * estimation. Le client doit obtenir un devis du vendeur.
     */
    if (option.priceKind !== "fixed") {
      throw new HttpError(
        409,
        "Le prix de cette livraison n'est pas un tarif applicable (estimation ou devis) : demandez un devis au vendeur avant de payer.",
        { sellerId: selection.sellerId, priceKind: option.priceKind },
      );
    }

    const needsQuote = optionNeedsQuote(option);
    if (needsQuote) hasQuote = true;
    else knownTotal += option.amount ?? 0;

    currency = option.currency || currency;

    rows.push({
      order_id: orderId,
      seller_id: selection.sellerId,
      mode: option.mode,
      rate_id: option.rateId,
      rate_model: option.rateModel,
      price_kind: option.priceKind,
      amount: needsQuote ? null : option.amount,
      currency: option.currency,
      distance_km: option.distanceKm,
      breakdown: option.breakdown,
      status: needsQuote ? "quote_requested" : "selected",
      /* Instantané (spec §23) : « pourquoi cette commande a coûté ce montant »,
 lisible plus tard même si le vendeur a tout reconfiguré depuis. */
      weight_kg: weightBySeller[selection.sellerId] ?? null,
      pricing_source: option.rateModel,
      selected_zone_id: option.zoneId,
      zone_name: option.zoneName,
      seller_configuration_snapshot: {
        ...(seller?.configurationSnapshot ?? {}),
        /* Destination enregistrée avec le prix : le pays choisi par le client y
 figure, pour expliquer plus tard pourquoi telle option a été proposée. */
        destination: {
          countryCode: selection.countryCode ?? address.country ?? null,
          city: typeof address.city === "string" ? address.city : null,
          distanceKm: option.distanceKm,
        },
      },
    });

    applied.push({
      sellerId: selection.sellerId,
      mode: option.mode,
      label: DELIVERY_MODE_LABELS[option.mode] ?? option.mode,
      priceKind: option.priceKind,
      amount: needsQuote ? null : option.amount,
      currency: option.currency,
      status: needsQuote ? "quote_requested" : "selected",
      details: option.details,
    });
  }

  // 3. Écriture (une seule requête) — la table peut ne pas encore exister.
  const { error: insertError } = await supabase.from("order_deliveries").insert(rows);

  if (insertError) {
    if (orderDeliveriesTableMissing(insertError.message ?? "")) {
      throw new HttpError(503, "Le choix de livraison n'est pas encore activé .");
    }
    throw new HttpError(500, `Enregistrement de la livraison impossible : ${insertError.message}`);
  }

  // 4. Total = articles + livraisons au prix CONNU (jamais un devis).
  if (knownTotal > 0) {
    const { error: updateError } = await supabase
      .from("orders")
      .update({ total_amount: Math.round((params.itemsTotal + knownTotal) * 100) / 100 })
      .eq("id", orderId);

    if (updateError) {
      console.warn(`[orders] total de livraison non reporté : ${updateError.message}`);
    }
  }

  // 5. Une livraison « sur devis » est une DEMANDE au vendeur : on l'écrit dans
  // la conversation pour qu'il puisse répondre (ou envoyer une facture).
  const quotes = applied.filter((entry) => entry.status === "quote_requested");
  if (quotes.length > 0) {
    await requestDeliveryQuotes(supabase, {
      orderId,
      buyerId,
      sellerIds: quotes.map((entry) => entry.sellerId),
    });
  }

  return { deliveries: applied, knownTotal, hasQuote, currency };
}

/**
 * Poids total des articles de la commande, PAR VENDEUR.
 * `null` pour un vendeur dont un article n'a pas de poids connu.
 */
async function loadWeightBySeller(
  supabase: ServiceClient,
  orderId: string,
): Promise<Record<string, number | null>> {
  const itemsRes = await supabase
    .from("order_items")
    .select("product_id, seller_id, quantity")
    .eq("order_id", orderId);

  if (itemsRes.error) {
    console.warn(`[orders] poids des articles illisible : ${itemsRes.error.message}`);
    return {};
  }

  const items = (itemsRes.data ?? []) as DbRow[];
  const productIds = [...new Set(items.map((row) => String(row.product_id)).filter(Boolean))];
  if (productIds.length === 0) return {};

  const productsRes = await supabase.from("products").select("id, weight_kg").in("id", productIds);
  if (productsRes.error) {
    console.warn(`[orders] poids des produits illisible : ${productsRes.error.message}`);
    return {};
  }

  const weightById = new Map<string, number | null>();
  for (const row of (productsRes.data ?? []) as DbRow[]) {
    const value =
      row.weight_kg === null || row.weight_kg === undefined ? null : Number(row.weight_kg);
    weightById.set(
      String(row.id),
      value !== null && Number.isFinite(value) && value > 0 ? value : null,
    );
  }

  const bySeller: Record<string, number | null> = {};
  for (const item of items) {
    const sellerId = String(item.seller_id ?? "");
    if (sellerId.length === 0) continue;

    const weight = weightById.get(String(item.product_id)) ?? null;
    const quantity = Number(item.quantity ?? 0);

    if (weight === null) bySeller[sellerId] = null;
    else if (bySeller[sellerId] !== null) {
      bySeller[sellerId] = (bySeller[sellerId] ?? 0) + weight * quantity;
    }
  }

  return bySeller;
}

/** Demande de prix de livraison : trace dans le fil acheteur ↔ vendeur. */
async function requestDeliveryQuotes(
  supabase: ServiceClient,
  params: { orderId: string; buyerId: string; sellerIds: string[] },
): Promise<void> {
  const reference = formatOrderReference(params.orderId);

  const conversationsRes = await supabase
    .from("conversations")
    .select("id, seller_id")
    .eq("buyer_id", params.buyerId)
    .in("seller_id", params.sellerIds)
    .eq("status", "open");

  const conversations = (conversationsRes.data ?? []) as DbRow[];

  for (const conversation of conversations) {
    const conversationId = String(conversation.id);

    const { error } = await supabase.from("messages").insert({
      conversation_id: conversationId,
      sender_id: null,
      sender_role: "system",
      type: "system",
      body: `Le client demande le prix de la livraison pour la commande ${reference}.`,
      metadata: { order: { order_id: params.orderId, reference }, status: "quote_requested" },
    });

    if (error) {
      console.warn(`[orders] demande de devis non publiée : ${error.message}`);
      continue;
    }

    const { data: sellerRow } = await supabase
      .from("seller_profiles")
      .select("user_id")
      .eq("id", String(conversation.seller_id))
      .maybeSingle();

    if (sellerRow?.user_id) {
      await notifyChat(supabase, {
        userId: String(sellerRow.user_id),
        audience: "seller",
        type: "chat_order",
        title: "Prix de livraison demandé",
        body: `Commande ${reference} : le client attend votre prix de livraison.`,
        conversationId,
        orderId: params.orderId,
      });
    }
  }
}
