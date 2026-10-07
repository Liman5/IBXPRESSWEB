/**
 * IBXpress – Commandes du client, pour le portefeuille.
 *
 * GET /api/wallet/orders?status=unpaid
 *   → liste les commandes de la personne connectée, avec leur état de paiement.
 *     Sert à proposer « Payer avec mon solde » sur les commandes non réglées.
 *
 * L'identité vient du JETON : on ne voit que ses propres commandes.
 */

import { getQueryParam, handleApiError, jsonOk } from "../../../lib/http";
import { createServiceClient, requireUser } from "../../../lib/supabaseServer";
import { isSettleableOrder } from "../../../lib/wallet/rules";

export const dynamic = "force-dynamic";

export async function GET(request: Request): Promise<Response> {
  try {
    const user = await requireUser(request);
    const supabase = createServiceClient();

    const statusFilter = getQueryParam(request, "status");

    let query = supabase
      .from("orders")
      .select(
        "id, status, payment_status, payment_method, total_amount, currency, created_at, wallet_transaction_id",
      )
      .eq("user_id", user.id)
      .order("created_at", { ascending: false })
      .limit(50);

    if (statusFilter === "unpaid") {
      /**
       * « À régler » = ce qui peut RÉELLEMENT être payé avec le solde IBX.
       *
       * L'ancien filtre (`payment_status <> 'paid'`) remontait tout le reste :
       *   * des commandes en PAIEMENT À LA LIVRAISON (rien à régler en ligne : le
       *     livreur encaisse les frais) ;
       *   * des commandes déjà encaissées par le livreur (`cod_collected`) ;
       *   * des commandes ANNULÉES.
       * Résultat vécu : le client voyait une liste de montants qu'il ne
       * reconnaissait pas, présentés comme des dettes à régler.
       */
      query = query
        .in("payment_status", ["unpaid", "pending"])
        .neq("status", "cancelled");
    }

    const { data, error } = await query;

    if (error) {
      return jsonOk({ orders: [], notice: `Commandes indisponibles : ${error.message}` });
    }

    const orders = ((data ?? []) as Record<string, unknown>[]).map((row) => ({
      id: String(row.id),
      status: String(row.status ?? "pending"),
      paymentStatus: String(row.payment_status ?? "unpaid"),
      paymentMethod: row.payment_method ? String(row.payment_method) : null,
      totalAmount: Number(row.total_amount) || 0,
      currency: String(row.currency ?? "XOF"),
      createdAt: row.created_at ? String(row.created_at) : null,
      paidByWallet: Boolean(row.wallet_transaction_id),
    }));

    /**
     * Double sécurité : la règle est rejouée sur la réponse. Même si la requête
     * SQL évoluait, une commande en paiement à la livraison, déjà encaissée ou
     * annulée ne peut pas être présentée au client comme « à régler ».
     */
    const visible =
      statusFilter === "unpaid" ? orders.filter((order) => isSettleableOrder(order)) : orders;

    return jsonOk({ orders: visible });
  } catch (error) {
    return handleApiError(error);
  }
}
