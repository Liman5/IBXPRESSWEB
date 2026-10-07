/**
 * IBXpress – IBX Wallet : règles du moteur (PUR, portable web + mobile).
 *
 * Ce module ne parle à aucune base et n'importe rien de Node : il s'utilise donc
 * dans un composant React, dans une route serveur ou dans les tests. Il porte les
 * décisions VÉRIFIABLES :
 *   * calcul des soldes depuis les écritures ;
 *   * contrôle d'une demande de retrait (montant, plafond, échecs récents) ;
 *   * score de risque d'un retrait ;
 *   * clés d'idempotence.
 *
 * ⚠️ Une règle appliquée ici n'est PAS une autorisation : le serveur revalide, et
 * la base refuse tout ce qui est incohérent (contraintes + fonctions RPC).
 */

import { RISK_THRESHOLDS, TEXT_LIMITS, TOPUP_LIMITS, WITHDRAWAL_LIMITS } from "./constants";

export type LedgerDirection = "debit" | "credit";

export interface LedgerEntryRow {
  direction: LedgerDirection;
  amount: number;
  kind?: string | null;
}

export interface WalletBalances {
  available: number;
  pending: number;
  onHold: number;
  inDispute: number;
  reserved: number;
  total: number;
}

export function roundAmount(value: number): number {
  return Math.round((Number(value) + Number.EPSILON) * 100) / 100;
}

/**
 * Le solde suffit-il pour cette dépense, et sinon COMBIEN manque-t-il ?
 *
 * Utilisé par le panier (« Payer avec mon solde IBX ») : le client doit voir
 * exactement ce qu'il lui manque pour compléter sa commande, en FCFA, plutôt
 * qu'un simple « solde insuffisant ». Fonction pure : aucun arrondi caché, et
 * pas de montant inventé quand une valeur est absente.
 */
export function walletFundingCheck(
  available: number,
  needed: number,
): { sufficient: boolean; available: number; needed: number; shortfall: number } {
  const balance = Number.isFinite(Number(available)) ? roundAmount(Number(available)) : 0;
  const total = Number.isFinite(Number(needed)) ? roundAmount(Number(needed)) : 0;
  const shortfall = roundAmount(Math.max(0, total - balance));

  return {
    sufficient: total > 0 && balance >= total,
    available: Math.max(0, balance),
    needed: Math.max(0, total),
    shortfall,
  };
}

export function formatAmount(amount: number, currency = "XOF"): string {
  const value = roundAmount(amount);
  const decimals = currency === "XOF" || currency === "XAF" ? 0 : 2;
  /**
   * On affiche le SYMBOLE lisible (« FCFA »), jamais le code technique : un
   * utilisateur ne doit pas avoir à savoir que XOF veut dire franc CFA.
   */
  const symbols: Record<string, string> = { XOF: "FCFA", XAF: "FCFA" };
  const symbol = symbols[currency] ?? currency;

  return `${value.toLocaleString("fr-FR", {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  })} ${symbol}`;
}

/**
 * Soldes calculés depuis les écritures (§3, §6).
 *
 * Chaque compte vaut la somme de ses crédits moins ses débits. Aucun solde n'est
 * lu quelque part : il est DÉDUIT du registre, exactement comme en base.
 */
export function computeBalances(entries: readonly LedgerEntryRow[]): WalletBalances {
  const byKind: Record<string, number> = {};

  for (const entry of entries) {
    const kind = typeof entry.kind === "string" && entry.kind.length > 0 ? entry.kind : "available";
    const amount = roundAmount(entry.amount);
    const signed = entry.direction === "credit" ? amount : -amount;
    byKind[kind] = roundAmount((byKind[kind] ?? 0) + signed);
  }

  const available = roundAmount(byKind.available ?? 0);
  const pending = roundAmount(byKind.pending ?? 0);
  const onHold = roundAmount(byKind.hold ?? 0);
  const inDispute = roundAmount(byKind.dispute ?? 0);
  const reserved = roundAmount(byKind.reserve ?? 0);

  return {
    available,
    pending,
    onHold,
    inDispute,
    reserved,
    total: roundAmount(available + pending + onHold + inDispute + reserved),
  };
}

/* ───────────────────────────── Demande de retrait ─────────────────────────── */

export interface WithdrawalRequestInput {
  amount: number | string;
  method?: string;
  destinationHint?: string | null;
  availableBalance: number;
  /** Retraits en cours (ni payés, ni annulés). */
  pendingCount?: number;
  /** Échecs constatés dans la fenêtre glissante (24 h). */
  recentFailedCount?: number;
}

export interface WithdrawalValidation {
  ok: boolean;
  errors: string[];
  amount: number;
}

