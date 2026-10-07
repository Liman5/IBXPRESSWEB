/**
 * IBXpress – IBX AI Core : journal de consommation (SERVEUR UNIQUEMENT).
 *
 * Deux responsabilites, et deux seulement :
 *   1. ECRIRE une ligne par tentative (`recordAiUsage`) ;
 *   2. LIRE de quoi alimenter le Centre de controle et le garde-fou de budget.
 *
 * REGLE DE ROBUSTESSE : journaliser ne doit JAMAIS faire echouer une requete
 * utilisateur. Une table absente ou un insert refuse est consigne dans les logs
 * du serveur et n'interrompt rien — mais il n'est jamais remplace par un faux
 * succes.
 */

import { AI_LIMITS } from "./constants";
import { startOfDayIso, startOfMonthIso } from "./costGuard";
import { isMissingAiTable } from "./settingsService";
import type { AiUsageUserRow } from "./usage";
import type { AiServiceClient, AiUsageDailyRow, AiUsageEventInput } from "./types";

/** Tronque un motif pour garder les journaux lisibles. */
export function clampReason(value: string | null | undefined): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  if (trimmed.length === 0) return null;
  return trimmed.length > AI_LIMITS.MAX_REASON_CHARS
    ? trimmed.slice(0, AI_LIMITS.MAX_REASON_CHARS)
    : trimmed;
}

/** Ligne de `v_ai_usage_daily` -> objet de domaine (nombres defensifs). */
export function mapUsageDailyRow(row: Record<string, unknown>): AiUsageDailyRow {
  const num = (value: unknown): number => {
    const parsed = typeof value === "number" ? value : Number(value);
    return Number.isFinite(parsed) ? parsed : 0;
  };
  const costRaw = row.cost_estimate_usd;
  const cost = costRaw === null || costRaw === undefined ? null : Number(costRaw);

  return {
    day: typeof row.day === "string" ? row.day : String(row.day ?? ""),
    provider: typeof row.provider === "string" ? row.provider : null,
    model: typeof row.model === "string" ? row.model : null,
    task: typeof row.task === "string" ? row.task : String(row.task ?? ""),
    requests: num(row.requests),
    okCount: num(row.ok_count),
    notOkCount: num(row.not_ok_count),
    cacheHits: num(row.cache_hits),
    tokensIn: num(row.tokens_in),
    tokensOut: num(row.tokens_out),
    images: num(row.images),
    costEstimateUsd: cost !== null && Number.isFinite(cost) ? cost : null,
    unknownCostCalls: num(row.unknown_cost_calls),
  };
}

/**
 * Consigne une tentative. Ne leve jamais : un journal en panne ne doit pas
 * empecher la traduction, la recherche ou la fiche de s'afficher.
 */
export async function recordAiUsage(
  supabase: AiServiceClient,
  event: AiUsageEventInput,
): Promise<{ logged: boolean; reason: string }> {
  try {
    const { error } = await supabase.from("ai_usage_events").insert({
      task: event.task,
      provider: event.provider,
      model: event.model,
      status: event.status,
      reason: clampReason(event.reason),
      user_id: event.userId,
      surface: event.surface,
      tokens_in: event.tokensIn,
      tokens_out: event.tokensOut,
      images: event.images,
      latency_ms: event.latencyMs,
      cost_estimate_usd: event.costEstimateUsd,
      cache_hit: event.cacheHit,
      request_id: event.requestId,
    });

    if (error) {
      if (!isMissingAiTable(error)) {
        console.warn(`[ai] journal indisponible (${event.task}) : ${error.message ?? "erreur"}`);
      }
      return { logged: false, reason: error.message ?? "Journal IA indisponible." };
    }

    return { logged: true, reason: "" };
  } catch (error) {
    console.warn(
      `[ai] journal indisponible (${event.task}) : ${
        error instanceof Error ? error.message : "erreur inconnue"
      }`,
    );
    return { logged: false, reason: "Journal IA indisponible." };
  }
}

/**
 * Consommation agregee depuis le debut du mois.
 * On lit la VUE (agregation faite par la base) : le monitoring ne rapatrie pas
 * des milliers de lignes brutes a chaque affichage.
 */
