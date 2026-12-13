/**
 * IBXpress – Paiement d'une commande AVEC LE SOLDE du portefeuille (SERVEUR).
 *
 * C'est la fonction qui rend le portefeuille UTILE : le client règle une commande
 * avec son solde ; le vendeur est crédité **en attente** (débloqué après livraison
 * confirmée) et la commission est constatée.
 *
 * Règles :
 *   * la commande doit appartenir au client qui paie (autorisation par objet) ;
 *   * elle ne doit pas être déjà payée (aucun double débit) ;
 *   * le solde doit couvrir le montant (sinon le registre refuse) ;
 *   * l'opération est IDEMPOTENTE (`ORD-<commande>`) : rejouer n'ébite qu'une fois.
 */

import { assertDbOk } from "../supabaseServer";
import { isWrittenOff } from "../orders/paymentPolicy";
import { describeWalletFailure, throwIfSchemaError } from "./schemaErrors";
import { WALLET_CURRENCY } from "./constants";
import { roundAmount, walletFundingCheck } from "./rules";
import { recordWalletAudit } from "./walletAudit";
import { getWalletOverview, type ServiceClient } from "./walletService";

export interface OrderWalletPayment {
  ok: boolean;
  errors: string[];
  amount: number;
  transactionId: string | null;
  /** Solde disponible après paiement (recalculé par la base). */
  availableAfter: number;
}

/** Commission IBXpress, en pourcentage du montant produit (0 par défaut). */
export function platformFeePercent(): number {
  const raw = Number(process.env.IBX_WALLET_PLATFORM_FEE_PERCENT ?? "0");
  if (!Number.isFinite(raw) || raw < 0 || raw > 50) return 0;
  return raw;
}

export function computePlatformFee(amount: number): number {
  const percent = platformFeePercent();
  if (percent === 0) return 0;
  // Jamais la totalité : le vendeur doit toujours recevoir quelque chose.
  return Math.min(roundAmount((roundAmount(amount) * percent) / 100), roundAmount(amount) - 0.01);
}

/** Paie une commande avec le solde du portefeuille client. */
export async function payOrderWithWallet(
  supabase: ServiceClient,
  params: { userId: string; orderId: string },
): Promise<OrderWalletPayment> {
  const { data: orderRow, error: orderError } = await supabase
    .from("orders")
    .select("id, user_id, total_amount, currency, payment_status, payment_method, wallet_transaction_id")
    .eq("id", params.orderId)
    .maybeSingle();

  /**
   * Une colonne manquante (migration 58 ou 67 non exécutée) doit être DITE :
   * « Erreur base de données (orders). » ne permettait pas au client de comprendre
   * ni de corriger. `throwIfSchemaError` explique quel fichier SQL exécuter.
   */
  throwIfSchemaError(orderError, "orders");
  assertDbOk(orderError, "orders");

  const order = orderRow as Record<string, unknown> | null;
  if (!order) {
    return { ok: false, errors: ["Commande introuvable."], amount: 0, transactionId: null, availableAfter: 0 };
  }

  // Autorisation par objet : on ne paie que SA commande.
  if (String(order.user_id) !== params.userId) {
    return {
      ok: false,
      errors: ["Cette commande ne vous appartient pas."],
      amount: 0,
      transactionId: null,
      availableAfter: 0,
    };
  }

  // Déjà réglée par le portefeuille : on renvoie l'existant, sans nouveau débit.
  if (order.wallet_transaction_id) {
    return {
      ok: true,
      errors: [],
      amount: Number(order.total_amount) || 0,
      transactionId: String(order.wallet_transaction_id),
      availableAfter: 0,
    };
  }

  if (String(order.payment_status) === "paid") {
    return {
      ok: false,
      errors: ["Cette commande est déjà réglée."],
      amount: 0,
      transactionId: null,
      availableAfter: 0,
    };
  }

  /**
   * Commande CLÔTURÉE comme impayée par l'administration (migration 76) : elle ne
   * doit plus pouvoir être payée par le solde — sinon la clôture ne servirait à
   * rien et l'argent pourrait être repris après la décision.
   */
  if (isWrittenOff(order.payment_status)) {
    return {
      ok: false,
      errors: [
        "Cette commande a été clôturée comme impayée : elle n'est plus payable par votre solde. "
          + "Écrivez au support si vous contestez cette décision.",
      ],
      amount: 0,
      transactionId: null,
      availableAfter: 0,
    };
  }

  const amount = roundAmount(Number(order.total_amount) || 0);
  const currency = String(order.currency ?? WALLET_CURRENCY);

  if (amount <= 0) {
    return {
      ok: false,
      errors: ["Le montant de cette commande n'est pas encore arrêté (livraison en attente de devis)."],
      amount: 0,
      transactionId: null,
      availableAfter: 0,
    };
  }

  // Le vendeur : lu depuis les lignes de la commande, jamais supposé.
  const { data: itemRows, error: itemError } = await supabase
    .from("order_items")
    .select("seller_id")
    .eq("order_id", params.orderId)
    .limit(1);

  assertDbOk(itemError, "order_items");

  const sellerId = ((itemRows ?? []) as { seller_id?: unknown }[])
    .map((row) => (row.seller_id ? String(row.seller_id) : ""))
    .find((value) => value.length > 0);

  if (!sellerId) {
    return {
      ok: false,
      errors: ["Le vendeur de cette commande est introuvable : paiement impossible."],
      amount: 0,
      transactionId: null,
      availableAfter: 0,
    };
  }

  const fee = computePlatformFee(amount);

  const { data: txData, error: txError } = await supabase.rpc("wallet_charge_order", {
    p_order_id: params.orderId,
    p_buyer_id: params.userId,
    p_seller_id: sellerId,
    p_amount: amount,
    p_platform_fee: fee,
    p_idempotency_key: `ORD-${params.orderId}`,
    p_currency: currency,
  });

  if (txError) {
    const message = String(txError.message ?? "");

    // Schéma incomplet (fonction du registre absente) : on nomme la migration.
    throwIfSchemaError(txError, "wallet_charge_order");

    return {
      ok: false,
      errors: [describeWalletFailure(message)],
      amount: 0,
      transactionId: null,
      availableAfter: 0,
    };
  }

  const transaction = (Array.isArray(txData) ? txData[0] : txData) as Record<string, unknown> | null;
  const transactionId = transaction?.id ? String(transaction.id) : null;

  const { error: updateError } = await supabase
    .from("orders")
    .update({
      payment_status: "paid",
      payment_method: "wallet",
      wallet_transaction_id: transactionId,
      paid_at: new Date().toISOString(),
    })
    .eq("id", params.orderId);

  /**
   * Si ce marquage échoue à cause du SCHÉMA, ce n'est pas un simple avertissement :
   * l'argent a été débité sans que la commande soit marquée payée. On le dit
   * explicitement (503 + migration à exécuter) plutôt que de le noyer dans un log.
   */
  throwIfSchemaError(updateError, "orders");
  if (updateError) console.warn(`[wallet] commande non marquée payée : ${updateError.message}`);

  await recordWalletAudit(supabase, {
    actorId: params.userId,
    walletId: null,
    action: "order.paid_by_wallet",
    entityType: "order",
    entityId: params.orderId,
    details: { amount, fee, sellerId, transactionId },
  });

  return { ok: true, errors: [], amount, transactionId, availableAfter: 0 };
}