/**
 * Contrôle d'une demande de retrait AVANT toute écriture.
 *
 * Refuse en particulier un montant supérieur au disponible CALCULÉ : c'est la
 * garantie qu'un portefeuille ne peut jamais devenir négatif.
 */
export function validateWithdrawalRequest(input: WithdrawalRequestInput): WithdrawalValidation {
  const errors: string[] = [];
  const amount = roundAmount(Number(input.amount));

  if (!Number.isFinite(amount) || amount <= 0) {
    errors.push("Indiquez un montant de retrait supérieur à 0.");
  } else {
    if (amount < WITHDRAWAL_LIMITS.MIN_AMOUNT) {
      errors.push(`Le retrait minimum est de ${formatAmount(WITHDRAWAL_LIMITS.MIN_AMOUNT)}.`);
    }
    if (amount > WITHDRAWAL_LIMITS.MAX_ABSOLU_AMOUNT) {
      errors.push(
        `Le retrait maximum en une fois est de ${formatAmount(WITHDRAWAL_LIMITS.MAX_ABSOLU_AMOUNT)}.`,
      );
    }
    if (amount > roundAmount(input.availableBalance)) {
      errors.push(`Solde disponible insuffisant : ${formatAmount(input.availableBalance)}.`);
    }
  }

  const method = input.method ?? "mobile_money";
  if (!["mobile_money", "bank_transfer", "cash"].includes(method)) {
    errors.push("Moyen de retrait inconnu.");
  }

  if (method !== "cash") {
    const hint = String(input.destinationHint ?? "").trim();
    if (hint.length < 4) {
      errors.push("Renseignez le numéro ou le compte qui recevra l'argent.");
    }
  }

  if ((input.recentFailedCount ?? 0) >= WITHDRAWAL_LIMITS.MAX_FAILED_PER_DAY) {
    errors.push(
      "Trop de retraits en échec récemment : réessayez plus tard ou contactez le support.",
    );
  }

  return { ok: errors.length === 0, errors, amount };
}

/* ───────────────────────────────── Risque ────────────────────────────────── */

export interface WithdrawalRiskInput {
  amount: number;
  /** Première demande vers cette destination ? */
  newDestination?: boolean;
  /** Compte créé il y a moins de 24 h ? */
  newAccount?: boolean;
  /** Coordonnées de retrait modifiées il y a moins de 48 h ? */
  payoutDetailsRecentlyChanged?: boolean;
  pendingCount?: number;
  recentFailedCount?: number;
}

export interface RiskAssessment {
  score: number;
  level: "low" | "medium" | "high";
  /** Décision recommandée — préparée, jamais appliquée à l'aveugle par l'UI. */
  decision: "auto" | "review" | "block";
  reasons: string[];
}

/**
 * Score de risque d'un retrait (§13).
 *
 * Il ne remplace pas une décision humaine : il la prépare. Un score moyen
 * déclenche une vérification supplémentaire, un score très élevé un contrôle
 * temporaire — que l'utilisateur voit comme « en cours de vérification », jamais
 * comme un refus définitif sans explication.
 */
export function assessWithdrawalRisk(input: WithdrawalRiskInput): RiskAssessment {
  const reasons: string[] = [];
  let score = 0;

  if (input.amount >= WITHDRAWAL_LIMITS.MAX_AUTO_AMOUNT) {
    score += 35;
    reasons.push("Montant important");
  } else if (input.amount >= WITHDRAWAL_LIMITS.MAX_AUTO_AMOUNT / 2) {
    score += 15;
    reasons.push("Montant élevé");
  }

  if (input.newDestination) {
    /**
     * 40 points : une nouvelle destination de retrait déclenche à elle seule une
     * VÉRIFICATION supplémentaire. C'est le scénario d'attaque le plus courant
     * (compte volé → l'argent part sur un numéro inconnu).
     */
    score += 40;
    reasons.push("Nouvelle destination de retrait");
  }
  if (input.payoutDetailsRecentlyChanged) {
    score += 25;
    reasons.push("Coordonnées de paiement modifiées récemment");
  }
  if (input.newAccount) {
    score += 20;
    reasons.push("Compte récent");
  }
  if ((input.pendingCount ?? 0) >= 3) {
    score += 15;
    reasons.push("Plusieurs retraits en cours");
  }
  if ((input.recentFailedCount ?? 0) > 0) {
    score += 10 * (input.recentFailedCount ?? 0);
    reasons.push("Retraits en échec récents");
  }

  score = Math.max(0, Math.min(100, score));

  const level =
    score >= RISK_THRESHOLDS.HIGH ? "high" : score >= RISK_THRESHOLDS.MEDIUM ? "medium" : "low";
  const decision =
    score >= RISK_THRESHOLDS.BLOCK ? "block" : level === "low" ? "auto" : "review";

  return { score, level, decision, reasons };
}

