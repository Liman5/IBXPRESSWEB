/**
 * IBXpress – CLÔTURE ADMINISTRATIVE des commandes impayées (SERVEUR).
 *
 * Reconnaître une créance comme irrécouvrable est une décision d'exploitation :
 * elle retire une recette au vendeur. Elle est donc réservée à l'administration,
 * exige un MOTIF écrit, et laisse une TRACE (qui, quand, pourquoi) sur la
 * commande — sans jamais supprimer l'historique.
 *
 * La commande n'est pas effacée : elle change d'état de paiement et cesse d'être
 * proposée au client, ce qui est exactement le but (ne plus lui présenter des
 * montants qu'il ne reconnaît pas).
 */

import { assertDbOk } from "../supabaseServer";
import {
  isWriteOffCandidate,
  validateWriteOffReason,
  type WriteOffCandidateView,
} from "./paymentPolicy";
import type { ServiceClient } from "../wallet/walletService";

export interface WriteOffResult {
  ok: boolean;
  error: string;
  /** Nombre de commandes réellement clôturées. */
  closed: number;
}

/**
 * Commandes LIVRÉES mais jamais réglées : celles qui restent en dette et que le
 * client ne reconnaît plus. Ce sont les seules candidates naturelles à une
 * clôture — l'administration peut aussi en viser d'autres explicitement.
 */
export async function listWriteOffCandidates(
  supabase: ServiceClient,
  limit = 50,
): Promise<WriteOffCandidateView[]> {
  const { data, error } = await supabase
    .from("orders")
    .select("id, user_id, status, payment_status, payment_method, total_amount, currency, created_at")
    .in("payment_status", ["unpaid", "declared"])
    .order("created_at", { ascending: false })
    .limit(limit);

  assertDbOk(error, "orders");

  return ((data ?? []) as Record<string, unknown>[])
    .filter((row) =>
      isWriteOffCandidate({
        paymentStatus: row.payment_status,
        status: row.status,
      }),
    )
    .map((row) => ({
      id: String(row.id),
      status: String(row.status ?? "pending"),
      paymentStatus: String(row.payment_status ?? "unpaid"),
      paymentMethod: row.payment_method ? String(row.payment_method) : null,
      totalAmount: Number(row.total_amount) || 0,
      currency: String(row.currency ?? "XOF"),
      createdAt: row.created_at ? String(row.created_at) : null,
    }));
}

/**
 * Clôture les commandes indiquées comme impayées.
 *
 * La validation du motif est faite ici ET dans la base : un appel direct à la
 * fonction SQL ne doit pas pouvoir créer une perte anonyme.
 */
export async function writeOffOrders(
  supabase: ServiceClient,
  params: { orderIds: readonly string[]; reason: string; actorId: string },
): Promise<WriteOffResult> {
  const orderIds = Array.from(new Set(params.orderIds.filter((id) => typeof id === "string" && id.length > 0)));

  if (orderIds.length === 0) {
    return { ok: false, error: "Sélectionnez au moins une commande.", closed: 0 };
  }

  const reason = validateWriteOffReason(params.reason);
  if (!reason.ok) return { ok: false, error: reason.error, closed: 0 };

  const { data, error } = await supabase.rpc("admin_write_off_orders", {
    p_order_ids: orderIds,
    p_reason: reason.reason,
    p_actor: params.actorId,
  });

  if (error) {
    const message = String(error.message ?? "");
    if (/does not exist|schema cache|function .* not found|PGRST202/i.test(message)) {
      return {
        ok: false,
        error:
          "La clôture des impayées n'est pas encore installée sur cette base : "
          + "exécutez prisma/sql/76_order_payment_write_off.sql, puis réessayez.",
        closed: 0,
      };
    }
    return { ok: false, error: "La clôture n'a pas abouti. Réessayez.", closed: 0 };
  }

  const closed = Number(data) || 0;
  return {
    ok: true,
    error: "",
    closed,
  };
}