/**
 * Débloque les fonds d'une commande LIVRÉE : le vendeur passe de « en attente » à
 * « disponible ». À appeler quand la livraison est confirmée.
 */

/**
 * PAIEMENT D'UN ENSEMBLE DE COMMANDES (un panier = une commande PAR VENDEUR).
 *
 * Le solde est vérifié AVANT tout débit : si le total dépasse le disponible, on
 * ne débite RIEN et on répond combien il manque exactement — le client recharge et
 * reprend son panier, plutôt que de se retrouver avec un débit partiel
 * impossible à comprendre.
 *
 * Quand le solde suffit, chaque commande est réglée par `payOrderWithWallet` :
 * même fonction que « Commandes à régler », donc même idempotence (`ORD-<id>`) et
 * même écriture au registre. Aucun chemin de code parallèle.
 */
export async function payOrdersWithWallet(
  supabase: ServiceClient,
  params: { userId: string; orderIds: readonly string[]; needed: number },
): Promise<{
  ok: boolean;
  /** true = tout a été débité ; false = rien n'a été débité. */
  paid: boolean;
  errors: string[];
  available: number;
  needed: number;
  shortfall: number;
  transactionIds: string[];
}> {
  const needed = roundAmount(Number(params.needed) || 0);
  const orderIds = params.orderIds.filter((id) => typeof id === "string" && id.length > 0);

  const overview = await getWalletOverview(supabase, params.userId, "customer", WALLET_CURRENCY);
  const check = walletFundingCheck(overview.summary.available, needed);

  /**
   * Solde insuffisant : AUCUN débit, et on dit précisément ce qui manque. Les
   * commandes restent « à régler » (le client pourra les payer depuis son
   * portefeuille après une recharge).
   */
  if (!check.sufficient) {
    return {
      ok: false,
      paid: false,
      errors: [
        `Solde IBX insuffisant : il vous manque ${check.shortfall.toLocaleString("fr-FR")} FCFA `
        + `(disponible ${check.available.toLocaleString("fr-FR")} FCFA pour `
        + `${check.needed.toLocaleString("fr-FR")} FCFA à régler). Rechargez votre portefeuille puis validez à nouveau.`,
      ],
      available: check.available,
      needed: check.needed,
      shortfall: check.shortfall,
      transactionIds: [],
    };
  }

  const transactionIds: string[] = [];

  for (const orderId of orderIds) {
    const result = await payOrderWithWallet(supabase, { userId: params.userId, orderId });

    if (!result.ok) {
      /**
       * Échec en cours de route (rare : le solde a été vérifié juste avant). On le
       * dit franchement au lieu de laisser croire que tout est réglé.
       */
      return {
        ok: false,
        paid: transactionIds.length > 0,
        errors: result.errors,
        available: check.available,
        needed: check.needed,
        shortfall: check.shortfall,
        transactionIds,
      };
    }

    if (result.transactionId) transactionIds.push(result.transactionId);
  }

  return {
    ok: true,
    paid: true,
    errors: [],
    available: roundAmount(check.available - needed),
    needed: check.needed,
    shortfall: 0,
    transactionIds,
  };
}

