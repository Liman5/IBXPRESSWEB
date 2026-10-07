/**
 * IBXpress – TRANSFERT d'argent entre deux personnes (SERVEUR).
 *
 * Le solde change de propriétaire : l'émetteur est débité, le destinataire crédité,
 * dans LA MÊME transaction du registre (double-entrée). Aucune création d'argent,
 * aucune commission IBXpress.
 *
 * Ce service ne décide RIEN des montants : il résout le destinataire, lit le solde
 * réel, applique les règles pures de `transferPolicy`, puis laisse la BASE
 * exécuter le transfert (elle vérifie le solde et garantit l'idempotence).
 */

import { assertDbOk } from "../supabaseServer";
import { WALLET_CURRENCY } from "./constants";
import { describeWalletFailure } from "./schemaErrors";
import { classifyRecipient, validateTransferInput, type RecipientKind } from "./transferPolicy";
import { verifyPinForOperation } from "./pinService";
import { roundAmount } from "./rules";
import { recordWalletAudit } from "./walletAudit";
import { getWalletOverview, getWalletSummary, type ServiceClient } from "./walletService";

export interface TransferRecipient {
  userId: string;
  /** Nom affichable, jamais le contact complet. */
  displayName: string;
}

export interface TransferResult {
  ok: boolean;
  errors: string[];
  amount: number;
  transactionId: string | null;
  /** Solde disponible APRÈS le transfert (recalculé par la base). */
  availableAfter: number;
  recipient: TransferRecipient | null;
}

const EMPTY_RESULT = { amount: 0, transactionId: null, availableAfter: 0, recipient: null };

/**
 * Retrouve le compte destinataire à partir d'un e-mail ou d'un téléphone.
 *
 * Aucune recherche approximative : l'e-mail est comparé sans tenir compte de la
 * casse, le téléphone uniquement sur ses chiffres. Sans correspondance exacte, on
 * ne devine pas — on le dit.
 */
async function findRecipient(
  supabase: ServiceClient,
  identifier: string,
  kind: RecipientKind,
): Promise<TransferRecipient | null> {
  if (kind === "email") {
    const { data, error } = await supabase
      .from("profiles")
      .select("id, full_name, email")
      .ilike("email", identifier)
      .maybeSingle();

    assertDbOk(error, "profiles");
    if (!data) return null;
    const row = data as Record<string, unknown>;
    return {
      userId: String(row.id),
      displayName: String(row.full_name ?? "Utilisateur IBXpress"),
    };
  }

  if (kind === "phone") {
    // Le téléphone peut être enregistré avec des espaces : on compare les chiffres.
    const digits = identifier.replace(/\D/g, "");
    const { data, error } = await supabase
      .from("profiles")
      .select("id, full_name, phone")
      .not("phone", "is", null);

    assertDbOk(error, "profiles");

    const match = ((data ?? []) as Record<string, unknown>[]).find(
      (row) => String(row.phone ?? "").replace(/\D/g, "") === digits,
    );

    if (!match) return null;
    return {
      userId: String(match.id),
      displayName: String(match.full_name ?? "Utilisateur IBXpress"),
    };
  }

  return null;
}

/** Total déjà TRANSFÉRÉ aujourd'hui par cette personne (plafond quotidien). */
export async function getDailyTransferTotal(
  supabase: ServiceClient,
  userId: string,
): Promise<number> {
  const startOfDay = new Date();
  startOfDay.setHours(0, 0, 0, 0);

  const { data, error } = await supabase
    .from("ledger_transactions")
    .select("amount")
    .eq("tx_type", "transfer")
    .eq("created_by", userId)
    .gte("created_at", startOfDay.toISOString());

  // Une lecture impossible ne doit pas bloquer : le plafond est un garde-fou
  // supplémentaire, la base reste l'arbitre du solde.
  if (error) return 0;

  return roundAmount(
    ((data ?? []) as { amount?: unknown }[]).reduce((sum, row) => sum + (Number(row.amount) || 0), 0),
  );
}

