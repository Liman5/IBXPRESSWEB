/**
 * IBXpress – Livraison : politique de rémunération du livreur (§21).
 *
 * Module PUR : il décide QUAND une rémunération devient disponible et ce qui
 * peut être fait de chaque état. La décision finale reste prise en base
 * (`delivery_release_driver_earning`, …) pour rester atomique.
 *
 * HONNÊTETÉ : ce module ne promet aucun escrow. Il décrit uniquement
 * l'éligibilité et l'état ; le versement réel dépend du prestataire de paiement
 * et n'est enregistré qu'avec une référence de transaction réelle.
 */

import { DELIVERY_CONFIG } from "./config";

export const PAYOUT_STATUS = {
  PENDING: "pending",
  AVAILABLE: "available",
  PAID: "paid",
  WITHHELD: "withheld",
  CANCELLED: "cancelled",
} as const;

export type PayoutStatus = (typeof PAYOUT_STATUS)[keyof typeof PAYOUT_STATUS];

export const PAYOUT_STATUS_LABELS: Record<PayoutStatus, string> = {
  pending: "En attente (délai de sécurité)",
  available: "Disponible",
  paid: "Versée",
  withheld: "Retenue — en cours d'examen",
  cancelled: "Annulée",
};

export interface PayoutLike {
  status: PayoutStatus;
  amount: number;
  currency: string;
  eligibleAt: string | null;
  availableAt: string | null;
  paidAt: string | null;
  withheldReason: string | null;
}

export interface ReleaseDecision {
  allowed: boolean;
  reason?: string;
  /** Date à partir de laquelle la rémunération deviendra disponible. */
  availableAt?: string | null;
}

/** Date de disponibilité = livraison + délai de sécurité (§21). */
export function payoutReleaseAt(
  deliveredAt: string | null,
  holdHours: number = DELIVERY_CONFIG.payout.holdHours,
): Date | null {
  if (!deliveredAt) return null;
  const delivered = Date.parse(deliveredAt);
  if (Number.isNaN(delivered)) return null;
  const hours = Number.isFinite(holdHours) && holdHours >= 0 ? holdHours : 0;
  return new Date(delivered + hours * 60 * 60 * 1000);
}

/**
 * La rémunération peut-elle devenir disponible ?
 * `force` = dérogation administrative, qui exige un motif écrit.
 */
export function canReleaseEarning(params: {
  status: PayoutStatus;
  deliveredAt: string | null;
  now?: Date;
  holdHours?: number;
  force?: boolean;
  note?: string | null;
}): ReleaseDecision {
  const now = params.now ?? new Date();
  const { status } = params;

  if (status === PAYOUT_STATUS.AVAILABLE) {
    return { allowed: true, reason: "Déjà disponible." };
  }
  if (status === PAYOUT_STATUS.PAID) {
    return { allowed: false, reason: "Rémunération déjà versée." };
  }
  if (status === PAYOUT_STATUS.WITHHELD) {
    return { allowed: false, reason: "Rémunération retenue : traitement administratif requis." };
  }
  if (status === PAYOUT_STATUS.CANCELLED) {
    return { allowed: false, reason: "Rémunération annulée." };
  }

  const releaseAt = payoutReleaseAt(params.deliveredAt, params.holdHours);
  if (!releaseAt) {
    return {
      allowed: false,
      reason: "La livraison n'est pas encore effective : aucune rémunération n'est éligible.",
      availableAt: null,
    };
  }

  if (params.force) {
    if (!params.note || params.note.trim().length === 0) {
      return {
        allowed: false,
        reason: "Une dérogation exige un motif écrit.",
        availableAt: releaseAt.toISOString(),
      };
    }
    return { allowed: true, availableAt: releaseAt.toISOString() };
  }

  if (now.getTime() < releaseAt.getTime()) {
    return {
      allowed: false,
      reason: "Délai de sécurité en cours (période de contestation).",
      availableAt: releaseAt.toISOString(),
    };
  }

  return { allowed: true, availableAt: releaseAt.toISOString() };
}

