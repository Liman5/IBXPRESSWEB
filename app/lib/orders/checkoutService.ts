/**
 * IBXpress – Checkout multi-vendeurs (SERVEUR UNIQUEMENT).
 *
 * RÈGLE STRUCTURANTE (spec §17)
 * Un panier peut contenir les articles de PLUSIEURS vendeurs. Chaque vendeur
 * reçoit alors SA propre commande — jamais une commande unique appartenant à
 * plusieurs vendeurs. Les commandes sont reliées par un GROUPE DE PAIEMENT,
 * qui porte le total global et la répartition (spec §19).
 *
 * CHECKOUT GROUP (1 paiement client, 1 total global)
 * ├── commande vendeur A (ses articles + SA livraison)
 * ├── commande vendeur B
 * └── commande vendeur C
 *
 * CE QUI EST CALCULÉ ICI, ET PAR QUI
 * * les prix des articles viennent de `public.create_order` (relecture base) ;
 * * la livraison vient des tarifs du vendeur (`applyDeliverySelections`) ;
 * * la remise du code promo est validée et calculée ici (un seul code pour le
 * panier), puis RÉPARTIE au prorata sur les commandes : le total du groupe
 * reste exactement la somme des commandes ;
 * * aucune valeur envoyée par le navigateur n'est reprise telle quelle.
 */

import { HttpError } from "../http";
import type { ServiceClient } from "../delivery/missionService";
import { requireCompleteAddress } from "../addresses/addressService";
import {
  findPromoCouponByCode,
  computeEligibleSubtotal,
  evaluatePromoCoupon,
} from "../promos/promoService";
import { applyDeliverySelections, type AppliedDelivery } from "./orderDeliveryService";
import { createOrder } from "./orderService";
import { payOrdersWithWallet } from "../wallet/orderWalletService";
import { notifyOrderCreated } from "../notifications/integrations";
import type { DeliverySelection } from "./orderDeliveryValidation";
import {
  describeReceptionGap,
  findReceptionChoiceGaps,
} from "./orderDeliveryValidation";
import type { OrderCreateValue, OrderPaymentMethod } from "./orderValidation";
import type { OrderView } from "./orderMappers";

type DbRow = Record<string, unknown>;

export interface CheckoutInput {
  userId: string;
  items: { productId: string; quantity: number; variantId?: string; selectedImage?: string | null }[];
  addressId: string;
  selections: DeliverySelection[];
  /** Clé d'idempotence de l'opération d'achat (récupération après interruption). */
  idempotencyKey?: string;
  paymentMethod: OrderPaymentMethod | null;
  note: string | null;
  promoCode: string | null;
  currency: string | null;
}

export interface CheckoutOrderView extends OrderView {
  /** Livraison retenue pour ce vendeur (mode, prix, état). */
  delivery: AppliedDelivery | null;
}

export interface CheckoutResult {
  group: {
    id: string;
    currency: string;
    totalAmount: number;
    discountAmount: number;
    promoCode: string | null;
    status: string;
    paymentMethod: string | null;
  } | null;
  orders: CheckoutOrderView[];
  /** Statut de paiement commun (COD = à encaisser à la remise). */
  paymentStatus: string;
  /** Une livraison reste « sur devis » : le vendeur doit donner son prix. */
  deliveryQuotePending: boolean;
  /**
   * Paiement par le SOLDE IBX (moyen `wallet`) : `paid: true` = le total a été
   * débité ; `paid: false` = RIEN n'a été débité et `shortfall` indique ce qui
   * manque au client. `null` pour les autres moyens de paiement.
   */
  wallet: {
    ok: boolean;
    paid: boolean;
    errors: string[];
    available: number;
    needed: number;
    shortfall: number;
  } | null;
}

function round(amount: number): number {
  return Math.round(amount * 100) / 100;
}

/** La table `checkout_groups` est-elle disponible ? (migration 58) */
function tableMissing(message: string): boolean {
  return /checkout_groups|does not exist|schema cache/i.test(message);
}

/**
 * Répartit une remise sur des montants, au prorata, sans perdre un centime :
 * le dernier reçoit le reste pour que la somme soit EXACTEMENT la remise.
 */
export function distributeDiscount(amounts: readonly number[], discount: number): number[] {
  if (amounts.length === 0 || discount <= 0) return amounts.map(() => 0);

  const total = amounts.reduce((sum, amount) => sum + amount, 0);
  if (total <= 0) return amounts.map(() => 0);

  const capped = Math.min(discount, total);
  const shares: number[] = [];
  let assigned = 0;

  amounts.forEach((amount, index) => {
    if (index === amounts.length - 1) {
      shares.push(round(capped - assigned));
      return;
    }
    const share = round((capped * amount) / total);
    shares.push(share);
    assigned += share;
  });

  return shares;
}

