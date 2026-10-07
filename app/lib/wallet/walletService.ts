/**
 * IBXpress – IBX Wallet : lecture (SERVEUR UNIQUEMENT).
 *
 * Ce module ne modifie RIEN : il lit le registre et en déduit ce qui est présenté
 * à l'utilisateur (soldes calculés, historique, retraits, litiges). Toute écriture
 * passe par les fonctions RPC de la migration 65.
 */

import { assertDbOk } from "../supabaseServer";
import { WALLET_CURRENCY, type WalletType } from "./constants";
import type { WalletBalances } from "./rules";
import {
  mapDisputeRow,
  mapSummaryRow,
  mapTransactionRow,
  mapWalletRow,
  mapWithdrawalRow,
  num,
  optStr,
  str,
  type DbRow,
  type WalletDisputeView,
  type WalletTransactionEntryView,
  type WalletTransactionView,
  type WalletView,
  type WithdrawalView,
} from "./types";

export interface ServiceClient {
  from: (table: string) => any;
  rpc: (fn: string, params?: Record<string, unknown>) => any;
}

export interface WalletOverview {
  wallet: WalletView;
  summary: WalletBalances & { currency: string };
}

/** Ouvre (ou retrouve) le portefeuille d'un utilisateur. Idempotent. */
export async function ensureWallet(
  supabase: ServiceClient,
  ownerId: string,
  walletType: WalletType,
  currency: string = WALLET_CURRENCY,
): Promise<WalletView> {
  const { data, error } = await supabase.rpc("wallet_for_user", {
    p_owner_id: ownerId,
    p_wallet_type: walletType,
    p_currency: currency,
  });

  assertDbOk(error, "wallet_for_user");

  const row = (Array.isArray(data) ? data[0] : data) as DbRow | null;
  if (!row) throw new Error("Le portefeuille n'a pas pu être ouvert.");

  return mapWalletRow(row);
}

/** Soldes calculés par la base depuis le registre. */
export async function getWalletSummary(
  supabase: ServiceClient,
  walletId: string,
): Promise<WalletBalances & { currency: string }> {
  const { data, error } = await supabase.rpc("wallet_summary", { p_wallet_id: walletId });
  assertDbOk(error, "wallet_summary");

  const row = (Array.isArray(data) ? data[0] : data) as DbRow | null;
  if (!row) {
    return {
      currency: WALLET_CURRENCY,
      available: 0,
      pending: 0,
      onHold: 0,
      inDispute: 0,
      reserved: 0,
      total: 0,
    };
  }

  return mapSummaryRow(row);
}

/** Portefeuille + soldes en un appel : ce que lit l'écran d'accueil. */
export async function getWalletOverview(
  supabase: ServiceClient,
  ownerId: string,
  walletType: WalletType,
  currency: string = WALLET_CURRENCY,
): Promise<WalletOverview> {
  /**
   * CHEMIN RAPIDE (migration 75) : `wallet_overview` renvoie le portefeuille ET
   * ses soldes en UNE requête. Avant, deux allers-retours réseau se succédaient
   * pour chaque portefeuille affiché — c'est ce qui rendait l'écran lent.
   */
  const fast = await supabase.rpc("wallet_overview", {
    p_owner_id: ownerId,
    p_wallet_type: walletType,
    p_currency: currency,
  });

  if (!fast.error) {
    const row = (Array.isArray(fast.data) ? fast.data[0] : fast.data) as DbRow | null;
    if (row) {
      const status = str(row.status, "active");
      return {
        wallet: {
          id: str(row.wallet_id),
          walletType: str(row.kind, walletType),
          ownerRole: str(row.owner_role, "buyer"),
          label: optStr(row.label),
          currency: str(row.curr, currency),
          status: status === "frozen" || status === "closed" ? status : "active",
          createdAt: optStr(row.created_at),
        },
        summary: {
          currency: str(row.curr, currency),
          available: num(row.available),
          pending: num(row.pending),
          onHold: num(row.on_hold),
          inDispute: num(row.in_dispute),
          reserved: num(row.reserved),
          total: num(row.total),
        },
      };
    }
  }

  /**
   * REPLI : migration 75 non exécutée → on garde les deux appels historiques.
   * Aucune donnée inventée, juste un aller-retour de plus.
   */
  const wallet = await ensureWallet(supabase, ownerId, walletType, currency);
  const summary = await getWalletSummary(supabase, wallet.id);
  return { wallet, summary };
}

/**
 * Historique des mouvements de CE portefeuille.
 *
 * On part des comptes du portefeuille puis de leurs écritures : l'utilisateur ne
 * voit donc jamais la transaction d'un autre. `signedAmount` est calculé POUR LUI
 * (une recharge est positive, un achat négatif).
 */
