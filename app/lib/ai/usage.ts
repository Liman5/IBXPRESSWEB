/**
 * IBXpress – IBX AI Core : agregation de la consommation (PUR, testable).
 *
 * Ce module transforme les lignes agregees de `v_ai_usage_daily` en ce qu'affiche
 * le Centre de controle IA. Il ne lit rien : il calcule.
 *
 * HONNETETE DES CHIFFRES (regle de la plateforme) :
 *   * tout est ESTIME — le champ `estimated` est fige a `true` et l'interface
 *     l'affiche comme tel, jamais comme un montant facture ;
 *   * `incompleteCost` signale qu'un ou plusieurs appels reussis n'ont PAS de cout
 *     connu (prix non renseigne) : le total affiche alors « au moins » ce montant,
 *     au lieu de laisser croire qu'il est complet.
 */

import { roundUsd } from "./pricing";
import type { AiUsageDailyRow } from "./types";

export interface AiUsageTotals {
  requests: number;
  okRequests: number;
  otherRequests: number;
  cacheHits: number;
  tokensIn: number;
  tokensOut: number;
  images: number;
  /** Somme des couts CONNUS (USD, estimation). */
  costUsd: number;
  /** Nombre d'appels reussis dont le cout est inconnu (prix non renseigne). */
  unknownCostCalls: number;
  /** `true` quand le total est incomplet (au moins un cout inconnu). */
  incompleteCost: boolean;
}

export interface AiUsageBreakdown extends AiUsageTotals {
  key: string;
  label: string;
}

export interface AiUsageDailyPoint {
  day: string;
  requests: number;
  images: number;
  costUsd: number;
}

export interface AiUsageUserRow {
  day: string;
  users: number;
}

export interface AiUsageSummary {
  /** TOUJOURS vrai : ces montants sont des estimations, jamais des montants factures. */
  estimated: true;
  today: AiUsageTotals;
  month: AiUsageTotals;
  usersToday: number;
  usersMonth: number;
  /** Cout du mois converti en FCFA (taux interne IBXpress) ; `null` si inconnu. */
  costXof: number | null;
  avgCostPerRequestUsd: number | null;
  avgCostPerImageUsd: number | null;
  avgCostPerUserUsd: number | null;
  byProvider: AiUsageBreakdown[];
  byTask: AiUsageBreakdown[];
  byDay: AiUsageDailyPoint[];
  /** Debut de la fenetre couverte (premier jour present dans les donnees). */
  windowStart: string | null;
}

export function emptyTotals(): AiUsageTotals {
  return {
    requests: 0,
    okRequests: 0,
    otherRequests: 0,
    cacheHits: 0,
    tokensIn: 0,
    tokensOut: 0,
    images: 0,
    costUsd: 0,
    unknownCostCalls: 0,
    incompleteCost: false,
  };
}

export function accumulateTotals(totals: AiUsageTotals, row: AiUsageDailyRow): void {
  totals.requests += row.requests;
  totals.okRequests += row.okCount;
  totals.otherRequests += row.notOkCount;
  totals.cacheHits += row.cacheHits;
  totals.tokensIn += row.tokensIn;
  totals.tokensOut += row.tokensOut;
  totals.images += row.images;
  totals.costUsd += row.costEstimateUsd ?? 0;
  totals.unknownCostCalls += row.unknownCostCalls;
  totals.incompleteCost = totals.unknownCostCalls > 0;
}

/** Totaux figes : arrondis au millionieme de dollar (jamais un flottant brut). */
export function finalizeTotals(totals: AiUsageTotals): AiUsageTotals {
  return { ...totals, costUsd: roundUsd(totals.costUsd) };
}

function groupBy(
  rows: readonly AiUsageDailyRow[],
  keyOf: (row: AiUsageDailyRow) => string,
  labelOf: (key: string) => string,
): AiUsageBreakdown[] {
  const buckets = new Map<string, AiUsageTotals>();

  for (const row of rows) {
    const key = keyOf(row);
    const bucket = buckets.get(key) ?? emptyTotals();
    accumulateTotals(bucket, row);
    buckets.set(key, bucket);
  }

  return [...buckets.entries()]
    .map(([key, totals]) => ({ key, label: labelOf(key), ...finalizeTotals(totals) }))
    .sort((a, b) => b.requests - a.requests || a.key.localeCompare(b.key));
}