/**
 * Crée le groupe de paiement et UNE commande par vendeur.
 * Renvoie les commandes telles que le client doit les voir (une par vendeur).
 */
export async function createCheckout(
  supabase: ServiceClient,
  input: CheckoutInput,
): Promise<CheckoutResult> {
  // 1. Adresse complète exigée (elle sert aussi au calcul de la livraison).
  await requireCompleteAddress(supabase, input.addressId, input.userId);

  if (input.items.length === 0) {
    throw new HttpError(400, "Votre panier est vide.");
  }

  // 2. Répartition des articles par vendeur (source de vérité : la base).
  const productIds = [...new Set(input.items.map((item) => item.productId))];
  const productsRes = await supabase.from("products").select("id, seller_id").in("id", productIds);

  if (productsRes.error) {
    throw new HttpError(500, `Articles illisibles : ${productsRes.error.message}`);
  }

  const sellerByProduct = new Map<string, string>();
  for (const row of (productsRes.data ?? []) as DbRow[]) {
    const sellerId = row.seller_id ? String(row.seller_id) : "";
    if (sellerId.length > 0) sellerByProduct.set(String(row.id), sellerId);
  }

  const itemsBySeller = new Map<string, { productId: string; quantity: number }[]>();
  for (const item of input.items) {
    const sellerId = sellerByProduct.get(item.productId);
    if (!sellerId) {
      throw new HttpError(404, "Un article de votre panier n'existe plus.");
    }
    const list = itemsBySeller.get(sellerId) ?? [];
    list.push(item);
    itemsBySeller.set(sellerId, list);
  }

  /*
   * ═══ AUCUNE COMMANDE SANS SOLUTION DE RÉCEPTION (E3) ═══════════════════════
   *
   * Chaque vendeur du panier doit avoir SON choix : Livraison avec un tarif
   * applicable, ou Retrait chez le vendeur. Avant ce contrôle, un vendeur hors
   * zone (donc sans aucune option) était simplement ignoré par
   * `applyDeliverySelections` : la commande partait SANS livraison ni frais.
   *
   * Le contrôle est fait AVANT toute écriture : aucun groupe de paiement, aucune
   * commande, aucun débit ne doit exister pour un panier incomplet.
   */
  const gap = findReceptionChoiceGaps([...itemsBySeller.keys()], input.selections);

  if (gap.unknownSellerIds.length > 0) {
    throw new HttpError(
      400,
      "Un choix de réception ne correspond à aucun article de votre panier : rechargez votre panier.",
    );
  }

  if (gap.missingSellerIds.length > 0) {
    throw new HttpError(409, describeReceptionGap(gap), {
      missingSellerIds: gap.missingSellerIds,
    });
  }

  // 3. Code promo : validé UNE fois pour tout le panier (jamais par commande).
  let promoCode: string | null = null;
  let discountAmount = 0;

  if (input.promoCode && input.promoCode.trim().length > 0) {
    const coupon = await findPromoCouponByCode(supabase, input.promoCode);
    if (!coupon) {
      throw new HttpError(400, "Ce code promo n'existe pas ou n'est plus actif.");
    }

    const eligibleSubtotal = await computeEligibleSubtotal(supabase, coupon, input.items);
    const evaluation = evaluatePromoCoupon({ promo: coupon, eligibleSubtotal });
    if (!evaluation.ok) {
      throw new HttpError(400, evaluation.message);
    }

    promoCode = coupon.code;
    discountAmount = evaluation.discountAmount ?? 0;
  }

  // 4. Groupe de paiement (créé avant les commandes pour pouvoir les rattacher).
  /*
   * La clé d'idempotence est écrite DANS l'insertion : il n'existe plus
   * d'intervalle où le groupe existerait sans clé (récupération fiable même si
   * le serveur s'arrête juste après). Si la migration 131 n'est pas encore
   * appliquée, on retombe sur une insertion sans clé (checkout fonctionnel,
   * récupération indisponible) — jamais d'échec silencieux du paiement.
   */
  const groupInsert: Record<string, unknown> = {
    buyer_id: input.userId,
    currency: input.currency ?? "XOF",
    status: "open",
    payment_method: input.paymentMethod,
    total_amount: 0,
  };
  if (input.idempotencyKey) groupInsert.idempotency_key = input.idempotencyKey;

  let groupRow: DbRow | null = null;
  let groupError: { message?: string } | null = null;

  {
    const first = await supabase.from("checkout_groups").insert(groupInsert).select("*").maybeSingle();
    groupRow = (first.data as DbRow | null) ?? null;
    groupError = first.error ?? null;
  }

  if (groupError && input.idempotencyKey && /idempotency_key/i.test(groupError.message ?? "")) {
    /* Migration 131 absente : insertion de repli SANS la clé. */
    delete groupInsert.idempotency_key;
    const retry = await supabase.from("checkout_groups").insert(groupInsert).select("*").maybeSingle();
    groupRow = (retry.data as DbRow | null) ?? null;
    groupError = retry.error ?? null;
  }

  if (groupError) {
    if (tableMissing(groupError.message ?? "")) {
      throw new HttpError(503, "Le paiement multi-vendeurs n'est pas encore activé .");
    }
    throw new HttpError(500, `Création du paiement impossible : ${groupError.message}`);
  }
  if (!groupRow) throw new HttpError(500, "Le paiement n'a pas pu être créé.");

  const groupId = String((groupRow as DbRow).id);
  const paymentStatus = input.paymentMethod === "cash_on_delivery" ? "cod_pending" : "unpaid";

  // 5. Une commande PAR VENDEUR, avec sa propre livraison.
  const orders: CheckoutOrderView[] = [];
  /** Vendeur de chaque commande créée (même index que `orders`). */
  const sellerIdsByOrder: string[] = [];
  const subtotals: number[] = [];
  let deliveryQuotePending = false;

  for (const [sellerId, items] of itemsBySeller) {
    /* VARIANTES : validées AVANT la création (appartenance, activité, stock). */
    const { resolveVariantLines } = await import("./variantCart");
    const variantLines = await resolveVariantLines(supabase, items);
    const value: OrderCreateValue = {
      items,
      addressId: input.addressId,
      paymentMethod: input.paymentMethod,
      note: input.note,
      currency: input.currency,
      // Aucun code promo ici : la remise est appliquée au groupe (voir plus bas).
      promoCode: null,
    };

    const order = await createOrder(supabase, { userId: input.userId, value });

    /* IMAGE CHOISIE : mémorisée sur la ligne (no-op si l'acheteur n'en envoie pas). */
    const { applySelectedImages } = await import("./variantCart");
    await applySelectedImages(supabase, order.id, items);

    /*
     * VARIANTES : la ligne de commande conserve la combinaison exacte et le
     * stock de la variante est décrémenté de façon atomique (jamais négatif).
     */
    if (variantLines.length > 0) {
      const { applyVariantLines } = await import("./variantCart");
      await applyVariantLines(supabase, order.id, variantLines, items);
    }


    const amountBySeller: Record<string, number> = {};
    for (const item of order.items) {
      if (!item.sellerId) continue;
      amountBySeller[item.sellerId] =
        (amountBySeller[item.sellerId] ?? 0) + item.unitPrice * item.quantity;
    }

    const selection = input.selections.filter((entry) => entry.sellerId === sellerId);
    let delivery: AppliedDelivery | null = null;
    let knownTotal = 0;

    if (selection.length > 0) {
      const applied = await applyDeliverySelections(supabase, {
        orderId: order.id,
        buyerId: input.userId,
        addressId: input.addressId,
        selections: selection,
        productAmountBySeller: amountBySeller,
        itemsTotal: order.totalAmount,
        currency: order.currency,
      });

      delivery = applied.deliveries[0] ?? null;
      knownTotal = applied.knownTotal;
      if (applied.hasQuote) deliveryQuotePending = true;
    }

    const total = round(order.totalAmount + knownTotal);
    subtotals.push(total);
    orders.push({ ...order, totalAmount: total, delivery });
    sellerIdsByOrder.push(sellerId);
  }

  /**
   * PAIEMENT À LA LIVRAISON : il ne se choisit plus dans le panier.
   *
   * Il porte UNIQUEMENT sur les FRAIS DE LIVRAISON : le prix du produit se règle
   * sur IBXpress. C'est le VENDEUR qui l'accorde, dans la conversation puis dans
   * sa facture ; la commande créée depuis cette facture passe alors en
   * `cod_pending` avec `cod_expected_amount` = ces frais.
   *
   * Un panier qui déclarerait un encaissement sans facture ferait décider le
   * montant par le navigateur : on le refuse, en disant quoi faire.
   */
  if (input.paymentMethod === "cash_on_delivery") {
    throw new HttpError(
      409,
      "Seuls les frais de livraison peuvent être réglés à la remise, sur une facture accordée par le vendeur dans la messagerie. Le prix du produit se règle sur IBXpress.",
      { paymentMethod: "cash_on_delivery" },
    );
  }

  // 6. Remise répartie au prorata : le total du groupe est EXACTEMENT la somme
  // des commandes, et aucune commande ne devient négative.
  const shares = distributeDiscount(subtotals, discountAmount);

  for (let index = 0; index < orders.length; index += 1) {
    const order = orders[index];
    const share = shares[index] ?? 0;
    const total = round(Math.max(0, order.totalAmount - share));
    order.totalAmount = total;

    const { error } = await supabase
      .from("orders")
      .update({
        total_amount: total,
        checkout_group_id: groupId,
        delivery_method: order.delivery?.mode ?? null,
        payment_status: paymentStatus,
      })
      .eq("id", order.id);

    if (error) console.warn(`[checkout] commande non rattachée au groupe : ${error.message}`);
  }

  /*
   * CARTES DE COMMANDE dans la messagerie : chaque commande dépose un message
   * `order_reference` dans le fil UNIQUE du couple (acheteur, vendeur), avec
   * l'image choisie, la variante, la quantité et le montant réels (lus dans
   * `order_items`). Best-effort : un échec ne remet jamais la commande en cause.
   */
  try {
    const { postOrderCard } = await import("../chat/service");
    for (let index = 0; index < orders.length; index += 1) {
      const sellerId = sellerIdsByOrder[index];
      if (!sellerId) continue;
      await postOrderCard(supabase, {
        buyerId: input.userId,
        sellerId,
        orderId: orders[index].id,
        totalAmount: orders[index].totalAmount,
        currency: input.currency ?? "XOF",
      });
    }
  } catch (error) {
    console.warn(
      `[checkout] carte de commande non ajoutée au chat : ${error instanceof Error ? error.message : "erreur"}`,
    );
  }

  const groupTotal = round(orders.reduce((sum, order) => sum + order.totalAmount, 0));

  const { error: totalError } = await supabase
    .from("checkout_groups")
    .update({
      total_amount: groupTotal,
      status: "open",
      payment_method: input.paymentMethod,
      promo_code: promoCode,
      discount_amount: round(discountAmount),
    })
    .eq("id", groupId);

  if (totalError) console.warn(`[checkout] total du groupe non enregistré : ${totalError.message}`);

  /**
   * PAIEMENT PAR LE SOLDE IBX (« Payer avec mon solde »).
   *
   * Le débit se fait ICI, après que les totaux définitifs (livraisons + remise
   * répartie) sont arrêtés : c'est donc EXACTEMENT la somme affichée au client qui
   * est débitée, commande par commande (un panier = une commande par vendeur).
   *
   * Si le solde ne couvre pas le total, `payOrdersWithWallet` ne débite RIEN et
   * renvoie le montant exact qui manque : les commandes sont créées et restent
   * « à régler », payables depuis le portefeuille après une recharge.
   */
  let walletResult: {
    ok: boolean;
    paid: boolean;
    errors: string[];
    available: number;
    needed: number;
    shortfall: number;
  } | null = null;

  if (input.paymentMethod === "wallet") {
    const outcome = await payOrdersWithWallet(supabase, {
      userId: input.userId,
      orderIds: orders.map((order) => order.id),
      needed: groupTotal,
    });

    walletResult = {
      ok: outcome.ok,
      paid: outcome.paid,
      errors: outcome.errors,
      available: outcome.available,
      needed: outcome.needed,
      shortfall: outcome.shortfall,
    };
  }

  const finalPaymentStatus = walletResult?.paid === true ? "paid" : paymentStatus;

  /*
   * NOTIFICATION VENDEUR — « un produit a été acheté, préparez l'expédition ».
   *
   * `notifyOrderCreated` existait dans les intégrations mais n'était appelé
   * NULLE PART : le vendeur n'apprenait une commande qu'en ouvrant sa cloche.
   *
   * Ici, chaque commande créée notifie SON vendeur (un panier multi-vendeurs
   * produit donc une notification par vendeur, pas une seule). Aucun échec
   * bloquant : la commande est déjà écrite, la notification est un plus.
   */
  for (let index = 0; index < orders.length; index += 1) {
    const sellerId = sellerIdsByOrder[index];
    if (!sellerId) continue;
    await notifyOrderCreated(supabase, {
      orderId: orders[index].id,
      sellerId,
      buyerId: input.userId,
    });
    console.log(
      `[checkout] commande ${orders[index].id.slice(0, 8)} notifiée au vendeur ${sellerId.slice(0, 8)} (paiement: ${finalPaymentStatus})`,
    );
  }

  return {
    group: {
      id: groupId,
      currency: String((groupRow as DbRow).currency ?? "XOF"),
      totalAmount: groupTotal,
      discountAmount: round(discountAmount),
      promoCode,
      status: "open",
      paymentMethod: input.paymentMethod,
    },
    orders,
    paymentStatus: finalPaymentStatus,
    deliveryQuotePending,
    /** État du paiement par le solde : `null` quand un autre moyen a été choisi. */
    wallet: walletResult,
  };
}
