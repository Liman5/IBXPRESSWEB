/**
 * IBXpress – Livraison : service de rémunération (SERVEUR UNIQUEMENT, §21).
 *
 * Ce service ne transporte PAS d'argent : il enregistre l'éligibilité, la
 * disponibilité, les retenues motivées et les versements RÉELLEMENT effectués
 * par le prestataire de paiement (référence obligatoire). Aucun escrow n'est
 * simulé en base (§21).
 */

import { HttpError } from "../http";
import { assertDbOk } from "../supabaseServer";
import { DELIVERY_CONFIG } from "./config";
import {
  PAYOUT_STATUS,
  summarizeEarnings,
  type EarningsSummary,
  type PayoutLike,
  type PayoutStatus,
} from "./payoutPolicy";
import type { ServiceClient } from "./missionService";
import type { DbRow } from "./mappers";
import { WALLET_CURRENCY } from "../wallet/constants";
import { getWalletOverview } from "../wallet/walletService";

export interface PayoutRecord extends PayoutLike {
  id: string;
  deliveryId: string;
  driverId: string;
  paymentProvider: string | null;
  paymentReference: string | null;
  notes: string | null;
  createdAt: string;
  updatedAt: string;
}

function asStatus(value: unknown): PayoutStatus {
  const text = typeof value === "string" ? value : "";
  switch (text) {
    case PAYOUT_STATUS.AVAILABLE:
      return PAYOUT_STATUS.AVAILABLE;
    case PAYOUT_STATUS.PAID:
      return PAYOUT_STATUS.PAID;
    case PAYOUT_STATUS.WITHHELD:
      return PAYOUT_STATUS.WITHHELD;
    case PAYOUT_STATUS.CANCELLED:
      return PAYOUT_STATUS.CANCELLED;
    default:
      return PAYOUT_STATUS.PENDING;
  }
}

function asText(value: unknown): string | null {
  if (typeof value !== "string" || value.length === 0) return null;
  return value;
}

export function mapPayoutRow(row: DbRow): PayoutRecord {
  return {
    id: String(row.id),
    deliveryId: String(row.delivery_id),
    driverId: String(row.driver_id),
    status: asStatus(row.status),
    amount: Number(row.amount ?? 0),
    currency: asText(row.currency) ?? "XOF",
    eligibleAt: asText(row.eligible_at),
    availableAt: asText(row.available_at),
    paidAt: asText(row.paid_at),
    withheldReason: asText(row.withheld_reason),
    paymentProvider: asText(row.payment_provider),
    paymentReference: asText(row.payment_reference),
    notes: asText(row.notes),
    createdAt: asText(row.created_at) ?? "",
    updatedAt: asText(row.updated_at) ?? "",
  };
}

function firstRow(data: unknown): DbRow | null {
  const rows = Array.isArray(data) ? data : data ? [data] : [];
  return (rows[0] as DbRow | undefined) ?? null;
}

/** Traduction des exceptions SQL en réponses compréhensibles pour le client. */
function translatePayoutError(message: string, fallback: string): HttpError {
  const text = message ?? "";

  if (text.includes("EARNING_HOLD_PERIOD")) {
    return new HttpError(
      409,
      `La rémunération n'est disponible qu'après le délai de sécurité de ${DELIVERY_CONFIG.payout.holdHours} h suivant la livraison.`,
      { reason: "hold_period" },
    );
  }
  if (text.includes("TRUST_DRIVER_REVIEW_OR_DELAY")) {
    return new HttpError(409, "Rémunération en attente du délai de protection ou d’une vérification.", {
      reason: "hold_period",
    });
  }
  if (text.includes("DELIVERY_NOT_COMPLETED")) {
    return new HttpError(
      409,
      "La rémunération n'est éligible qu'après une livraison effective.",
      { reason: "not_delivered" },
    );
  }
  if (text.includes("EARNING_NOT_INITIALIZED")) {
    return new HttpError(409, "Aucune rémunération n'a encore été initialisée pour cette mission.", {
      reason: "not_initialized",
    });
  }
  if (text.includes("EARNING_ALREADY_PAID")) {
    return new HttpError(409, "Cette rémunération a déjà été versée.", { reason: "already_paid" });
  }
  if (text.includes("EARNING_WITHHELD")) {
    return new HttpError(409, "Cette rémunération est retenue : traitement administratif requis.", {
      reason: "withheld",
    });
  }
  if (text.includes("EARNING_NOT_AVAILABLE")) {
    return new HttpError(
      409,
      "Seule une rémunération disponible peut être marquée comme versée.",
      { reason: "not_available" },
    );
  }
  if (text.includes("PAYMENT_REFERENCE_REQUIRED")) {
    return new HttpError(400, "La référence du versement est obligatoire.", {
      reason: "reference_required",
    });
  }
  if (text.includes("PAYMENT_PROVIDER_REQUIRED")) {
    return new HttpError(400, "Le prestataire de paiement est obligatoire.", {
      reason: "provider_required",
    });
  }
  if (text.includes("ADMIN_REASON_REQUIRED")) {
    return new HttpError(400, "Un motif écrit est obligatoire.", { reason: "reason_required" });
  }
  if (text.includes("DELIVERY_NOT_FOUND")) {
    return new HttpError(404, "Livraison introuvable.");
  }

  console.error("[delivery-api] payout:", text);
  return new HttpError(500, fallback);
}


/* ───────────────────────── Opérations (§21) ─────────────────────────────── */

