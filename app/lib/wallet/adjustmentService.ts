/**
 * IBXpress – Ajustements de portefeuille (SERVEUR, ADMINISTRATION).
 *
 * PRINCIPE : un administrateur ne modifie JAMAIS un solde. Il dépose une DEMANDE
 * motivée ; un SECOND administrateur l'approuve ; l'écriture est alors portée au
 * registre avec l'auteur réel, l'heure, l'IP et le motif. On peut donc toujours
 * répondre à « qui a crédité ce vendeur, quand, et pourquoi ? ».
 */

import { assertDbOk } from "../supabaseServer";
import { WALLET_CURRENCY } from "./constants";
import { buildIdempotencyKey, cleanNote, cleanReason, roundAmount } from "./rules";
import { mapAdjustmentRow, type DbRow, type WalletAdjustmentView } from "./types";
import { recordWalletAudit } from "./walletAudit";
import type { ServiceClient } from "./walletService";

export interface AdjustmentRequestParams {
  walletId: string;
  accountKind: "available" | "pending" | "hold" | "dispute" | "reserve" | "fee";
  direction: "debit" | "credit";
  amount: number;
  reason: string;
  justification?: string | null;
  actorId: string;
  ip?: string | null;
  device?: string | null;
  currency?: string;
}

/** Dépose une demande d'ajustement (aucun mouvement d'argent à ce stade). */
export async function requestAdjustment(
  supabase: ServiceClient,
  params: AdjustmentRequestParams,
): Promise<{ ok: boolean; errors: string[]; adjustment: WalletAdjustmentView | null }> {
  const errors: string[] = [];
  const amount = roundAmount(params.amount);
  const reason = cleanReason(params.reason);

  if (!Number.isFinite(amount) || amount <= 0) {
    errors.push("Le montant de l'ajustement doit être supérieur à 0.");
  }
  if (!reason) {
    errors.push("Le motif est obligatoire (5 caractères minimum).");
  }
  if (params.direction !== "debit" && params.direction !== "credit") {
    errors.push("Le sens de l'ajustement est invalide.");
  }
  if (errors.length > 0) return { ok: false, errors, adjustment: null };

  const { data, error } = await supabase
    .from("wallet_adjustments")
    .insert({
      reference: buildIdempotencyKey("ADJ", params.actorId, `${Date.now()}`, new Date()),
      wallet_id: params.walletId,
      account_kind: params.accountKind,
      direction: params.direction,
      amount,
      currency: params.currency ?? WALLET_CURRENCY,
      reason,
      justification: cleanNote(params.justification),
      status: "pending_approval",
      requested_by: params.actorId,
      requested_ip: params.ip ?? null,
      requested_device: params.device ?? null,
    })
    .select("*")
    .maybeSingle();

  assertDbOk(error, "wallet_adjustments");

  if (!data) {
    return {
      ok: false,
      errors: ["La demande d'ajustement n'a pas pu être enregistrée."],
      adjustment: null,
    };
  }

  await recordWalletAudit(supabase, {
    actorId: params.actorId,
    walletId: params.walletId,
    action: "adjustment.request",
    entityType: "wallet_adjustment",
    entityId: String(data.id),
    details: { amount, direction: params.direction, reason, accountKind: params.accountKind },
    ip: params.ip ?? null,
    device: params.device ?? null,
  });

  return { ok: true, errors: [], adjustment: mapAdjustmentRow(data as DbRow) };
}

/** Demandes en attente : ce que l'écran d'administration doit montrer. */
export async function listPendingAdjustments(
  supabase: ServiceClient,
  limit = 50,
): Promise<WalletAdjustmentView[]> {
  const { data, error } = await supabase
    .from("wallet_adjustments")
    .select("*")
    .eq("status", "pending_approval")
    .order("created_at", { ascending: true })
    .limit(Math.min(Math.max(limit, 1), 200));

  assertDbOk(error, "wallet_adjustments");

  return ((data ?? []) as DbRow[]).map(mapAdjustmentRow);
}

/** Derniers ajustements appliqués (journal lisible par l'administration). */
export async function listAppliedAdjustments(
  supabase: ServiceClient,
  limit = 50,
): Promise<WalletAdjustmentView[]> {
  const { data, error } = await supabase
    .from("wallet_adjustments")
    .select("*")
    .eq("status", "applied")
    .order("approved_at", { ascending: false })
    .limit(Math.min(Math.max(limit, 1), 200));

  assertDbOk(error, "wallet_adjustments");

  return ((data ?? []) as DbRow[]).map(mapAdjustmentRow);
}

