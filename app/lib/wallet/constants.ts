/**
 * IBXpress – IBX Wallet & Ledger : constantes du moteur.
 *
 * Ces valeurs sont des RÈGLES MÉTIER, pas des soldes. Elles fixent ce qui est
 * possible (plafonds, montants minimums, seuils de risque, états autorisés) et
 * sont partagées par le serveur, l'écran web et l'application mobile.
 *
 * ⚠️ Aucune de ces constantes ne décrit un montant détenu par quelqu'un : les
 * soldes sont TOUJOURS calculés depuis le registre (`ledger_entries`).
 */

/** Devise de référence de la plateforme : celle du registre. */
export const WALLET_CURRENCY = "XOF";

/**
 * TRANSFERT ENTRE PERSONNES — plafonds.
 *
 * Un transfert ne fait que DÉPLACER de l'argent déjà présent sur la plateforme
 * (aucune création) : les plafonds servent donc à limiter les erreurs de saisie et
 * les détournements de compte, pas à protéger la monnaie.
 */
export const TRANSFER_LIMITS = {
  /** En dessous, ce n'est pas un transfert mais une erreur de frappe. */
  MIN_AMOUNT: 100,
  /** Montant maximum par envoi. */
  MAX_PER_TRANSFER: 1_000_000,
  /** Total envoyé autorisé par personne et par jour. */
  MAX_DAILY: 2_000_000,
} as const;

/** Types de portefeuille (§2) : un seul moteur, des règles différentes. */
export const WALLET_TYPES = {
  CUSTOMER: "customer",
  SELLER: "seller",
  COURIER: "courier",
  PLATFORM: "platform",
  FEE: "fee",
} as const;

export type WalletType = (typeof WALLET_TYPES)[keyof typeof WALLET_TYPES];

export const WALLET_TYPE_LABELS: Record<WalletType, string> = {
  customer: "Portefeuille client",
  seller: "Portefeuille vendeur",
  courier: "Portefeuille livreur",
  platform: "Commissions IBXpress",
  fee: "Frais et réserve IBXpress",
};

/**
 * Types de portefeuille dont le solde est RETIRABLE (vers l'extérieur).
 *
 * RÈGLE MÉTIER — un portefeuille CLIENT ne se retire PAS :
 *   * son solde sert à PAYER des commandes sur IBXpress ;
 *   * en cas de litige il est REMBOURSÉ sur ce même solde, pour acheter autre chose ;
 *   * l'argent ne sort donc jamais de la plateforme.
 * Seuls les gains d'un VENDEUR (et d'un LIVREUR) sortent vers un compte externe.
 *
 * La liste est la source unique de cette règle : la route de retrait et les
 * interfaces s'y réfèrent, elles ne la réécrivent pas.
 */
export const WITHDRAWABLE_WALLET_TYPES: readonly WalletType[] = [
  WALLET_TYPES.SELLER,
  WALLET_TYPES.COURIER,
];

export function isWithdrawableWallet(walletType: unknown): boolean {
  return (
    typeof walletType === "string"
    && (WITHDRAWABLE_WALLET_TYPES as readonly string[]).includes(walletType)
  );
}

/** Message unique affiché quand un retrait est demandé sur un portefeuille client. */
export const CUSTOMER_WITHDRAWAL_REFUSED =
  "Votre solde IBX est destiné à vos achats : il ne peut pas être retiré vers un compte externe. "
  + "En cas de litige, le montant vous est remboursé sur ce même solde. "
  + "Seul un compte vendeur (ou livreur) peut retirer ses gains.";

/** Nature d'un compte interne : c'est elle qui dit si l'argent est retirable. */
export const ACCOUNT_KINDS = [
  "available",
  "pending",
  "hold",
  "dispute",
  "reserve",
  "fee",
  "external",
  "correction",
] as const;

export type AccountKind = (typeof ACCOUNT_KINDS)[number];

export const ACCOUNT_KIND_LABELS: Record<AccountKind, string> = {
  available: "Disponible",
  pending: "En attente",
  hold: "Bloqué (retrait en cours)",
  dispute: "Bloqué (litige)",
  reserve: "Réserve",
  fee: "Commissions",
  external: "Hors plateforme",
  correction: "Corrections",
};