/** Ratio sur : `null` quand le denominateur ne permet pas de conclure. */
export function safeRatio(numerator: number, denominator: number): number | null {
  if (!Number.isFinite(numerator) || !Number.isFinite(denominator) || denominator <= 0) return null;
  return roundUsd(numerator / denominator);
}

/**
 * Resume du Centre de controle, sur la fenetre fournie.
 *
 * `rows` doit couvrir AU MOINS le mois en cours (c'est ce que lit le serveur) :
 * « aujourd'hui » en est deduit par filtrage sur `day`, ce qui garantit que les
 * deux chiffres proviennent de la MEME source et ne peuvent pas se contredire.
 */
export function summarizeAiUsage(input: {
  rows: readonly AiUsageDailyRow[];
  userRows?: readonly AiUsageUserRow[];
  xofPerUsd?: number | null;
  now?: Date;
}): AiUsageSummary {
  const now = input.now ?? new Date();
  const todayStart = new Date(now);
  todayStart.setHours(0, 0, 0, 0);

  const rows = input.rows ?? [];
  const userRows = input.userRows ?? [];

  const month = emptyTotals();
  const today = emptyTotals();
  let usersToday = 0;
  let usersMonth = 0;

  for (const row of rows) {
    accumulateTotals(month, row);
    if (new Date(row.day).getTime() >= todayStart.getTime()) accumulateTotals(today, row);
  }

  // `users` est déjà un comptage DISTINCT par jour : on somme les jours, on ne
  // peut pas dedupliquer une personne sur le mois sans relire les evenements.
  // C'est annonce tel quel dans l'interface (« cumul des personnes par jour »).
  for (const row of userRows) {
    const users = Number(row.users) || 0;
    usersMonth += users;
    if (new Date(row.day).getTime() >= todayStart.getTime()) usersToday += users;
  }

  const monthTotals = finalizeTotals(month);

  const byDayMap = new Map<string, AiUsageDailyPoint>();
  for (const row of rows) {
    const day = String(row.day);
    const point = byDayMap.get(day) ?? { day, requests: 0, images: 0, costUsd: 0 };
    point.requests += row.requests;
    point.images += row.images;
    point.costUsd += row.costEstimateUsd ?? 0;
    byDayMap.set(day, point);
  }

  const byDay = [...byDayMap.values()]
    .map((point) => ({ ...point, costUsd: roundUsd(point.costUsd) }))
    .sort((a, b) => a.day.localeCompare(b.day));

  const payingRequests = Math.max(0, monthTotals.okRequests - monthTotals.cacheHits);
  const xofPerUsd =
    typeof input.xofPerUsd === "number" && Number.isFinite(input.xofPerUsd) && input.xofPerUsd > 0
      ? input.xofPerUsd
      : null;

  return {
    estimated: true,
    today: finalizeTotals(today),
    month: monthTotals,
    usersToday,
    usersMonth,
    costXof: xofPerUsd === null ? null : Math.round(monthTotals.costUsd * xofPerUsd),
    avgCostPerRequestUsd: safeRatio(monthTotals.costUsd, payingRequests),
    avgCostPerImageUsd: safeRatio(monthTotals.costUsd, monthTotals.images),
    avgCostPerUserUsd: safeRatio(monthTotals.costUsd, usersMonth),
    byProvider: groupBy(
      rows,
      (row) => row.provider ?? "—",
      (key) => (key === "—" ? "Fournisseur non appelé" : key),
    ),
    byTask: groupBy(
      rows,
      (row) => row.task,
      (key) => key,
    ),
    byDay,
    windowStart: byDay.length > 0 ? (byDay[0]?.day ?? null) : null,
  };
}

