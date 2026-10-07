/**
 * IBXpress – Retraits : exécution et annulation (SERVEUR UNIQUEMENT).
 *
 * C'est le SEUL endroit où l'argent quitte définitivement la plateforme :
 *   * `settleWithdrawal(succeeded = true)`  → bloqué → hors plateforme (payé) ;
 *   * `settleWithdrawal(succeeded = false)` → bloqué → disponible (fonds rendus).
 *
 * Les deux appels sont IDEMPOTENTS : rejouer le même résultat ne déplace jamais
 * l'argent deux fois (clé `...:settle`).
 */

import { assertDbOk } from "../supabaseServer";
import { WALLET_CURRENCY } from "./constants";
import { cleanNote } from "./rules";
import { mapWithdrawalRow, type DbRow, type WithdrawalView } from "./types";
import { recordWalletAudit } from "./walletAudit";
import type { ServiceClient } from "./walletService";

export async function settleWithdrawal(
  supabase: ServiceClient,
  params: {
    withdrawalId: string;
    succeeded: boolean;
    provider?: string | null;
    providerReference?: string | null;
    failureReason?: string | null;
    actorId?: string | null;
  },
): Promise<WithdrawalView | null> {
  const { data: current, error: readError } = await supabase
    .from("wallet_withdrawals")
    .select("*")
    .eq("id", params.withdrawalId)
    .maybeSingle();

  assertDbOk(readError, "wallet_withdrawals");

  const withdrawal = current as DbRow | null;
  if (!withdrawal) return null;

  const status = String(withdrawal.status);
  if (status === "paid" || status === "failed" || status === "cancelled") {
    // Déjà tranché : on renvoie l'état existant, sans nouveau mouvement.
    return mapWithdrawalRow(withdrawal);
  }

  const walletId = String(withdrawal.wallet_id);
  const amount = Number(withdrawal.amount) || 0;
  const currency = String(withdrawal.currency ?? WALLET_CURRENCY);
  const holdId = withdrawal.hold_id ? String(withdrawal.hold_id) : null;

  if (!holdId) {
    throw new Error(
      "Ce retrait n'a pas de réserve associée : état incohérent, intervention administrative requise.",
    );
  }

  const { error: settleError } = await supabase.rpc("wallet_withdrawal_settle", {
    p_wallet_id: walletId,
    p_hold_id: holdId,
    p_amount: amount,
    p_succeeded: params.succeeded,
    p_idempotency_key: `${String(withdrawal.idempotency_key)}:settle`,
    p_provider: params.provider ?? null,
    p_provider_ref: params.providerReference ?? null,
    p_currency: currency,
  });

  assertDbOk(settleError, "wallet_withdrawal_settle");

  const { data: updated, error: updateError } = await supabase
    .from("wallet_withdrawals")
    .update({
      status: params.succeeded ? "paid" : "failed",
      provider: params.provider ?? null,
      provider_reference: params.providerReference ?? null,
      failure_reason: params.succeeded
        ? null
        : cleanNote(params.failureReason) ?? "Échec côté partenaire",
      approved_by: params.actorId ?? null,
      approved_at: new Date().toISOString(),
    })
    .eq("id", params.withdrawalId)
    .select("*")
    .maybeSingle();

  assertDbOk(updateError, "wallet_withdrawals");

  /**
   * UNE SEULE PORTE DE SORTIE (§règle du portefeuille livreur) : si ce retrait a
   * vidé des gains de livraison, les rémunérations concernées sont marquées
   * « versées » avec la référence du retrait. Sans cette étape, l'administration
   * verrait encore des gains « disponibles » alors que l'argent est déjà parti.
   *
   * Un échec ici N'ANNULE PAS le retrait (l'argent est sorti) : il est signalé,
   * et la fonction reste rejouable.
   */
  if (params.succeeded) {
    const reference =
      params.providerReference
      ?? (withdrawal.reference ? String(withdrawal.reference) : null)
      ?? params.withdrawalId;

    const { error: bridgeError } = await supabase.rpc("wallet_mark_courier_payouts_paid", {
      p_wallet_id: walletId,
      p_amount: amount,
      p_reference: reference,
    });

    if (bridgeError) {
      console.warn(`[wallet] rémunérations de livraison non soldées : ${bridgeError.message}`);
    }
  }

  await recordWalletAudit(supabase, {
    actorId: params.actorId ?? null,
    walletId,
    action: params.succeeded ? "withdrawal.paid" : "withdrawal.failed",
    entityType: "withdrawal",
    entityId: params.withdrawalId,
    details: {
      amount,
      provider: params.provider ?? null,
      providerReference: params.providerReference ?? null,
      failureReason: params.failureReason ?? null,
    },
  });

  return updated ? mapWithdrawalRow(updated as DbRow) : null;
}

/** Annulation par l'utilisateur : la réserve est libérée, les fonds reviennent. */
export async function cancelWithdrawal(
  supabase: ServiceClient,
  params: { withdrawalId: string; userId: string },
): Promise<WithdrawalView | null> {
  const { data: current, error } = await supabase
    .from("wallet_withdrawals")
    .select("*")
    .eq("id", params.withdrawalId)
    .maybeSingle();

  assertDbOk(error, "wallet_withdrawals");

  const withdrawal = current as DbRow | null;
  if (!withdrawal) return null;
  if (String(withdrawal.requested_by) !== params.userId) {
    throw new Error("Cette demande de retrait ne vous appartient pas.");
  }
  if (String(withdrawal.status) !== "pending") {
    throw new Error("Seule une demande en attente peut être annulée.");
  }

  const settled = await settleWithdrawal(supabase, {
    withdrawalId: params.withdrawalId,
    succeeded: false,
    failureReason: "Annulée par l'utilisateur",
    actorId: params.userId,
  });

  if (settled) {
    await supabase
      .from("wallet_withdrawals")
      .update({ status: "cancelled" })
      .eq("id", params.withdrawalId);
  }

  return settled ? { ...settled, status: "cancelled" } : null;
}
