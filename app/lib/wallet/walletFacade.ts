/**
 * IBXpress – Façade du portefeuille (SERVEUR) : ce que les routes consomment.
 *
 * Elle assemble les briques du moteur (lecture du registre, compteurs, retraits,
 * litiges) en réponses prêtes à être renvoyées à l'interface, sans jamais exposer
 * un identifiant interne inutile.
 */

import { WALLET_CURRENCY, type WalletType } from "./constants";
import {
  getWalletOverview as readOverview,
  getWalletSummary,
  listDisputes,
  listWalletTransactions,
  listWithdrawals,
  getWithdrawalCounters,
  type ServiceClient,
  type WalletOverview,
} from "./walletService";
import type { WalletBalances } from "./rules";
import type { WalletDisputeView, WalletTransactionView, WithdrawalView } from "./types";

export type { WalletOverview };

export async function getWalletOverview(
  supabase: ServiceClient,
  userId: string,
  walletType: WalletType,
  currency: string = WALLET_CURRENCY,
): Promise<WalletOverview> {
  return readOverview(supabase, userId, walletType, currency);
}

export interface WalletDashboard {
  walletId: string;
  currency: string;
  summary: WalletBalances & { currency: string };
  transactions: WalletTransactionView[];
  withdrawals: WithdrawalView[];
  disputes: WalletDisputeView[];
  counters: { pendingCount: number; recentFailedCount: number };
}

/** Tout ce qu'affiche l'écran Portefeuille, en un seul appel. */
export async function getWalletDashboard(
  supabase: ServiceClient,
  userId: string,
  walletType: WalletType,
  options: { transactionLimit?: number } = {},
): Promise<WalletDashboard> {
  const overview = await readOverview(supabase, userId, walletType, WALLET_CURRENCY);

  const [transactions, withdrawals, disputes, counters] = await Promise.all([
    listWalletTransactions(supabase, overview.wallet.id, options.transactionLimit ?? 50),
    listWithdrawals(supabase, overview.wallet.id),
    listDisputes(supabase, overview.wallet.id),
    getWithdrawalCounters(supabase, overview.wallet.id),
  ]);

  return {
    walletId: overview.wallet.id,
    currency: overview.summary.currency,
    summary: overview.summary,
    transactions,
    withdrawals,
    disputes,
    counters,
  };
}

/**
 * Compteurs de retrait tous portefeuilles confondus pour une personne.
 * Ils alimentent le score de risque, qui doit voir l'activité GLOBALE : trois
 * demandes sur le portefeuille client doivent aussi peser sur le portefeuille
 * vendeur, sinon il suffirait de fractionner pour contourner la règle.
 */
export async function getWalletCountersForUser(
  supabase: ServiceClient,
  userId: string,
): Promise<{ pendingCount: number; recentFailedCount: number }> {
  const { data, error } = await supabase
    .from("wallets")
    .select("id")
    .eq("owner_id", userId);

  if (error) {
    console.error("[wallet] compteurs:", error.message);
    return { pendingCount: 0, recentFailedCount: 0 };
  }

  const walletIds = ((data ?? []) as { id?: unknown }[])
    .map((row) => String(row.id ?? ""))
    .filter((id) => id.length > 0);

  /**
   * Les compteurs des différents portefeuilles sont lus EN PARALLÈLE : une
   * personne qui a un portefeuille client ET vendeur doublait sinon l'attente.
   */
  const results = await Promise.all(
    walletIds.map((walletId) => getWithdrawalCounters(supabase, walletId)),
  );

  let pendingCount = 0;
  let recentFailedCount = 0;

  for (const counters of results) {
    pendingCount += counters.pendingCount;
    recentFailedCount += counters.recentFailedCount;
  }

  return { pendingCount, recentFailedCount };
}

/** Résumé d'un portefeuille par son identifiant (routes d'administration). */
export async function getSummaryByWalletId(
  supabase: ServiceClient,
  walletId: string,
): Promise<WalletBalances & { currency: string }> {
  return getWalletSummary(supabase, walletId);
}
