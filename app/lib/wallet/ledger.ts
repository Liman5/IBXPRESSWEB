/**
 * IBXpress – Registre double-entrée : construction et VÉRIFICATION (PUR, testable).
 *
 * Pourquoi ce module existe alors que la base vérifie déjà l'équilibre :
 *   * la base est le garde-fou FINAL (elle refuse tout déséquilibre) ;
 *   * ce module permet de le voir AVANT d'appeler la base, de tester la règle
 *     sans Postgres, et de réutiliser la même logique côté mobile.
 *
 * Deux barrières valent mieux qu'une : une écriture déséquilibrée ne doit jamais
 * pouvoir être postée, même si une route API est modifiée par erreur.
 */

export type LedgerDirection = "debit" | "credit";

export interface LedgerEntryInput {
  accountId: string;
  direction: LedgerDirection;
  amount: number;
}

export interface LedgerAccounts {
  /** Compte du client (disponible). */
  customerAvailable: string;
  /** Compte du vendeur EN ATTENTE. */
  sellerPending?: string;
  /** Compte du vendeur DISPONIBLE. */
  sellerAvailable?: string;
  /** Compte plateforme (commissions). */
  platformFee?: string;
  /** Compte plateforme (hors plateforme : PSP, mobile money). */
  platformExternal?: string;
  /** Compte plateforme des corrections (contrepartie d'un ajustement). */
  platformCorrection?: string;
}

/** Arrondi monétaire : 2 décimales, comme la base (NUMERIC(16,2)). */
export function roundAmount(value: number): number {
  return Math.round((Number(value) + Number.EPSILON) * 100) / 100;
}

export class LedgerError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "LedgerError";
  }
}

/**
 * Somme des écritures. Un ensemble valide a une différence NULLE :
 *   débits = crédits  →  difference = 0.
 */
export function sumEntries(entries: readonly LedgerEntryInput[]): {
  debits: number;
  credits: number;
  difference: number;
} {
  let debits = 0;
  let credits = 0;

  for (const entry of entries) {
    const amount = roundAmount(entry.amount);
    if (entry.direction === "debit") debits = roundAmount(debits + amount);
    else credits = roundAmount(credits + amount);
  }

  return { debits, credits, difference: roundAmount(credits - debits) };
}

export function isBalanced(entries: readonly LedgerEntryInput[]): boolean {
  return sumEntries(entries).difference === 0;
}

/**
 * Contrôle strict d'un ensemble d'écritures.
 *
 * Refuse : moins de deux écritures, un montant nul ou négatif, un sens inconnu,
 * un compte manquant, ou un déséquilibre. Les messages s'adressent à
 * l'utilisateur, jamais au développeur.
 */
export function assertEntriesBalanced(entries: readonly LedgerEntryInput[]): void {
  if (!Array.isArray(entries) || entries.length < 2) {
    throw new LedgerError("Une transaction exige au moins deux écritures (un débit et un crédit).");
  }

  for (const entry of entries) {
    if (!entry.accountId) {
      throw new LedgerError("Une écriture sans compte n'est pas valide.");
    }
    if (entry.direction !== "debit" && entry.direction !== "credit") {
      throw new LedgerError("Le sens d'une écriture doit être « debit » ou « credit ».");
    }
    const amount = roundAmount(entry.amount);
    if (!Number.isFinite(amount) || amount <= 0) {
      throw new LedgerError("Chaque écriture doit porter un montant strictement positif.");
    }
  }

  const { debits, credits, difference } = sumEntries(entries);
  if (difference !== 0) {
    throw new LedgerError(
      `Transaction déséquilibrée : ${debits} débité(s) contre ${credits} crédité(s).`
        + " Chaque franc débité doit être crédité quelque part.",
    );
  }
}

/** Inverse un ensemble d'écritures : sert aux corrections (on n'efface jamais). */
export function reverseEntries(entries: readonly LedgerEntryInput[]): LedgerEntryInput[] {
  return entries.map((entry) => ({
    accountId: entry.accountId,
    direction: entry.direction === "debit" ? "credit" : "debit",
    amount: roundAmount(entry.amount),
  }));
}

/** Ajoute une écriture si le compte existe et si le montant est positif. */
export function pushEntry(
  entries: LedgerEntryInput[],
  accountId: string | undefined,
  direction: LedgerDirection,
  amount: number,
): void {
  const value = roundAmount(amount);
  if (!accountId || value <= 0) return;
  entries.push({ accountId, direction, amount: value });
}

/* ─────────────────────── Constructions d'opérations types ─────────────────── */