/** Initialise la rémunération d'une mission livrée (idempotent). */
export async function syncDriverEarning(
  supabase: ServiceClient,
  deliveryId: string,
): Promise<PayoutRecord | null> {
  const { data, error } = await supabase.rpc("delivery_sync_driver_earning", {
    p_delivery_id: deliveryId,
  });

  if (error) {
    throw translatePayoutError(error.message, "La rémunération n'a pas pu être initialisée.");
  }

  const row = firstRow(data);
  return row ? mapPayoutRow(row) : null;
}

/** Rémunérations d'un livreur (le livreur ne voit que les siennes). */
export async function listDriverPayouts(
  supabase: ServiceClient,
  driverId: string,
): Promise<{
  payouts: PayoutRecord[];
  summary: EarningsSummary;
  /** Solde du PORTEFEUILLE LIVREUR : ce qu'il peut réellement retirer. */
  wallet: { available: number; pending: number; currency: string } | null;
}> {
  const { data, error } = await supabase
    .from("delivery_payouts")
    .select("*")
    .eq("driver_id", driverId)
    .order("created_at", { ascending: false })
    .limit(200);

  assertDbOk(error, "delivery_payouts");
  const payouts = ((data ?? []) as DbRow[]).map(mapPayoutRow);
  const summary = summarizeEarnings(payouts);

  /**
   * LE PORTEFEUILLE EST LA SOURCE DU SOLDE (migration 72) : ce que le livreur peut
   * retirer vient du registre, pas d'un cumul de lignes. `paid` et `withheld`
   * restent lus sur les rémunérations (l'historique des courses).
   *
   * Si la migration 72 n'est pas exécutée, on n'invente rien : on garde le cumul
   * des rémunérations et `wallet` reste `null`.
   */
  const { data: driverRow } = await supabase
    .from("delivery_drivers")
    .select("user_id")
    .eq("id", driverId)
    .maybeSingle();

  const userId = driverRow?.user_id ? String(driverRow.user_id) : null;
  if (!userId) return { payouts, summary, wallet: null };

  try {
    const overview = await getWalletOverview(supabase, userId, "courier", WALLET_CURRENCY);
    const wallet = {
      available: overview.summary.available,
      pending: overview.summary.pending,
      currency: overview.summary.currency,
    };
    return {
      payouts,
      wallet,
      summary: { ...summary, available: wallet.available, pending: wallet.pending },
    };
  } catch {
    // Portefeuille indisponible (migration absente) : les rémunérations restent
    // affichées, seuls les soldes « du registre » manquent.
    return { payouts, summary, wallet: null };
  }
}

/** Vue administration : toutes les rémunérations, filtrables par état. */
export async function listPayoutsForAdmin(
  supabase: ServiceClient,
  params: { status?: string | null } = {},
): Promise<PayoutRecord[]> {
  let query = supabase
    .from("delivery_payouts")
    .select("*")
    .order("created_at", { ascending: false })
    .limit(200);

  if (params.status) {
    query = query.eq("status", params.status);
  }

  const { data, error } = await query;
  assertDbOk(error, "delivery_payouts");
  return ((data ?? []) as DbRow[]).map(mapPayoutRow);
}

/** Mise à disposition : livraison effective + délai de sécurité (§21). */
export async function releaseEarning(
  supabase: ServiceClient,
  params: { deliveryId: string; actorId: string; force: boolean; note: string | null },
): Promise<PayoutRecord> {
  const { data, error } = await supabase.rpc("delivery_release_driver_earning", {
    p_delivery_id: params.deliveryId,
    p_actor_id: params.actorId,
    p_hold_hours: DELIVERY_CONFIG.payout.holdHours,
    p_force: params.force,
    p_note: params.note,
  });

  if (error) throw translatePayoutError(error.message, "La rémunération n'a pas pu être libérée.");

  const row = firstRow(data);
  if (!row) throw new HttpError(500, "La libération n'a pas abouti.");
  return mapPayoutRow(row);
}

/**
 * Versement d'une rémunération ENREGISTRÉ par l'administration.
 *
 * ⛔ DEPUIS LE PORTEFEUILLE LIVREUR (migration 72), CETTE VOIE EST FERMÉE : les
 * gains sont crédités dans le portefeuille du livreur, qui demande lui-même son
 * retrait. Deux sorties d'argent parallèles pour la même course seraient un risque
 * de double paiement — on refuse donc ici, avec la marche à suivre.
 */
export async function markPayoutPaid(
  supabase: ServiceClient,
  params: {
    deliveryId: string;
    actorId: string;
    provider: string;
    reference: string;
    note: string | null;
  },
): Promise<PayoutRecord> {
  void supabase;
  void params;
  throw new HttpError(
    409,
    "Les gains de livraison se règlent désormais par le portefeuille livreur : le livreur demande son retrait depuis « Mon portefeuille », et la rémunération est marquée versée automatiquement avec la référence de ce retrait.",
    { reason: "wallet_is_source_of_truth" },
  );
}

/** Retenue motivée (§21, §24) — jamais automatique. */
export async function withholdEarning(
  supabase: ServiceClient,
  params: { deliveryId: string; actorId: string; reason: string },
): Promise<PayoutRecord> {
  const { data, error } = await supabase.rpc("delivery_withhold_driver_earning", {
    p_delivery_id: params.deliveryId,
    p_actor_id: params.actorId,
    p_reason: params.reason,
  });

  if (error) throw translatePayoutError(error.message, "La retenue n'a pas pu être enregistrée.");

  const row = firstRow(data);
  if (!row) throw new HttpError(500, "La retenue n'a pas abouti.");
  return mapPayoutRow(row);
}
