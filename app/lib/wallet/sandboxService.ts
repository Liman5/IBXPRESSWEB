/**
 * IBXpress – Dépôt SIMULÉ (SERVEUR UNIQUEMENT, mode sandbox).
 *
 * Le dépôt simulé suit EXACTEMENT le chemin d'un vrai dépôt :
 *   intention de paiement (provider `sandbox`) → `wallet_deposit_topup()` → écriture
 *   au registre (hors plateforme → disponible du client).
 *
 * Seule différence : aucun partenaire n'est appelé. C'est ce qui permet de tester
 * la recharge, l'achat et le retrait avant le branchement d'un agrégateur — sans
 * créer un second chemin de code qui, lui, aurait été à jeter.
 */

import { assertDbOk } from "../supabaseServer";
import { WALLET_CURRENCY } from "./constants";
import { assertSandboxEnabled, buildSandboxContext, checkSandboxAmount } from "./sandboxGuard";
import { loadSandboxSettings } from "./settingsService";
import { SANDBOX_MEMO_LABEL, sandboxIdempotencyKey } from "./sandbox";
import { roundAmount } from "./rules";
import { recordWalletAudit } from "./walletAudit";
import { ensureWallet, type ServiceClient } from "./walletService";

export interface SandboxDepositResult {
  ok: boolean;
  errors: string[];
  amount: number;
  reference: string | null;
  /** Solde disponible APRÈS le dépôt (recalculé par la base). */
  availableAfter: number;
}

export async function sandboxDeposit(
  supabase: ServiceClient,
  params: { userId: string; amount: number },
): Promise<SandboxDepositResult> {
  /**
   * Le mode simulation est décidé par l'ADMINISTRATION (table `wallet_settings`,
   * réglée depuis `/admin`) : c'est le seul interrupteur qui compte aujourd'hui.
   */
  const settings = await loadSandboxSettings(supabase);

  const guard = assertSandboxEnabled(settings);
  if (!guard.ok) {
    return { ok: false, errors: [guard.message], amount: 0, reference: null, availableAfter: 0 };
  }

  const context = await buildSandboxContext(supabase, params.userId);
  if (!context.ok) {
    return { ok: false, errors: [context.message], amount: 0, reference: null, availableAfter: 0 };
  }

  // Plafonds (montant par opération + total du jour) : un contrôle AVANT écriture,
  // avec les bornes fixées par l'administration.
  const amountCheck = checkSandboxAmount({
    amount: params.amount,
    kind: "deposit",
    todayTotal: context.todayTotal,
    limits: settings,
  });

  if (!amountCheck.ok) {
    return { ok: false, errors: [amountCheck.message], amount: 0, reference: null, availableAfter: 0 };
  }

  const amount = roundAmount(params.amount);
  const reference = sandboxIdempotencyKey(params.userId, `${Date.now()}`);
  const currency = WALLET_CURRENCY;

  // Intention de paiement : elle marque l'opération comme SIMULÉE et datée.
  const { error: intentError } = await supabase.from("payment_intents").insert({
    reference,
    user_id: params.userId,
    purpose: "wallet_topup",
    amount,
    currency,
    provider: "sandbox",
    status: "succeeded",
    provider_ref: reference,
    metadata: { sandbox: true, note: SANDBOX_MEMO_LABEL },
    idempotency_key: `${reference}:intent`,
  });

  assertDbOk(intentError, "payment_intents");

  await ensureWallet(supabase, params.userId, "customer", currency);

  // MÊME fonction que le dépôt réel : le registre ne connaît pas la différence.
  const { error: depositError } = await supabase.rpc("wallet_deposit_topup", {
    p_user_id: params.userId,
    p_amount: amount,
    p_idempotency_key: reference,
    p_provider: "sandbox",
    p_provider_ref: reference,
    p_currency: currency,
  });

  if (depositError) {
    return {
      ok: false,
      errors: ["Le dépôt simulé n'a pas pu être enregistré au registre."],
      amount,
      reference,
      availableAfter: 0,
    };
  }

  await recordWalletAudit(supabase, {
    actorId: params.userId,
    walletId: null,
    action: "sandbox.deposit",
    entityType: "payment_intent",
    entityId: reference,
    details: { amount, currency, note: SANDBOX_MEMO_LABEL },
  });

  const { data: summaryRows } = await supabase.rpc("wallet_summary", {
    p_wallet_id: context.walletId,
  });

  const row = (Array.isArray(summaryRows) ? summaryRows[0] : summaryRows) as
    | Record<string, unknown>
    | null;

  return {
    ok: true,
    errors: [],
    amount,
    reference,
    availableAfter: Number(row?.available ?? 0) || 0,
  };
}