/**
 * Achat : le client paie, le vendeur est crédité EN ATTENTE, la commission est
 * constatée. Le vendeur ne peut pas encore retirer : c'est la livraison
 * confirmée qui débloque (voir `buildReleaseEntries`).
 *
 *   CLIENT disponible      -montant
 *   VENDEUR en attente     +montant - commission
 *   PLATEFORME commission  +commission
 */
export function buildPurchaseEntries(params: {
  accounts: LedgerAccounts;
  amount: number;
  platformFee: number;
}): LedgerEntryInput[] {
  const amount = roundAmount(params.amount);
  const fee = roundAmount(params.platformFee);

  if (amount <= 0) throw new LedgerError("Le montant de l'achat doit être supérieur à 0.");
  if (fee < 0) throw new LedgerError("La commission ne peut pas être négative.");
  if (fee >= amount) throw new LedgerError("La commission doit rester inférieure au montant payé.");
  if (!params.accounts.sellerPending) {
    throw new LedgerError(
      "Compte vendeur « en attente » introuvable : l'achat ne peut pas être enregistré.",
    );
  }

  const entries: LedgerEntryInput[] = [];
  pushEntry(entries, params.accounts.customerAvailable, "debit", amount);
  pushEntry(entries, params.accounts.sellerPending, "credit", roundAmount(amount - fee));
  pushEntry(entries, params.accounts.platformFee, "credit", fee);

  assertEntriesBalanced(entries);
  return entries;
}

/** Livraison confirmée : en attente → disponible, chez le vendeur. */
export function buildReleaseEntries(params: {
  accounts: LedgerAccounts;
  amount: number;
}): LedgerEntryInput[] {
  const amount = roundAmount(params.amount);
  if (amount <= 0) throw new LedgerError("Le montant à débloquer doit être supérieur à 0.");

  const entries: LedgerEntryInput[] = [];
  pushEntry(entries, params.accounts.sellerPending, "debit", amount);
  pushEntry(entries, params.accounts.sellerAvailable, "credit", amount);

  assertEntriesBalanced(entries);
  return entries;
}

/**
 * Réserve de retrait : disponible → bloqué. Rien ne sort encore de la
 * plateforme ; l'argent reste au vendeur, simplement indisponible.
 */
export function buildWithdrawalReserveEntries(params: {
  availableAccountId: string;
  holdAccountId: string;
  amount: number;
}): LedgerEntryInput[] {
  const amount = roundAmount(params.amount);
  if (amount <= 0) throw new LedgerError("Le montant du retrait doit être supérieur à 0.");

  const entries: LedgerEntryInput[] = [];
  pushEntry(entries, params.availableAccountId, "debit", amount);
  pushEntry(entries, params.holdAccountId, "credit", amount);

  assertEntriesBalanced(entries);
  return entries;
}

/** Retrait échoué : bloqué → disponible. Les fonds reviennent au vendeur. */
export function buildWithdrawalReturnEntries(params: {
  availableAccountId: string;
  holdAccountId: string;
  amount: number;
}): LedgerEntryInput[] {
  const amount = roundAmount(params.amount);
  const entries: LedgerEntryInput[] = [];

  pushEntry(entries, params.holdAccountId, "debit", amount);
  pushEntry(entries, params.availableAccountId, "credit", amount);

  assertEntriesBalanced(entries);
  return entries;
}

/**
 * Répartition d'un litige : le montant gelé est partagé entre le client et le
 * vendeur. La somme des deux parts DOIT égaler le montant gelé — c'est ce qui
 * garantit qu'aucun franc ne disparaît ni n'apparaît.
 */
export function buildDisputeSplitEntries(params: {
  disputeAccountId: string;
  customerAvailableAccountId?: string;
  sellerAvailableAccountId?: string;
  amount: number;
  customerAmount: number;
  sellerAmount: number;
}): LedgerEntryInput[] {
  const amount = roundAmount(params.amount);
  const customer = roundAmount(params.customerAmount);
  const seller = roundAmount(params.sellerAmount);

  if (customer < 0 || seller < 0) {
    throw new LedgerError("Les parts d'un litige ne peuvent pas être négatives.");
  }
  if (roundAmount(customer + seller) !== amount) {
    throw new LedgerError(
      `La répartition doit totaliser exactement ${amount} (reçu : ${customer} + ${seller}).`,
    );
  }

  const entries: LedgerEntryInput[] = [];
  pushEntry(entries, params.disputeAccountId, "debit", amount);
  pushEntry(entries, params.customerAvailableAccountId, "credit", customer);
  pushEntry(entries, params.sellerAvailableAccountId, "credit", seller);

  assertEntriesBalanced(entries);
  return entries;
}
