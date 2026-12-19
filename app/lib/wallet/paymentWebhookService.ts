/** Aucun crédit sans concordance avec une vérification serveur indépendante. */
import { createHash } from "node:crypto";
import { assertDbOk } from "../supabaseServer";
import { HttpError } from "../http";
import {
  normalizeWebhookEvent,
  verifyHexSignature,
  constantTimeEquals,
  type PaymentProvider,
} from "./webhook";
import type { ServiceClient } from "./walletService";

type Event = ReturnType<typeof normalizeWebhookEvent>;
type Provider = Exclude<PaymentProvider, "manual">;
export interface WebhookProcessingResult {
  ok: boolean;
  status: string;
  message: string;
  credited: number;
}

export function chargeMatches(
  provider: Provider,
  event: Event,
  raw: Record<string, unknown>,
) {
  const data = raw.data as Record<string, unknown> | undefined;
  return Boolean(
    data &&
    String(data.id) === event.eventId &&
    data.currency === "XOF" &&
    event.currency === "XOF" &&
    event.amount !== null &&
    data.amount === event.amount * (provider === "paystack" ? 100 : 1) &&
    (provider === "paystack"
      ? data.reference === event.providerReference &&
        data.status === "success" &&
        raw.status === true
      : data.tx_ref === event.providerReference &&
        data.status === "successful" &&
        raw.status === "success"),
  );
}
async function verifyRemote(provider: Provider, event: Event) {
  const key =
    provider === "paystack"
      ? process.env.PAYSTACK_SECRET_KEY
      : process.env.FLUTTERWAVE_SECRET_KEY;
  const permitted=event.providerReference?.startsWith("COM-") ? process.env.TRUST_CASH_PROCESSOR : process.env.TRUST_VERIFIED_TOPUPS
  if (!key || permitted !== provider)
    throw new HttpError(503, "Connecteur en attente de validation.");
  const url =
    provider === "paystack"
      ? "https://api.paystack.co/transaction/verify/" +
        encodeURIComponent(event.providerReference!)
      : "https://api.flutterwave.com/v3/transactions/" +
        event.eventId +
        "/verify";
  try {
    const response = await fetch(url, {
      headers: { Authorization: "Bearer " + key },
      cache: "no-store",
      redirect: "error",
      signal: AbortSignal.timeout(7000),
    });
    if (response.ok) return (await response.json()) as Record<string, unknown>;
  } catch {
    /* Ne jamais inclure une réponse du prestataire dans le journal. */
  }
  throw new HttpError(503, "Vérification temporairement indisponible.");
}
export async function processPaymentWebhook(
  db: ServiceClient,
  params: {
    provider: PaymentProvider;
    rawBody: string;
    payload: Record<string, unknown>;
    request: Request;
    secret: string | null;
  },
): Promise<WebhookProcessingResult> {
  const { provider, secret, rawBody, request } = params;
  if (provider === "manual")
    throw new HttpError(403, "Aucun encaissement manuel par webhook.");
  const header = request.headers.get(
    provider === "paystack" ? "x-paystack-signature" : "verif-hash",
  );
  const verified =
    !!secret &&
    !!header &&
    (provider === "paystack"
      ? verifyHexSignature({ rawBody, secret, signature: header })
      : constantTimeEquals(header, secret));
  const digest = createHash("sha256").update(rawBody).digest("hex");
  async function reject(reason: string) {
    const { error } = await db
      .from("payment_webhooks")
      .insert({
        provider,
        signature_valid: verified,
        payload: { sha256: digest },
        process_result: reason,
      });
    assertDbOk(error, "payment_webhooks");
    return { ok: false, status: reason, message: "Aucun crédit.", credited: 0 };
  }
  if (!verified) return reject("rejected_signature");
  const payload = JSON.parse(rawBody);
  if (!payload || typeof payload !== "object" || Array.isArray(payload))
    return reject("rejected_payload");
  const event = normalizeWebhookEvent(provider, payload);
  if (
    event.eventType !==
      (provider === "paystack" ? "charge.success" : "charge.completed") ||
    event.status !== "succeeded"
  )
    return reject("ignored_event");
  if (
    !event.eventId ||
    !/^\d{1,20}$/.test(event.eventId) ||
    !event.providerReference ||
    !/^(?:TOP|COM)-[a-zA-Z0-9-]{1,100}$/.test(event.providerReference) ||
    event.amount === null ||
    event.currency !== "XOF"
  )
    return reject("rejected_incomplete");
  const { data: intent, error } = await db
    .from("payment_intents")
    .select("id,amount,currency,user_id,purpose,status,provider_ref")
    .eq("provider", provider)
    .eq("reference", event.providerReference)
    .maybeSingle();
  assertDbOk(error, "payment_intents");
  if (
    !intent ||
    intent.purpose !== (event.providerReference.startsWith("COM-")?"commission":"wallet_topup") ||
    Number(intent.amount) !== event.amount ||
    intent.currency !== event.currency ||
    (intent.provider_ref && intent.provider_ref !== event.providerReference)
  )
    return reject("rejected_mismatch");
  if (intent.status === "succeeded" && intent.purpose!=="commission")
    return {
      ok: true,
      status: "duplicate",
      message: "Déjà traité.",
      credited: 0,
    };
  if (intent.status !== "pending" && intent.status!=="succeeded") return reject("rejected_state");
  const remote = await verifyRemote(provider, event);
  if (!chargeMatches(provider, event, remote))
    return reject("rejected_verification");
  const { data: posted, error: postError } = await db.rpc(
    intent.purpose==="commission"?"trust_settle_commission":"trust_verified_topup",
    {
      ...(intent.purpose==="commission"?{p_success:true}:{}),
      p_provider: provider,
      p_reference: event.providerReference,
      p_event: event.eventId,
      p_amount: event.amount,
      p_user: intent.user_id,
      p_intent: intent.id,
      p_digest: digest,
    },
  );
  assertDbOk(postError, "règlement vérifié");
  if(intent.purpose==="commission")return {ok:true,status:posted?"confirmed":"duplicate",message:"Commission rapprochée.",credited:0}
  return {
    ok: true,
    status: posted ? "credited" : "duplicate",
    message: posted ? "Crédit confirmé." : "Déjà traité.",
    credited: posted ? event.amount : 0,
  };
}