/** Types d'opération enregistrés au registre. */
export const LEDGER_TX_TYPES = [
  "deposit",
  "purchase",
  "sale_pending",
  "sale_release",
  "platform_fee",
  "courier_earning",
  "refund",
  "refund_reserve",
  "withdrawal",
  "withdrawal_return",
  "dispute_hold",
  "dispute_release",
  "adjustment",
  "correction",
  "settlement_diff",
  /** Transfert d'argent entre deux personnes (migration 71). */
  "transfer",
] as const;

export type LedgerTxType = (typeof LEDGER_TX_TYPES)[number];

export const LEDGER_TX_LABELS: Record<LedgerTxType, string> = {
  deposit: "Recharge",
  purchase: "Achat",
  sale_pending: "Vente encaissée",
  sale_release: "Vente débloquée",
  platform_fee: "Commission IBXpress",
  courier_earning: "Gain de livraison",
  refund: "Remboursement",
  refund_reserve: "Réserve de remboursement",
  withdrawal: "Retrait",
  withdrawal_return: "Retrait annulé (fonds rendus)",
  dispute_hold: "Fonds gelés (litige)",
  dispute_release: "Litige tranché",
  adjustment: "Ajustement",
  correction: "Correction",
  settlement_diff: "Écart de rapprochement",
  transfer: "Transfert",
};

/** États d'un retrait. */
export const WITHDRAWAL_STATUSES = [
  "pending",
  "processing",
  "paid",
  "failed",
  "cancelled",
] as const;

export type WithdrawalStatus = (typeof WITHDRAWAL_STATUSES)[number];

export const WITHDRAWAL_STATUS_LABELS: Record<WithdrawalStatus, string> = {
  pending: "En attente",
  processing: "En cours de traitement",
  paid: "Payé",
  failed: "Échec (fonds rendus)",
  cancelled: "Annulé",
};

/** Moyens de retrait proposés. */
export const WITHDRAWAL_METHODS = ["mobile_money", "bank_transfer", "cash"] as const;
export type WithdrawalMethod = (typeof WITHDRAWAL_METHODS)[number];

export const WITHDRAWAL_METHOD_LABELS: Record<WithdrawalMethod, string> = {
  mobile_money: "Mobile Money",
  bank_transfer: "Virement bancaire",
  cash: "Espèces (agence)",
};

/**
 * Bornes des retraits.
 *   MIN : en dessous, les frais d'un transfert dépasseraient le montant.
 *   MAX_AUTO : au-delà, une vérification humaine est demandée.
 *   MAX_ABSOLU : plafond incompressible d'une demande en une fois.
 */
export const WITHDRAWAL_LIMITS = {
  MIN_AMOUNT: 500,
  MAX_AUTO_AMOUNT: 200_000,
  MAX_ABSOLU_AMOUNT: 2_000_000,
  /** Nombre de demandes refusées/annulées sur la période ci-dessous. */
  MAX_FAILED_PER_DAY: 3,
  FAILED_WINDOW_HOURS: 24,
} as const;

/** Bornes de recharge (dépôt). */
export const TOPUP_LIMITS = {
  MIN_AMOUNT: 200,
  MAX_AMOUNT: 2_000_000,
} as const;

/** Seuils de risque (score 0-100) informent la décision (§13). */
export const RISK_THRESHOLDS = {
  MEDIUM: 40,
  HIGH: 70,
  /** Au-delà de ce score, la demande est refusée automatiquement. */
  BLOCK: 90,
} as const;

/** Délai pendant lequel un retrait reste « en cours » avant alerte. */
export const WITHDRAWAL_STUCK_HOURS = 24;

/** Fenêtre d'expiration d'une intention de paiement. */
export const PAYMENT_INTENT_TTL_MINUTES = 30;

/** Longueur maximale des textes libres (motifs, notes). */
export const TEXT_LIMITS = {
  REASON: 300,
  NOTE: 1000,
} as const;