export async function loadAiUsageDaily(
  supabase: AiServiceClient,
  options: { sinceIso: string } = { sinceIso: startOfMonthIso(new Date()) },
): Promise<{ rows: AiUsageDailyRow[]; missingTable: boolean }> {
  const { data, error } = await supabase
    .from("v_ai_usage_daily")
    .select("*")
    .gte("day", options.sinceIso)
    .order("day", { ascending: true });

  if (error && isMissingAiTable(error)) return { rows: [], missingTable: true };
  if (error) {
    console.warn(`[ai] lecture de la consommation impossible : ${error.message ?? "erreur"}`);
    return { rows: [], missingTable: false };
  }

  const rows = (data ?? []) as Record<string, unknown>[];
  return { rows: rows.map(mapUsageDailyRow), missingTable: false };
}

/** Personnes distinctes ayant utilise l'IA, par jour (vue dediee). */
export async function loadAiUsageUsers(
  supabase: AiServiceClient,
  options: { sinceIso: string } = { sinceIso: startOfMonthIso(new Date()) },
): Promise<{ rows: AiUsageUserRow[]; missingTable: boolean }> {
  const { data, error } = await supabase
    .from("v_ai_usage_users")
    .select("*")
    .gte("day", options.sinceIso)
    .order("day", { ascending: true });

  if (error && isMissingAiTable(error)) return { rows: [], missingTable: true };
  if (error) {
    console.warn(`[ai] lecture des utilisateurs IA impossible : ${error.message ?? "erreur"}`);
    return { rows: [], missingTable: false };
  }

  const rows = (data ?? []) as Record<string, unknown>[];
  return {
    rows: rows.map((row) => ({
      day: typeof row.day === "string" ? row.day : String(row.day ?? ""),
      users: Number(row.users) || 0,
    })),
    missingTable: false,
  };
}

/**
 * Nombre d'appels REUSSIS de cette personne aujourd'hui (base du quota).
 *
 * On ne compte que les succes : un appel refuse par le quota ne doit pas gonfler
 * le compteur et transformer le refus en interdiction definitive.
 */
export async function countUserRequestsToday(
  supabase: AiServiceClient,
  userId: string,
  now: Date = new Date(),
): Promise<number> {
  const { count, error } = await supabase
    .from("ai_usage_events")
    .select("id", { count: "exact", head: true })
    .eq("user_id", userId)
    .eq("status", "ok")
    .gte("created_at", startOfDayIso(now));

  if (error) return 0;
  return typeof count === "number" && Number.isFinite(count) ? count : 0;
}

export interface AiSpendContext {
  /** Cout estime deja consomme aujourd'hui (`null` = aucun appel facture connu). */
  todayUsd: number | null;
  /** Cout estime deja consomme ce mois (`null` = aucun appel facture connu). */
  monthUsd: number | null;
  /** Appels reussis de cette personne aujourd'hui. */
  todayRequests: number;
  /** `true` quand au moins un appel reussi n'a pas de cout connu (prix absent). */
  incompleteCost: boolean;
  missingTable: boolean;
}

/**
 * Contexte de depense pour le garde-fou de budget.
 *
 * `null` est renvoye quand AUCUN appel facture de la periode n'a de cout connu :
 * afficher « 0 $ » serait faux, afficher « inconnu » est exact. Un cout inconnu ne
 * fait donc pas croire a une depense nulle — il est signale (`incompleteCost`).
 */
export async function loadAiSpendContext(
  supabase: AiServiceClient,
  options: { userId?: string | null; now?: Date } = {},
): Promise<AiSpendContext> {
  const now = options.now ?? new Date();
  const dayStart = startOfDayIso(now);
  const monthStart = startOfMonthIso(now);

  const { rows, missingTable } = await loadAiUsageDaily(supabase, { sinceIso: monthStart });

  let todayKnown = 0;
  let todayBilled = 0;
  let monthKnown = 0;
  let monthBilled = 0;
  let unknownCost = 0;

  const dayStartMs = new Date(dayStart).getTime();

  for (const row of rows) {
    const isToday = new Date(row.day).getTime() >= dayStartMs;
    const billed = Math.max(0, row.okCount - row.cacheHits);

    monthKnown += row.costEstimateUsd ?? 0;
    monthBilled += billed;
    unknownCost += row.unknownCostCalls;

    if (isToday) {
      todayKnown += row.costEstimateUsd ?? 0;
      todayBilled += billed;
    }
  }

  const userId =
    typeof options.userId === "string" && options.userId.length > 0 ? options.userId : null;
  const todayRequests = userId ? await countUserRequestsToday(supabase, userId, now) : 0;

  return {
    todayUsd: todayBilled === 0 && unknownCost === 0 ? null : todayKnown,
    monthUsd: monthBilled === 0 && unknownCost === 0 ? null : monthKnown,
    todayRequests,
    incompleteCost: unknownCost > 0,
    missingTable,
  };
}