/** Envoie de l'argent à un autre utilisateur. */
export async function transferToUser(
  supabase: ServiceClient,
  params: { fromUserId: string; identifier: string; amount: number; memo?: string | null; pin?: unknown },
): Promise<TransferResult> {
  const { kind, normalized } = classifyRecipient(params.identifier);

  /**
   * CODE PIN d'abord : si l'utilisateur l'a activé pour sa sécurité, il est exigé
   * pour CHAQUE transfert (aucun palier de montant). Sans code valide, aucun
   * solde ne bouge.
   */
  const pinCheck = await verifyPinForOperation(supabase, {
    userId: params.fromUserId,
    pin: params.pin,
  });
  if (!pinCheck.ok) {
    return { ok: false, errors: [pinCheck.message], ...EMPTY_RESULT };
  }

  const overview = await getWalletOverview(supabase, params.fromUserId, "customer", WALLET_CURRENCY);
  const available = overview.summary.available;
  const dailyTotal = await getDailyTransferTotal(supabase, params.fromUserId);

  const validation = validateTransferInput({
    identifier: params.identifier,
    amount: params.amount,
    available,
    dailyTotal,
  });

  if (!validation.ok) {
    return { ok: false, errors: validation.errors, ...EMPTY_RESULT };
  }

  const recipient = await findRecipient(supabase, normalized, kind);
  if (!recipient) {
    return {
      ok: false,
      errors: [
        "Aucun compte IBXpress ne correspond à ce "
        + (kind === "email" ? "e-mail" : "numéro de téléphone")
        + ". Vérifiez la saisie : un transfert envoyé à la mauvaise personne ne peut pas être annulé.",
      ],
      ...EMPTY_RESULT,
    };
  }

  if (recipient.userId === params.fromUserId) {
    return {
      ok: false,
      errors: ["Vous ne pouvez pas vous envoyer de l'argent à vous-même."],
      ...EMPTY_RESULT,
    };
  }

  const amount = roundAmount(validation.amount);
  const idempotencyKey = `TRF-${params.fromUserId}-${Date.now()}`;
  const memo =
    typeof params.memo === "string" && params.memo.trim().length > 0
      ? params.memo.trim().slice(0, 200)
      : null;

  const { data, error } = await supabase.rpc("wallet_transfer", {
    p_from_user: params.fromUserId,
    p_to_user: recipient.userId,
    p_amount: amount,
    p_idempotency_key: idempotencyKey,
    p_memo: memo,
    p_currency: WALLET_CURRENCY,
  });

  if (error) {
    return { ok: false, errors: [describeWalletFailure(String(error.message ?? ""))], ...EMPTY_RESULT };
  }

  const transaction = (Array.isArray(data) ? data[0] : data) as Record<string, unknown> | null;
  const transactionId = transaction?.id ? String(transaction.id) : null;

  /**
   * Le compte d'en face est enregistré APRÈS le mouvement : c'est une information
   * d'AFFICHAGE (« envoyé à … », « reçu de … »), jamais une condition du transfert.
   */
  if (transactionId) {
    const { error: linkError } = await supabase.rpc("wallet_link_transfer_counterparty", {
      p_transaction_id: transactionId,
      p_counterparty: recipient.userId,
    });
    if (linkError) console.warn(`[wallet] contrepartie du transfert non liée : ${linkError.message}`);
  }

  await recordWalletAudit(supabase, {
    actorId: params.fromUserId,
    walletId: overview.wallet.id,
    action: "wallet.transfer_sent",
    entityType: "ledger_transaction",
    entityId: transactionId ?? undefined,
    details: { amount, to: recipient.userId, memo },
  });

  const after = await getWalletSummary(supabase, overview.wallet.id);

  return {
    ok: true,
    errors: [],
    amount,
    transactionId,
    availableAfter: after.available,
    recipient,
  };
}