export async function releaseOrderFunds(
  supabase: ServiceClient,
  params: {
    orderId: string;
    actorId?: string | null;
    deliveryId?: string | null;
    /**
     * Montant EXACT à libérer (part vendeur calculée par le partage de la
     * mission : produit − commission). Sans lui, l'ancien calcul
     * (`total − commission`) libérait aussi la part livraison, qui revient au
     * livreur : le vendeur était payé deux fois.
     */
    amount?: number | null;
    sellerId?: string | null;
  },
): Promise<{ ok: boolean; errors: string[]; released: number }> {
  const { data: orderRow } = await supabase
    .from("orders")
    .select("id, total_amount, currency, wallet_transaction_id, payment_method")
    .eq("id", params.orderId)
    .maybeSingle();

  const order = orderRow as Record<string, unknown> | null;
  if (!order || !order.wallet_transaction_id) {
    return {
      ok: false,
      errors: ["Cette commande n'a pas été réglée par le portefeuille : rien à débloquer."],
      released: 0,
    };
  }

  let sellerId = params.sellerId ?? null;
  if (!sellerId) {
    const { data: itemRows } = await supabase
      .from("order_items")
      .select("seller_id")
      .eq("order_id", params.orderId)
      .limit(1);

    sellerId =
      ((itemRows ?? []) as { seller_id?: unknown }[])
        .map((row) => (row.seller_id ? String(row.seller_id) : ""))
        .find((value) => value.length > 0) ?? null;
  }

  if (!sellerId) return { ok: false, errors: ["Vendeur introuvable pour cette commande."], released: 0 };

  const total = roundAmount(Number(order.total_amount) || 0);
  let net =
    params.amount !== null && params.amount !== undefined && Number.isFinite(params.amount)
      ? roundAmount(Number(params.amount))
      : roundAmount(total - computePlatformFee(total));

  if (order.payment_method === "cash_on_delivery") {
    // Une facture avec frais à la remise crédite en attente uniquement la part réglée via Wallet.
    const { data: entries, error: entryError } = await supabase.from("ledger_entries")
      .select("amount,wallet_accounts!inner(kind)").eq("transaction_id", order.wallet_transaction_id)
      .eq("direction", "credit").eq("wallet_accounts.kind", "pending");
    if (entryError || !entries?.length) {
      return { ok: false, errors: ["La part Wallet du vendeur ne peut pas être vérifiée."], released: 0 };
    }
    const credits = entries as { amount: number | string }[];
    net = roundAmount(credits.reduce((sum, entry) => sum + Number(entry.amount), 0));
  }
  if (net <= 0) return { ok: false, errors: ["Montant à débloquer invalide."], released: 0 };

  const { error } = await supabase.rpc("wallet_release_sale", {
    p_seller_id: sellerId,
    p_amount: net,
    p_idempotency_key: `REL-${params.orderId}`,
    p_order_id: params.orderId,
    p_delivery_id: params.deliveryId ?? null,
    p_currency: String(order.currency ?? WALLET_CURRENCY),
  });

  if (error) {
    const message = String(error.message ?? "");
    return {
      ok: false,
      errors: [
        /insuffisant/i.test(message)
          ? "Aucun montant en attente à débloquer pour cette commande (déjà libéré)."
          : "Le déblocage des fonds a échoué.",
      ],
      released: 0,
    };
  }

  await recordWalletAudit(supabase, {
    actorId: params.actorId ?? null,
    walletId: null,
    action: "order.funds_released",
    entityType: "order",
    entityId: params.orderId,
    details: { net, sellerId, deliveryId: params.deliveryId ?? null },
  });

  return { ok: true, errors: [], released: net };
}
