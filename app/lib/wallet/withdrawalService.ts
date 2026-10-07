/**
 * IBXpress – Retraits : demande et réservation (SERVEUR UNIQUEMENT).
 *
 *   1. contrôle du montant, du moyen, des plafonds, des échecs récents ;
 *   2. score de risque (prépare une décision, ne la prend pas seul) ;
 *   3. RÉSERVATION : disponible → bloqué dans le registre ;
 *   4. enregistrement de la demande (référence + niveau de risque).
 *
 * ⚠️ Aucun partenaire de paiement n'est appelé : les connecteurs restent inactifs
 * tant qu'un compte marchand et un cadre juridique ne sont pas en place.
 */

import { assertDbOk } from "../supabaseServer";
import { WALLET_CURRENCY, type WithdrawalMethod } from "./constants";
import {
  assessWithdrawalRisk,
  buildIdempotencyKey,
  maskDestination,
  validateWithdrawalRequest,
  type RiskAssessment,
} from "./rules";
import { mapWithdrawalRow, type DbRow, type WithdrawalView } from "./types";
import { recordRiskEvent, recordWalletAudit } from "./walletAudit";
import { SANDBOX_REFERENCE_PREFIX } from "./sandbox";
import { loadSandboxSettings } from "./settingsService";
import { verifyPinForOperation } from "./pinService";
import { settleWithdrawal } from "./withdrawalSettlement";
import {
  getWalletSummary,
  getWithdrawalCounters,
  isNewWithdrawalDestination,
  type ServiceClient,
} from "./walletService";

export interface WithdrawalRequestResult {
  ok: boolean;
  errors: string[];
  withdrawal: WithdrawalView | null;
  risk: RiskAssessment | null;
}

export interface RequestWithdrawalParams {
  walletId: string;
  userId: string;
  amount: number;
  method: WithdrawalMethod;
  destination: string;
  currency?: string;
  /**
   * Code PIN du portefeuille, saisi par l'utilisateur.
   *
   * Le PIN est VOLONTAIRE : s'il est activé, il est exigé pour CE retrait (quel
   * que soit le montant) — c'est la protection que l'utilisateur a choisie. S'il
   * n'est pas activé, cette valeur est ignorée.
   */
  pin?: unknown;
  /** Ancien drapeau client conservé par compatibilité : il n'autorise PLUS rien. */
  reauthenticated?: boolean;
  idempotencyKey?: string;
  /**
   * Mode simulation : la demande est réglée IMMÉDIATEMENT en « payée », sans
   * attendre le traitement d'un administrateur. Utile tant qu'aucun agrégateur
   * n'est branché. Le mouvement reste identifié (`provider = 'sandbox'`).
   */
  sandbox?: boolean;
}

/** Enregistre une demande de retrait et RÉSERVE les fonds. */
export async function requestWithdrawal(
  supabase: ServiceClient,
  params: RequestWithdrawalParams,
): Promise<WithdrawalRequestResult> {
  const currency = params.currency ?? WALLET_CURRENCY;
  const destinationHint = maskDestination(params.destination);

  const summary = await getWalletSummary(supabase, params.walletId);
  const counters = await getWithdrawalCounters(supabase, params.walletId);

  const validation = validateWithdrawalRequest({
    amount: params.amount,
    method: params.method,
    destinationHint: params.destination,
    availableBalance: summary.available,
    pendingCount: counters.pendingCount,
    recentFailedCount: counters.recentFailedCount,
  });

  if (!validation.ok) {
    return { ok: false, errors: validation.errors, withdrawal: null, risk: null };
  }

  /**
   * Au-delà du plafond d'EXÉCUTION AUTOMATIQUE, la demande n'est pas refusée :
   * elle part en VÉRIFICATION HUMAINE (le score de risque ci-dessous la classe
   * « review »). Refuser ici empêcherait un vendeur légitime de demander son
   * argent, sans qu'un administrateur puisse rien traiter.
   */

  /**
   * CODE PIN : contrôle AVANT toute réservation de fonds. Si l'utilisateur a
   * activé un PIN, il est exigé ici — pour tous les montants, pas seulement les
   * gros. Aucun mouvement n'a lieu si le code est faux (ou verrouillé).
   */
  const pinCheck = await verifyPinForOperation(supabase, {
    userId: params.userId,
    pin: params.pin,
  });
  if (!pinCheck.ok) {
    return { ok: false, errors: [pinCheck.message], withdrawal: null, risk: null };
  }

  const newDestination = await isNewWithdrawalDestination(
    supabase,
    params.walletId,
    destinationHint,
  );

  const risk = assessWithdrawalRisk({
    amount: validation.amount,
    newDestination,
    pendingCount: counters.pendingCount,
    recentFailedCount: counters.recentFailedCount,
  });

  if (risk.decision === "block") {
    // Blocage EXPLIQUÉ et journalisé : l'utilisateur n'est pas laissé sans réponse,
    // et un administrateur peut lever la vérification.
    await recordRiskEvent(supabase, {
      userId: params.userId,
      walletId: params.walletId,
      kind: "withdrawal_large",
      severity: "high",
      score: risk.score,
      details: { reasons: risk.reasons, amount: validation.amount },
    });

    return {
      ok: false,
      errors: [
        "Ce retrait doit être vérifié par notre équipe (montant inhabituel ou destination nouvelle)."
          + " Vous serez prévenu dès sa validation.",
      ],
      withdrawal: null,
      risk,
    };
  }

  return reserveAndRecord(supabase, params, validation.amount, destinationHint, risk, currency);
}

