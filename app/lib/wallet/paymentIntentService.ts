/**
 * IBXpress – Intentions de paiement (SERVEUR).
 *
 * Une intention ne crédite RIEN : elle fixe ce qui est ATTENDU (montant, devise,
 * partenaire, référence) afin que le webhook puisse ensuite être confronté à une
 * référence connue. C'est ce qui empêche un appel entrant d'inventer un crédit.
 */

import { assertDbOk } from "../supabaseServer";
import { WALLET_CURRENCY, PAYMENT_INTENT_TTL_MINUTES } from "./constants";
import { buildIdempotencyKey, roundAmount } from "./rules";
import type { PaymentProvider } from "./webhook";
import type { ServiceClient } from "./walletService";

export interface PaymentIntentView {
  id: string;
  reference: string;
  purpose: string;
  amount: number;
  currency: string;
  provider: string;
  status: string;
  createdAt: string | null;
  expiresAt: string | null;
  /** Phrase affichée au client : jamais un lien de paiement inventé. */
  instructions: string;
}

export async function createTopupIntent(
  supabase: ServiceClient,
  params: { userId: string; amount: number; provider: PaymentProvider; currency?: string },
): Promise<PaymentIntentView> {
  const currency = params.currency ?? WALLET_CURRENCY;
  const amount = roundAmount(params.amount);
  const reference = buildIdempotencyKey("TOP", params.userId, `${Date.now()}`, new Date());
  const expiresAt = new Date(Date.now() + PAYMENT_INTENT_TTL_MINUTES * 60 * 1000).toISOString();

  const { data, error } = await supabase
    .from("payment_intents")
    .insert({
      reference,
      user_id: params.userId,
      purpose: "wallet_topup",
      amount,
      currency,
      provider: params.provider,
      status: "pending",
      metadata: { source: "web" },
      idempotency_key: `${reference}:intent`,
      expires_at: expiresAt,
    })
    .select("*")
    .maybeSingle();

  assertDbOk(error, "payment_intents");
  if (!data) throw new Error("L'intention de paiement n'a pas pu être créée.");

  return {
    id: String(data.id),
    reference,
    purpose: "wallet_topup",
    amount,
    currency,
    provider: params.provider,
    status: "pending",
    createdAt: data.created_at ? String(data.created_at) : null,
    expiresAt,
    instructions:
      "Le partenaire de paiement n'est pas encore activé sur cette installation : le montant n'est pas "
      + "prélevé. Votre intention est enregistrée avec sa référence et sera payable dès l'ouverture du "
      + "compte marchand.",
  };
}

/** Intentions récentes d'un utilisateur (pour l'écran Portefeuille). */
export async function listTopupIntents(
  supabase: ServiceClient,
  userId: string,
  limit = 10,
): Promise<PaymentIntentView[]> {
  const { data, error } = await supabase
    .from("payment_intents")
    .select("*")
    .eq("user_id", userId)
    .order("created_at", { ascending: false })
    .limit(Math.min(Math.max(limit, 1), 50));

  assertDbOk(error, "payment_intents");

  return ((data ?? []) as Record<string, unknown>[]).map((row) => ({
    id: String(row.id),
    reference: String(row.reference),
    purpose: String(row.purpose),
    amount: Number(row.amount) || 0,
    currency: String(row.currency ?? WALLET_CURRENCY),
    provider: String(row.provider),
    status: String(row.status),
    createdAt: row.created_at ? String(row.created_at) : null,
    expiresAt: row.expires_at ? String(row.expires_at) : null,
    instructions: "",
  }));
}
