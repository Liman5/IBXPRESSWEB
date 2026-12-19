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

import { createHmac } from "node:crypto";
import { WALLET_CURRENCY, type WithdrawalMethod } from "./constants";
import {
  assessWithdrawalRisk,
  maskDestination,
  validateWithdrawalRequest,
  type RiskAssessment,
} from "./rules";
import { mapWithdrawalRow, type DbRow, type WithdrawalView } from "./types";
import { recordRiskEvent } from "./walletAudit";
import { getPinState, verifyPinForOperation } from "./pinService";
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
  sandbox?: boolean;
}

export function withdrawalsEnabled() {
  return (
    process.env.TRUST_WITHDRAWALS === "enabled" &&
    Boolean(process.env.TRUST_DESTINATION_HMAC)
  );
}

/** Enregistre une demande de retrait et RÉSERVE les fonds. */
export async function requestWithdrawal(
  supabase: ServiceClient,
  params: RequestWithdrawalParams,
): Promise<WithdrawalRequestResult> {
  const currency = params.currency ?? WALLET_CURRENCY;
  if (
    params.sandbox ||
    currency !== "XOF" ||
    !Number.isSafeInteger(params.amount) ||
    !withdrawalsEnabled()
  ) {
    return {
      ok: false,
      withdrawal: null,
      risk: null,
      errors: [
        "Retrait indisponible ou montant FCFA incorrect. Aucun fonds réservé.",
      ],
    };
  }
  if (
    !params.idempotencyKey ||
    !/^[a-zA-Z0-9_-]{8,100}$/.test(params.idempotencyKey)
  )
    return {
      ok: false,
      withdrawal: null,
      risk: null,
      errors: ["Référence de demande invalide. Actualisez la page."],
    };
  if (!(await getPinState(supabase, params.userId)).enabled)
    return {
      ok: false,
      withdrawal: null,
      risk: null,
      errors: [
        "Activez votre code PIN de portefeuille pour vérifier ce retrait.",
      ],
    };
  const destinationHint = maskDestination(params.destination);

  const replay = await supabase
    .from("wallet_withdrawals")
    .select("id")
    .eq("requested_by", params.userId)
    .eq("idempotency_key", "WD-" + params.userId + "-" + params.idempotencyKey)
    .maybeSingle();
  if (replay.error)
    return {
      ok: false,
      errors: ["Historique de retrait indisponible."],
      withdrawal: null,
      risk: null,
    };
  const summary = await getWalletSummary(supabase, params.walletId);
  const counters = await getWithdrawalCounters(supabase, params.walletId);

  const validation = validateWithdrawalRequest({
    amount: params.amount,
    method: params.method,
    destinationHint: params.destination,
    availableBalance: replay.data ? params.amount : summary.available,
    pendingCount: replay.data ? 0 : counters.pendingCount,
    recentFailedCount: replay.data ? 0 : counters.recentFailedCount,
  });

  if (!validation.ok) {
    return {
      ok: false,
      errors: validation.errors,
      withdrawal: null,
      risk: null,
    };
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
    return {
      ok: false,
      errors: [pinCheck.message],
      withdrawal: null,
      risk: null,
    };
  }

  const newDestination = await isNewWithdrawalDestination(
    supabase,
    params.walletId,
    destinationHint,
  );

  const risk = assessWithdrawalRisk({
    amount: validation.amount,
    newDestination,
    pendingCount: replay.data ? 0 : counters.pendingCount,
    recentFailedCount: replay.data ? 0 : counters.recentFailedCount,
  });

  if (!replay.data && risk.decision === "block") {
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
        "Ce retrait doit être vérifié par notre équipe (montant inhabituel ou destination nouvelle)." +
          " Vous serez prévenu dès sa validation.",
      ],
      withdrawal: null,
      risk,
    };
  }

  return reserveAndRecord(
    supabase,
    params,
    validation.amount,
    destinationHint,
    risk,
    currency,
  );
}

async function reserveAndRecord(
  supabase: ServiceClient,
  params: RequestWithdrawalParams,
  amount: number,
  destinationHint: string,
  risk: RiskAssessment,
  currency: string,
): Promise<WithdrawalRequestResult> {
  const fingerprint = createHmac("sha256", process.env.TRUST_DESTINATION_HMAC!)
    .update(
      JSON.stringify([
        params.userId,
        params.method,
        params.destination.trim(),
        currency,
      ]),
    )
    .digest("hex");
  const { data, error } = await supabase.rpc("trust_withdraw", {
    p_actor: params.userId,
    p_wallet: params.walletId,
    p_amount: amount,
    p_method: params.method,
    p_hint: destinationHint,
    p_fingerprint: fingerprint,
    p_key: params.idempotencyKey,
    p_score: risk.score,
    p_risk: risk.level,
    p_pin: true,
  });
  const row = Array.isArray(data) ? data[0] : data;
  if (error?.message?.includes("TERMS_REQUIRED"))
    return {
      ok: false,
      withdrawal: null,
      risk,
      errors: [
        "Consultez et acceptez les règlements applicables au retrait dans le centre de confiance.",
      ],
    };
  if (error || !row)
    return {
      ok: false,
      withdrawal: null,
      risk,
      errors: [
        "Réservation non confirmée. Vérifiez votre historique et votre bénéficiaire avant de réessayer.",
      ],
    };
  return {
    ok: true,
    withdrawal: mapWithdrawalRow(row as DbRow),
    errors: [],
    risk,
  };
}