/* ───────────────────────────── Idempotence (§9) ───────────────────────────── */

/**
 * Clé d'idempotence lisible et unique : « WD-<profil>-<jour>-<n°> ».
 *
 * Elle sert de garde-fou en base (index unique) : rejouer la même requête — une
 * réponse perdue, un webhook renvoyé — ne déplace jamais l'argent deux fois.
 */
export function buildIdempotencyKey(
  scope: string,
  ownerId: string,
  sequence: string | number,
  now: Date = new Date(),
): string {
  const day = now.toISOString().slice(0, 10).replace(/-/g, "");
  const owner = String(ownerId ?? "anon")
    .replace(/[^a-zA-Z0-9]/g, "")
    .slice(0, 16);
  const seq = String(sequence).replace(/[^a-zA-Z0-9]/g, "").slice(0, 24) || "1";
  return `${scope.toUpperCase().slice(0, 8)}-${owner}-${day}-${seq}`;
}

export function isValidIdempotencyKey(value: unknown): value is string {
  return (
    typeof value === "string" && /^[A-Z0-9]+-[A-Za-z0-9]{1,16}-\d{8}-[A-Za-z0-9]{1,24}$/.test(value)
  );
}

/* ─────────────────────────── Textes (motifs, notes) ───────────────────────── */

/** Motif obligatoire : 5 caractères minimum, 300 maximum. */
export function cleanReason(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  if (trimmed.length < 5) return null;
  return trimmed.slice(0, TEXT_LIMITS.REASON);
}

export function cleanNote(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  if (trimmed.length === 0) return null;
  return trimmed.slice(0, TEXT_LIMITS.NOTE);
}

/* ─────────────────────────── Contrôle d'une recharge ─────────────────────── */

export function validateTopupAmount(amount: number | string): {
  ok: boolean;
  errors: string[];
  amount: number;
} {
  const errors: string[] = [];
  const value = roundAmount(Number(amount));

  if (!Number.isFinite(value) || value <= 0) {
    errors.push("Indiquez un montant supérieur à 0.");
  } else if (value < TOPUP_LIMITS.MIN_AMOUNT) {
    errors.push(`La recharge minimum est de ${formatAmount(TOPUP_LIMITS.MIN_AMOUNT)}.`);
  } else if (value > TOPUP_LIMITS.MAX_AMOUNT) {
    errors.push(`La recharge maximum est de ${formatAmount(TOPUP_LIMITS.MAX_AMOUNT)}.`);
  }

  return { ok: errors.length === 0, errors, amount: value };
}

/**
 * Masque une destination de paiement : seuls les 4 derniers caractères restent.
 * Un numéro de mobile money complet n'a rien à faire dans un journal consultable.
 */
/**
 * États de paiement qu'on peut RÉGLER avec le solde IBX (« Commandes à régler »).
 *
 * Tout le reste doit être écarté :
 *   * `paid`, `cod_collected` → déjà réglés (en ligne ou par le livreur) ;
 *   * `cod_pending`, `cod_incident` → paiement à la LIVRAISON : les frais sont
 *     encaissés par le livreur, il n'y a rien à débiter du solde ;
 *   * une commande ANNULÉE n'est jamais une dette.
 */
export const SETTLEABLE_PAYMENT_STATUSES: readonly string[] = ["unpaid", "pending"];

/**
 * Cette commande doit-elle apparaître dans « Commandes à régler » ?
 *
 * Règle PURE, testable : elle est appliquée côté API ET rejouée sur la réponse,
 * pour qu'une commande en paiement à la livraison ou déjà encaissée ne puisse
 * jamais être présentée au client comme une dette.
 */
export function isSettleableOrder(order: {
  paymentStatus?: unknown;
  status?: unknown;
  paymentMethod?: unknown;
}): boolean {
  const paymentStatus =
    typeof order.paymentStatus === "string" ? order.paymentStatus.trim().toLowerCase() : "";
  const status = typeof order.status === "string" ? order.status.trim().toLowerCase() : "";
  const paymentMethod =
    typeof order.paymentMethod === "string" ? order.paymentMethod.trim().toLowerCase() : "";

  if (status === "cancelled") return false;
  if (paymentMethod === "cash_on_delivery") return false;
  return SETTLEABLE_PAYMENT_STATUSES.includes(paymentStatus);
}

export function maskDestination(value: string): string {
  const raw = String(value ?? "").replace(/\s+/g, "");
  if (raw.length <= 4) return raw ? `••••${raw}` : "—";
  return `••••${raw.slice(-4)}`;
}