/**
 * Réserve les fonds puis enregistre la demande.
 * En cas d'échec de l'enregistrement, la réserve est immédiatement libérée : on ne
 * laisse jamais un montant bloqué sans demande associée.
 */
async function reserveAndRecord(
  supabase: ServiceClient,
  params: RequestWithdrawalParams,
  amount: number,
  destinationHint: string,
  risk: RiskAssessment,
  currency: string,
): Promise<WithdrawalRequestResult> {
  const idempotencyKey =
    params.idempotencyKey ?? buildIdempotencyKey("WD", params.userId, `${Date.now()}`, new Date());

  const { data: reserveData, error: reserveError } = await supabase.rpc(
    "wallet_withdrawal_reserve",
    {
      p_wallet_id: params.walletId,
      p_amount: amount,
      p_idempotency_key: idempotencyKey,
      p_reason: `Demande de retrait (${params.method})`,
      p_currency: currency,
    },
  );

  if (reserveError) {
    // Message destiné à l'utilisateur : « solde insuffisant » doit rester lisible.
    const message = String(reserveError.message ?? "");
    return {
      ok: false,
      errors: [
        /insuffisant/i.test(message)
          ? "Solde disponible insuffisant pour ce retrait."
          : "Le retrait n'a pas pu être réservé : réessayez dans un instant.",
      ],
      withdrawal: null,
      risk,
    };
  }

  const reserved = (Array.isArray(reserveData) ? reserveData[0] : reserveData) as DbRow | null;
  const transactionId = reserved && reserved.transaction_id ? String(reserved.transaction_id) : null;
  const holdId = reserved && reserved.hold_id ? String(reserved.hold_id) : null;

  const { data: inserted, error: insertError } = await supabase
    .from("wallet_withdrawals")
    .insert({
      reference: buildIdempotencyKey("WDREF", params.userId, `${Date.now()}`, new Date()),
      wallet_id: params.walletId,
      requested_by: params.userId,
      amount,
      currency,
      method: params.method,
      destination_hint: destinationHint,
      status: "pending",
      risk_score: risk.score,
      risk_level: risk.level,
      reauthenticated_at: params.reauthenticated ? new Date().toISOString() : null,
      hold_id: holdId,
      transaction_id: transactionId,
      idempotency_key: `${idempotencyKey}:request`,
    })
    .select("*")
    .maybeSingle();

  if (insertError || !inserted) {
    if (holdId) {
      await supabase.rpc("wallet_withdrawal_settle", {
        p_wallet_id: params.walletId,
        p_hold_id: holdId,
        p_amount: amount,
        p_succeeded: false,
        p_idempotency_key: `${idempotencyKey}:rollback`,
        p_provider: null,
        p_provider_ref: "Enregistrement impossible",
        p_currency: currency,
      });
    }
    return {
      ok: false,
      errors: ["La demande de retrait n'a pas pu être enregistrée : aucun montant n'a été prélevé."],
      withdrawal: null,
      risk,
    };
  }

  await recordWalletAudit(supabase, {
    actorId: params.userId,
    walletId: params.walletId,
    action: "withdrawal.request",
    entityType: "withdrawal",
    entityId: String(inserted.id ?? ""),
    details: {
      amount,
      method: params.method,
      destination: destinationHint,
      riskScore: risk.score,
      riskLevel: risk.level,
      reauthenticated: params.reauthenticated,
    },
  });

  /**
   * MODE SIMULATION : la demande est réglée tout de suite, exactement comme si un
   * partenaire avait payé — c'est-à-dire par la même fonction `settle` (réserve →
   * hors plateforme). Aucun chemin de code parallèle n'est créé.
   *
   * L'interrupteur est celui de l'ADMINISTRATION (`wallet_settings`, migration 69) :
   * une demande marquée « sim » ne se règle automatiquement que si le mode est
   * réellement actif. Sinon elle reste « en attente », traitée par un humain.
   */
  if (params.sandbox === true) {
    const settings = await loadSandboxSettings(supabase);

    if (settings.enabled) {
      const settled = await settleWithdrawal(supabase, {
        withdrawalId: String(inserted.id),
        succeeded: true,
        provider: "sandbox",
        providerReference: `${SANDBOX_REFERENCE_PREFIX}-PAYOUT-${Date.now()}`,
        actorId: params.userId,
      });

      return {
        ok: true,
        errors: [],
        withdrawal: settled ?? mapWithdrawalRow(inserted as DbRow),
        risk,
      };
    }
  }

  return { ok: true, errors: [], withdrawal: mapWithdrawalRow(inserted as DbRow), risk };
}