export async function listWalletTransactions(
  supabase: ServiceClient,
  walletId: string,
  limit = 50,
): Promise<WalletTransactionView[]> {
  const safeLimit = Math.min(Math.max(limit, 1), 200);

  const { data: accounts, error: accountsError } = await supabase
    .from("wallet_accounts")
    .select("id, kind")
    .eq("wallet_id", walletId);

  assertDbOk(accountsError, "wallet_accounts");

  const accountRows = (accounts ?? []) as DbRow[];
  if (accountRows.length === 0) return [];

  const kindByAccount = new Map<string, string>();
  for (const account of accountRows) {
    kindByAccount.set(String(account.id), String(account.kind));
  }

  const { data: entryRows, error: entriesError } = await supabase
    .from("ledger_entries")
    .select("transaction_id, account_id, direction, amount")
    .in("account_id", [...kindByAccount.keys()])
    .order("id", { ascending: false })
    .limit(safeLimit * 4);

  assertDbOk(entriesError, "ledger_entries");

  const entriesByTransaction = new Map<string, WalletTransactionEntryView[]>();
  const transactionIds: string[] = [];

  for (const row of (entryRows ?? []) as DbRow[]) {
    const transactionId = String(row.transaction_id);
    if (!entriesByTransaction.has(transactionId)) {
      entriesByTransaction.set(transactionId, []);
      transactionIds.push(transactionId);
    }
    entriesByTransaction.get(transactionId)!.push({
      accountKind: kindByAccount.get(String(row.account_id)) ?? "available",
      direction: String(row.direction) === "debit" ? "debit" : "credit",
      amount: Number(row.amount) || 0,
    });
  }

  if (transactionIds.length === 0) return [];

  const { data: transactions, error: transactionsError } = await supabase
    .from("ledger_transactions")
    .select("*")
    .in("id", transactionIds.slice(0, safeLimit))
    .order("created_at", { ascending: false });

  assertDbOk(transactionsError, "ledger_transactions");

  return ((transactions ?? []) as DbRow[]).map((row) =>
    mapTransactionRow(row, entriesByTransaction.get(String(row.id)) ?? []),
  );
}

/** Demandes de retrait du portefeuille, les plus récentes d'abord. */
export async function listWithdrawals(
  supabase: ServiceClient,
  walletId: string,
  limit = 30,
): Promise<WithdrawalView[]> {
  const { data, error } = await supabase
    .from("wallet_withdrawals")
    .select("*")
    .eq("wallet_id", walletId)
    .order("created_at", { ascending: false })
    .limit(Math.min(Math.max(limit, 1), 100));

  assertDbOk(error, "wallet_withdrawals");

  return ((data ?? []) as DbRow[]).map(mapWithdrawalRow);
}

/** Litiges qui concernent le portefeuille (généralement celui du vendeur). */
export async function listDisputes(
  supabase: ServiceClient,
  walletId: string,
  limit = 20,
): Promise<WalletDisputeView[]> {
  const { data, error } = await supabase
    .from("wallet_disputes")
    .select("*")
    .eq("wallet_id", walletId)
    .order("created_at", { ascending: false })
    .limit(Math.min(Math.max(limit, 1), 100));

  assertDbOk(error, "wallet_disputes");

  return ((data ?? []) as DbRow[]).map(mapDisputeRow);
}

/**
 * Compteurs utiles au risque et à l'interface : retraits en cours et retraits en
 * échec dans la fenêtre de 24 h. Ils sont lus depuis les données réelles, jamais
 * estimés.
 */
export async function getWithdrawalCounters(
  supabase: ServiceClient,
  walletId: string,
  windowHours = 24,
): Promise<{ pendingCount: number; recentFailedCount: number }> {
  const since = new Date(Date.now() - windowHours * 3600 * 1000).toISOString();

  const { data, error } = await supabase
    .from("wallet_withdrawals")
    .select("status, created_at")
    .eq("wallet_id", walletId)
    .gte("created_at", since);

  assertDbOk(error, "wallet_withdrawals");

  let pendingCount = 0;
  let recentFailedCount = 0;

  for (const row of (data ?? []) as DbRow[]) {
    const status = String(row.status);
    if (status === "pending" || status === "processing") pendingCount += 1;
    if (status === "failed") recentFailedCount += 1;
  }

  return { pendingCount, recentFailedCount };
}

/** Une destination a-t-elle déjà servi pour ce portefeuille ? (risque) */
export async function isNewWithdrawalDestination(
  supabase: ServiceClient,
  walletId: string,
  destinationHint: string,
): Promise<boolean> {
  const { data, error } = await supabase
    .from("wallet_withdrawals")
    .select("id")
    .eq("wallet_id", walletId)
    .eq("destination_hint", destinationHint)
    .limit(1);

  assertDbOk(error, "wallet_withdrawals");

  return ((data ?? []) as DbRow[]).length === 0;
}