/**
 * Approuve une demande : c'est ICI que l'argent bouge, et seulement si
 * l'approbateur est une AUTRE personne que le demandeur.
 */
export async function approveAdjustment(
  supabase: ServiceClient,
  params: { adjustmentId: string; approverId: string; ip?: string | null; device?: string | null },
): Promise<{ ok: boolean; errors: string[]; adjustment: WalletAdjustmentView | null }> {
  const { data: current, error: readError } = await supabase
    .from("wallet_adjustments")
    .select("*")
    .eq("id", params.adjustmentId)
    .maybeSingle();

  assertDbOk(readError, "wallet_adjustments");

  const adjustment = current as DbRow | null;
  if (!adjustment) {
    return { ok: false, errors: ["Demande d'ajustement introuvable."], adjustment: null };
  }

  if (String(adjustment.status) !== "pending_approval") {
    return {
      ok: false,
      errors: [`Cette demande n'est plus en attente (état : ${String(adjustment.status)}).`],
      adjustment: null,
    };
  }

  if (String(adjustment.requested_by) === params.approverId) {
    // Règle des deux personnes : également garantie par une contrainte en base.
    return {
      ok: false,
      errors: ["Un ajustement doit être approuvé par une personne autre que celle qui l'a demandé."],
      adjustment: null,
    };
  }

  const { error: applyError } = await supabase.rpc("wallet_adjustment_apply", {
    p_adjustment_id: params.adjustmentId,
    p_approver_id: params.approverId,
    p_idempotency_key: `${String(adjustment.idempotency_key ?? adjustment.reference)}:apply`,
  });

  if (applyError) {
    const message = String(applyError.message ?? "");
    if (/AUTRE personne/i.test(message)) {
      return {
        ok: false,
        errors: ["Un ajustement doit être approuvé par une personne autre que le demandeur."],
        adjustment: null,
      };
    }
    assertDbOk(applyError, "wallet_adjustment_apply");
  }

  const { data: updated, error: updateError } = await supabase
    .from("wallet_adjustments")
    .update({ status: "applied" })
    .eq("id", params.adjustmentId)
    .select("*")
    .maybeSingle();

  assertDbOk(updateError, "wallet_adjustments");

  await recordWalletAudit(supabase, {
    actorId: params.approverId,
    walletId: String(adjustment.wallet_id),
    action: "adjustment.applied",
    entityType: "wallet_adjustment",
    entityId: params.adjustmentId,
    details: {
      reference: String(adjustment.reference ?? ""),
      amount: Number(adjustment.amount) || 0,
      direction: String(adjustment.direction),
      requestedBy: String(adjustment.requested_by),
      approvedBy: params.approverId,
    },
    ip: params.ip ?? null,
    device: params.device ?? null,
  });

  return { ok: true, errors: [], adjustment: updated ? mapAdjustmentRow(updated as DbRow) : null };
}

/** Refus motivé : rien ne bouge, la demande reste consultable. */
export async function rejectAdjustment(
  supabase: ServiceClient,
  params: { adjustmentId: string; actorId: string; rejectionReason: string },
): Promise<{ ok: boolean; errors: string[]; adjustment: WalletAdjustmentView | null }> {
  const reason = cleanNote(params.rejectionReason);
  if (!reason) return { ok: false, errors: ["Un refus doit être motivé."], adjustment: null };

  const { data, error } = await supabase
    .from("wallet_adjustments")
    .update({
      status: "rejected",
      rejected_by: params.actorId,
      rejected_at: new Date().toISOString(),
      rejection_reason: reason,
    })
    .eq("id", params.adjustmentId)
    .eq("status", "pending_approval")
    .select("*")
    .maybeSingle();

  assertDbOk(error, "wallet_adjustments");

  if (!data) {
    return {
      ok: false,
      errors: ["Cette demande n'est plus en attente : elle n'a pas été refusée."],
      adjustment: null,
    };
  }

  await recordWalletAudit(supabase, {
    actorId: params.actorId,
    walletId: String(data.wallet_id),
    action: "adjustment.rejected",
    entityType: "wallet_adjustment",
    entityId: params.adjustmentId,
    details: { rejectionReason: reason },
  });

  return { ok: true, errors: [], adjustment: mapAdjustmentRow(data as DbRow) };
}
