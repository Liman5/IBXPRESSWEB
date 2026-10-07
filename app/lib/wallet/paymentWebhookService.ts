/**
 * IBXpress – Traitement des webhooks de paiement (SERVEUR).
 *
 * Ordre IMPOSÉ : signature → référence connue → montant → devise → événement déjà
 * traité → crédit au registre. Un webhook refusé est CONSERVÉ (c'est une
 * information de sécurité) et la réponse reste `200` : un partenaire qui reçoit une
 * erreur rejoue indéfiniment.
 */

import { assertDbOk } from "../supabaseServer";
import { WALLET_CURRENCY } from "./constants";
import { roundAmount } from "./rules";
import { recordWalletAudit } from "./walletAudit";
import { normalizeWebhookEvent, verifyHexSignature, type PaymentProvider } from "./webhook";
import { ensureWallet, type ServiceClient } from "./walletService";

export interface WebhookProcessingResult {
  ok: boolean;
  status: string;
  message: string;
  credited: number;
}

function readSignature(provider: PaymentProvider, request: Request): string | null {
  if (provider === "paystack") return request.headers.get("x-paystack-signature");
  if (provider === "flutterwave") return request.headers.get("verif-hash");
  return null;
}

export async function processPaymentWebhook(
  supabase: ServiceClient,
  params: {
    provider: PaymentProvider;
    rawBody: string;
    payload: Record<string, unknown>;
    request: Request;
    secret: string | null;
  },
): Promise<WebhookProcessingResult> {
  const event = normalizeWebhookEvent(params.provider, params.payload);
  const signature = readSignature(params.provider, params.request);

  // Partenaire « manual » : encaissement constaté par un administrateur, non signé.
  const signatureValid =
    params.provider === "manual"
      ? true
      : params.secret !== null
        ? verifyHexSignature({ rawBody: params.rawBody, secret: params.secret, signature })
        : false;

  const { data: webhookRow, error: webhookError } = await supabase
    .from("payment_webhooks")
    .insert({
      provider: params.provider,
      event_id: event.eventId,
      event_type: event.eventType,
      signature_valid: signatureValid,
      payload: params.payload,
      headers: { signature: signature ?? null },
    })
    .select("id")
    .maybeSingle();

  // Même `event_id` déjà reçu : l'événement a déjà été traité.
  if (webhookError && /duplicate|unique/i.test(String(webhookError.message))) {
    return {
      ok: true,
      status: "duplicate",
      message: "Événement déjà reçu : aucun mouvement supplémentaire.",
      credited: 0,
    };
  }

  assertDbOk(webhookError, "payment_webhooks");

  const webhookId = webhookRow ? String(webhookRow.id) : null;

  const finish = async (status: string, message: string, credited: number) => {
    if (webhookId) {
      await supabase
        .from("payment_webhooks")
        .update({
          processed: status === "credited",
          process_result: status,
          process_error: signatureValid ? null : "signature invalide",
          processed_at: new Date().toISOString(),
        })
        .eq("id", webhookId);
    }
    return { ok: true, status, message, credited };
  };

  if (!signatureValid) {
    return finish(
      "rejected_signature",
      "Signature invalide : aucun crédit appliqué. L'événement est conservé pour analyse.",
      0,
    );
  }

  if (event.status !== "succeeded") {
    return finish(`ignored_${event.status}`, "Événement non concluant : rien à créditer.", 0);
  }

  if (!event.providerReference) {
    return finish("rejected_missing_reference", "Référence absente : crédit impossible.", 0);
  }

  return creditKnownIntent(supabase, params, event, finish);
}

type Finish = (status: string, message: string, credited: number) => Promise<WebhookProcessingResult>;

/**
 * Crédite le portefeuille APRÈS avoir confronté l'événement à l'intention connue.
 * Chaque échec de contrôle donne un statut explicite : on saura toujours pourquoi
 * un paiement n'a pas été crédité.
 */
async function creditKnownIntent(
  supabase: ServiceClient,
  params: { provider: PaymentProvider; payload: Record<string, unknown> },
  event: ReturnType<typeof normalizeWebhookEvent>,
  finish: Finish,
): Promise<WebhookProcessingResult> {
  const { data: intent, error: intentError } = await supabase
    .from("payment_intents")
    .select("*")
    .eq("provider", params.provider)
    .or(`provider_ref.eq.${event.providerReference},reference.eq.${event.providerReference}`)
    .maybeSingle();

  assertDbOk(intentError, "payment_intents");

  if (!intent) {
    return finish(
      "rejected_unknown_reference",
      "Aucune intention ne correspond à cette référence : crédit refusé.",
      0,
    );
  }

  const intentAmount = roundAmount(Number(intent.amount) || 0);

  if (event.amount !== null && roundAmount(event.amount) !== intentAmount) {
    return finish(
      "rejected_amount_mismatch",
      `Montant reçu (${event.amount}) différent de l'intention (${intentAmount}) : crédit refusé.`,
      0,
    );
  }

  if (event.currency && String(intent.currency).toUpperCase() !== event.currency) {
    return finish("rejected_currency_mismatch", "Devise différente de l'intention : crédit refusé.", 0);
  }

  const currency = String(intent.currency ?? WALLET_CURRENCY);

  // Contrainte d'unicité (provider, provider_reference) : double crédit impossible.
  const { error: txError } = await supabase.from("payment_transactions").insert({
    intent_id: String(intent.id),
    provider: params.provider,
    provider_reference: event.providerReference,
    amount: intentAmount,
    currency,
    status: "succeeded",
    raw_payload: params.payload,
  });

  if (txError) {
    if (/duplicate|unique/i.test(String(txError.message))) {
      return finish("already_credited", "Paiement déjà crédité : aucun doublon créé.", 0);
    }
    assertDbOk(txError, "payment_transactions");
  }

  await ensureWallet(supabase, String(intent.user_id), "customer", currency);

  const { error: depositError } = await supabase.rpc("wallet_deposit_topup", {
    p_user_id: String(intent.user_id),
    p_amount: intentAmount,
    p_idempotency_key: `${params.provider}:${event.providerReference}`,
    p_provider: params.provider,
    p_provider_ref: event.providerReference,
    p_currency: currency,
  });

  assertDbOk(depositError, "wallet_deposit_topup");

  await supabase
    .from("payment_intents")
    .update({ status: "succeeded", provider_ref: event.providerReference })
    .eq("id", String(intent.id));

  await recordWalletAudit(supabase, {
    actorId: String(intent.user_id),
    walletId: null,
    action: "wallet.topup",
    entityType: "payment_intent",
    entityId: String(intent.id),
    details: {
      provider: params.provider,
      providerReference: event.providerReference,
      amount: intentAmount,
    },
  });

  return finish("credited", `Recharge de ${intentAmount} créditée.`, intentAmount);
}