export interface SimpleDecision {
  allowed: boolean;
  reason?: string;
}


/** Un versement ne peut être enregistré que sur une rémunération disponible. */
export function canMarkPaid(params: {
  status: PayoutStatus;
  provider?: string | null;
  reference?: string | null;
}): SimpleDecision {
  if (params.status === PAYOUT_STATUS.PAID) {
    return { allowed: true, reason: "Déjà enregistrée comme versée." };
  }
  if (params.status !== PAYOUT_STATUS.AVAILABLE) {
    return {
      allowed: false,
      reason: "Seule une rémunération disponible peut être marquée comme versée.",
    };
  }
  if (!params.reference || params.reference.trim().length === 0) {
    return { allowed: false, reason: "La référence du versement est obligatoire." };
  }
  if (!params.provider || params.provider.trim().length === 0) {
    return { allowed: false, reason: "Le prestataire de paiement est obligatoire." };
  }
  return { allowed: true };
}

/** Une retenue n'est jamais automatique et exige un motif (§21, §24). */
export function canWithhold(params: {
  status: PayoutStatus;
  reason?: string | null;
}): SimpleDecision {
  if (params.status === PAYOUT_STATUS.PAID) {
    return { allowed: false, reason: "Une rémunération déjà versée ne peut pas être retenue." };
  }
  if (params.status === PAYOUT_STATUS.WITHHELD) {
    return { allowed: true, reason: "Déjà retenue." };
  }
  if (!params.reason || params.reason.trim().length === 0) {
    return {
      allowed: false,
      reason: "Un motif écrit est obligatoire pour retenir une rémunération.",
    };
  }
  return { allowed: true };
}

/** Phrase affichée au livreur : jamais de promesse de paiement non tenue. */
export function explainPayoutState(payout: PayoutLike, now: Date = new Date()): string {
  switch (payout.status) {
    case PAYOUT_STATUS.PENDING: {
      const releaseAt = payoutReleaseAt(payout.eligibleAt, DELIVERY_CONFIG.payout.holdHours);
      if (!releaseAt) {
        return "Rémunération enregistrée : elle deviendra disponible après la livraison effective.";
      }
      if (now.getTime() >= releaseAt.getTime()) {
        return "Rémunération bientôt disponible (vérification en cours).";
      }
      return `Disponible à partir du ${releaseAt.toLocaleString("fr-FR")} (délai de sécurité).`;
    }
    case PAYOUT_STATUS.AVAILABLE:
      return "Rémunération disponible : le versement dépend du prestataire de paiement IBXpress.";
    case PAYOUT_STATUS.PAID:
      return payout.paidAt
        ? `Rémunération versée le ${new Date(payout.paidAt).toLocaleDateString("fr-FR")}.`
        : "Rémunération versée.";
    case PAYOUT_STATUS.WITHHELD:
      return `Rémunération retenue pour examen${
        payout.withheldReason ? ` : ${payout.withheldReason}` : ""
      }.`;
    default:
      return "Rémunération annulée.";
  }
}

export interface EarningsSummary {
  pending: number;
  available: number;
  paid: number;
  withheld: number;
  currency: string;
}

/** Cumuls affichés au livreur (une seule devise : celle du premier versement). */
export function summarizeEarnings(
  payouts: readonly PayoutLike[],
  fallbackCurrency = "XOF",
): EarningsSummary {
  const summary: EarningsSummary = {
    pending: 0,
    available: 0,
    paid: 0,
    withheld: 0,
    currency: payouts[0]?.currency ?? fallbackCurrency,
  };

  for (const payout of payouts) {
    switch (payout.status) {
      case PAYOUT_STATUS.PENDING:
        summary.pending += payout.amount;
        break;
      case PAYOUT_STATUS.AVAILABLE:
        summary.available += payout.amount;
        break;
      case PAYOUT_STATUS.PAID:
        summary.paid += payout.amount;
        break;
      case PAYOUT_STATUS.WITHHELD:
        summary.withheld += payout.amount;
        break;
      default:
        break;
    }
  }

  return summary;
}
