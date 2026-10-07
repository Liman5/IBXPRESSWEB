/**
 * IBXpress – IBX Wallet : formes de données exposées aux écrans.
 *
 * Aucune de ces structures ne contient de solde « stocké » : le résumé est le
 * résultat du calcul fait par la base sur le registre.
 */

import type { WalletBalances } from "./rules";

export type DbRow = Record<string, unknown>;

export function str(value: unknown, fallback = ""): string {
  return typeof value === "string" ? value : fallback;
}

export function optStr(value: unknown): string | null {
  return typeof value === "string" && value.length > 0 ? value : null;
}

export function num(value: unknown, fallback = 0): number {
  const parsed = typeof value === "number" ? value : Number(value);
  return Number.isFinite(parsed) ? parsed : fallback;
}

function optNum(value: unknown): number | null {
  if (value === null || value === undefined || value === "") return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

export interface WalletView {
  id: string;
  walletType: string;
  ownerRole: string;
  label: string | null;
  currency: string;
  status: "active" | "frozen" | "closed";
  createdAt: string | null;
}

export interface WalletTransactionEntryView {
  /** Nature du compte touché : `available`, `pending`, `hold`… */
  accountKind: string;
  direction: "debit" | "credit";
  amount: number;
}

export interface WalletTransactionView {
  id: string;
  reference: string;
  txType: string;
  status: "posted" | "reversed";
  currency: string;
  amount: number;
  /** Montant signé pour ce portefeuille : négatif = sortie, positif = entrée. */
  signedAmount: number;
  memo: string | null;
  orderId: string | null;
  createdAt: string | null;
  entries: WalletTransactionEntryView[];
}

export interface WithdrawalView {
  id: string;
  reference: string;
  amount: number;
  currency: string;
  method: string;
  destinationHint: string;
  status: string;
  riskScore: number;
  riskLevel: "low" | "medium" | "high";
  provider: string | null;
  providerReference: string | null;
  failureReason: string | null;
  createdAt: string | null;
  updatedAt: string | null;
}

export interface WalletDisputeView {
  id: string;
  reference: string;
  kind: string;
  status: string;
  amount: number;
  currency: string;
  customerAmount: number | null;
  sellerAmount: number | null;
  reason: string;
  decisionNote: string | null;
  orderId: string | null;
  createdAt: string | null;
  decidedAt: string | null;
}

export interface WalletAdjustmentView {
  id: string;
  reference: string;
  walletId: string;
  accountKind: string;
  direction: "debit" | "credit";
  amount: number;
  currency: string;
  reason: string;
  justification: string | null;
  status: string;
  requestedBy: string | null;
  approvedBy: string | null;
  requestedIp: string | null;
  requestedDevice: string | null;
  createdAt: string | null;
  approvedAt: string | null;
  appliedTransactionId: string | null;
}

export function mapWalletRow(row: DbRow): WalletView {
  const status = str(row.status, "active");
  return {
    id: str(row.id),
    walletType: str(row.wallet_type, "customer"),
    ownerRole: str(row.owner_role, "buyer"),
    label: optStr(row.label),
    currency: str(row.currency, "XOF"),
    status: status === "frozen" || status === "closed" ? status : "active",
    createdAt: optStr(row.created_at),
  };
}

/** Ligne de résultat de `wallet_summary()` → soldes lisibles. */
export function mapSummaryRow(row: DbRow): WalletBalances & { currency: string } {
  return {
    currency: str(row.currency, "XOF"),
    available: num(row.available),
    pending: num(row.pending),
    onHold: num(row.on_hold),
    inDispute: num(row.in_dispute),
    reserved: num(row.reserved),
    total: num(row.total),
  };
}

export function mapTransactionRow(
  row: DbRow,
  entries: WalletTransactionEntryView[] = [],
): WalletTransactionView {
  // Montant signé POUR CE PORTEFEUILLE : c'est ce que l'utilisateur reconnaît
  // (« + 10 000 » pour une entrée), sans jamais afficher un solde faux.
  const signed = entries.reduce(
    (sum, entry) => sum + (entry.direction === "credit" ? entry.amount : -entry.amount),
    0,
  );

  return {
    id: str(row.id),
    reference: str(row.reference),
    txType: str(row.tx_type, "deposit"),
    status: str(row.status, "posted") === "reversed" ? "reversed" : "posted",
    currency: str(row.currency, "XOF"),
    amount: num(row.amount),
    signedAmount: Math.round(signed * 100) / 100,
    memo: optStr(row.memo),
    orderId: optStr(row.order_id),
    createdAt: optStr(row.created_at),
    entries,
  };
}

export function mapWithdrawalRow(row: DbRow): WithdrawalView {
  const level = str(row.risk_level, "low");
  return {
    id: str(row.id),
    reference: str(row.reference),
    amount: num(row.amount),
    currency: str(row.currency, "XOF"),
    method: str(row.method, "mobile_money"),
    destinationHint: str(row.destination_hint, "—"),
    status: str(row.status, "pending"),
    riskScore: num(row.risk_score),
    riskLevel: level === "high" || level === "medium" ? level : "low",
    provider: optStr(row.provider),
    providerReference: optStr(row.provider_reference),
    failureReason: optStr(row.failure_reason),
    createdAt: optStr(row.created_at),
    updatedAt: optStr(row.updated_at),
  };
}

export function mapDisputeRow(row: DbRow): WalletDisputeView {
  return {
    id: str(row.id),
    reference: str(row.reference),
    kind: str(row.kind, "order"),
    status: str(row.status, "open"),
    amount: num(row.amount),
    currency: str(row.currency, "XOF"),
    customerAmount: optNum(row.customer_amount),
    sellerAmount: optNum(row.seller_amount),
    reason: str(row.reason),
    decisionNote: optStr(row.decision_note),
    orderId: optStr(row.order_id),
    createdAt: optStr(row.created_at),
    decidedAt: optStr(row.decided_at),
  };
}

export function mapAdjustmentRow(row: DbRow): WalletAdjustmentView {
  return {
    id: str(row.id),
    reference: str(row.reference),
    walletId: str(row.wallet_id),
    accountKind: str(row.account_kind, "available"),
    direction: str(row.direction, "credit") === "debit" ? "debit" : "credit",
    amount: num(row.amount),
    currency: str(row.currency, "XOF"),
    reason: str(row.reason),
    justification: optStr(row.justification),
    status: str(row.status, "pending_approval"),
    requestedBy: optStr(row.requested_by),
    approvedBy: optStr(row.approved_by),
    requestedIp: optStr(row.requested_ip),
    requestedDevice: optStr(row.requested_device),
    createdAt: optStr(row.created_at),
    approvedAt: optStr(row.approved_at),
    appliedTransactionId: optStr(row.applied_transaction_id),
  };
}
