/**
 * IBXpress – IBX AI : CRÉDITS (serveur, service role).
 *
 * Les crédits IBX AI sont une unité de consommation, PAS de l'argent : aucune
 * table du portefeuille financier n'est touchée ici.
 *
 * Toute mutation passe par les fonctions SQL atomiques de la migration 119
 * (`ibx_ai_credit_grant` / `_reserve` / `_commit` / `_release`), qui sérialisent
 * les opérations d'une même personne. Aucun solde n'est calculé côté navigateur.
 *
 * Idempotence : chaque opération porte une clé (`idempotency_key`). Rejouer la
 * même attribution ou le même débit ne crée jamais un second mouvement.
 */

import type { SupabaseClient } from "@supabase/supabase-js";

import { HttpError } from "../../http";

export type CreditOrigin = "plan" | "bonus" | "admin" | "promo" | "purchase";

export interface CreditBalance {
  available: number;
  reserved: number;
  nextExpiry: string | null;
}

export interface CreditGrant {
  id: string;
  origin: CreditOrigin;
  credits: number;
  remaining: number;
  grantedAt: string | null;
  expiresAt: string | null;
  planCode: string | null;
  note: string | null;
}

export interface CreditEntry {
  id: number;
  kind: string;
  creditsDelta: number;
  reservedDelta: number;
  availableAfter: number | null;
  tool: string | null;
  createdAt: string | null;
  note: string | null;
}

/** Table (ou fonction) absente = migration 119 non appliquée : message clair. */
export function isMissingTable(error: { code?: string; message?: string } | null): boolean {
  if (!error) return false;
  return (
    error.code === "PGRST205" ||
    error.code === "PGRST202" ||
    error.code === "42P01" ||
    error.code === "42883" ||
    /does not exist|schema cache|could not find the function/i.test(error.message ?? "")
  );
}

export const CREDITS_MIGRATION_MESSAGE =
  "Les crédits IBX AI ne sont pas encore activés sur cette installation (migration 119 à exécuter).";

/** Traduit une erreur SQL de crédits en réponse HTTP explicite. */
export function mapCreditError(error: { message?: string } | null): never {
  const message = String(error?.message ?? "");

  if (message.includes("IBX_AI_CREDITS_INSUFFISANTS")) {
    throw new HttpError(
      402,
      "Vos crédits IBX AI sont épuisés. Ils se renouvellent à la prochaine échéance de votre forfait, " +
        "ou vous pouvez en obtenir davantage tout de suite en choisissant un forfait.",
      { code: "credits_insufficient", openPlans: true },
    );
  }
  if (message.includes("IBX_AI_QUOTA_JOURNALIER")) {
    throw new HttpError(
      429,
      "Vous avez atteint votre limite quotidienne de crédits IBX AI. Le compteur se réinitialise automatiquement, " +
        "et votre solde total n'est pas perdu. Pour continuer immédiatement, consultez les forfaits disponibles.",
      { code: "daily_quota", openPlans: true },
    );
  }
  if (message.includes("IBX_AI_RESERVATION_MANQUANTE")) {
    throw new HttpError(409, "Réservation de crédits incohérente : opération annulée.", {
      code: "reservation_missing",
    });
  }
  if (isMissingTable(error)) {
    throw new HttpError(503, CREDITS_MIGRATION_MESSAGE, { code: "credits_not_installed" });
  }
  /* 42501 : le rôle serveur n'a pas le droit d'exécuter la fonction de crédits.
     Erreur de configuration (migration 122), pas une erreur de l'utilisateur. */
  if (String((error as { code?: string } | null)?.code ?? "") === "42501") {
    throw new HttpError(
      503,
      "Les crédits IBX AI ne sont pas encore activés sur ce serveur. Contactez le support IBXpress.",
      { code: "credits_grants_missing" },
    );
  }

  throw new HttpError(500, `Opération de crédits impossible : ${message || "erreur inconnue"}`);
}

export async function getBalance(
  supabase: SupabaseClient,
  userId: string,
): Promise<CreditBalance> {
  const { data, error } = await supabase.rpc("ibx_ai_credit_balance", { p_user: userId });

  if (error) {
    if (isMissingTable(error)) return { available: 0, reserved: 0, nextExpiry: null };
    mapCreditError(error);
  }

  const row = (Array.isArray(data) ? data[0] : data) as
    | { available?: number; reserved?: number; next_expiry?: string | null }
    | null
    | undefined;

  return {
    available: Number(row?.available ?? 0),
    reserved: Number(row?.reserved ?? 0),
    nextExpiry: row?.next_expiry ?? null,
  };
}

export async function listGrants(
  supabase: SupabaseClient,
  userId: string,
  limit = 20,
): Promise<CreditGrant[]> {
  const { data, error } = await supabase
    .from("ibx_ai_credit_grants")
    .select("id, origin, credits, remaining, granted_at, expires_at, plan_code, note")
    .eq("user_id", userId)
    .order("granted_at", { ascending: false })
    .limit(Math.min(Math.max(limit, 1), 100));

  if (error) {
    if (isMissingTable(error)) return [];
    mapCreditError(error);
  }

  return (data ?? []).map((row: Record<string, unknown>) => ({
    id: String(row.id),
    origin: String(row.origin ?? "plan") as CreditOrigin,
    credits: Number(row.credits ?? 0),
    remaining: Number(row.remaining ?? 0),
    grantedAt: (row.granted_at as string | null) ?? null,
    expiresAt: (row.expires_at as string | null) ?? null,
    planCode: (row.plan_code as string | null) ?? null,
    note: (row.note as string | null) ?? null,
  }));
}

export async function listEntries(
  supabase: SupabaseClient,
  userId: string,
  limit = 30,
): Promise<CreditEntry[]> {
  const { data, error } = await supabase
    .from("ibx_ai_credit_entries")
    .select("id, kind, credits_delta, reserved_delta, available_after, tool, created_at, note")
    .eq("user_id", userId)
    .order("created_at", { ascending: false })
    .limit(Math.min(Math.max(limit, 1), 200));

  if (error) {
    if (isMissingTable(error)) return [];
    mapCreditError(error);
  }

  return (data ?? []).map((row: Record<string, unknown>) => ({
    id: Number(row.id ?? 0),
    kind: String(row.kind ?? ""),
    creditsDelta: Number(row.credits_delta ?? 0),
    reservedDelta: Number(row.reserved_delta ?? 0),
    availableAfter: row.available_after === null ? null : Number(row.available_after),
    tool: (row.tool as string | null) ?? null,
    createdAt: (row.created_at as string | null) ?? null,
    note: (row.note as string | null) ?? null,
  }));
}


export interface GrantCreditInput {
  userId: string;
  credits: number;
  origin: CreditOrigin;
  expiresAt?: string | null;
  idempotencyKey?: string | null;
  createdBy?: string | null;
  note?: string | null;
  planCode?: string | null;
  periodKey?: string | null;
}

/** Attribue un lot de crédits (idempotent sur la clé fournie). */
export async function grantCredits(
  supabase: SupabaseClient,
  input: GrantCreditInput,
): Promise<string> {
  const { data, error } = await supabase.rpc("ibx_ai_credit_grant", {
    p_user: input.userId,
    p_credits: Math.trunc(input.credits),
    p_origin: input.origin,
    p_expires_at: input.expiresAt ?? null,
    p_idempotency_key: input.idempotencyKey ?? null,
    p_created_by: input.createdBy ?? null,
    p_note: input.note ?? null,
    p_plan_code: input.planCode ?? null,
    p_period_key: input.periodKey ?? null,
  });

  if (error) mapCreditError(error);
  return String(data);
}

/** Réserve des crédits avant une opération coûteuse (renvoie le solde restant). */
export async function reserveCredits(
  supabase: SupabaseClient,
  input: {
    userId: string;
    credits: number;
    tool: string;
    conversationId?: string | null;
    idempotencyKey?: string | null;
  },
): Promise<number> {
  const { data, error } = await supabase.rpc("ibx_ai_credit_reserve", {
    p_user: input.userId,
    p_credits: Math.max(0, Math.trunc(input.credits)),
    p_tool: input.tool,
    p_conversation_id: input.conversationId ?? null,
    p_idempotency_key: input.idempotencyKey ?? null,
  });

  if (error) mapCreditError(error);
  return Number(data ?? 0);
}

/** Valide la réservation : consomme réellement les lots (FEFO). */
export async function commitCredits(
  supabase: SupabaseClient,
  input: {
    userId: string;
    credits: number;
    tool: string;
    conversationId?: string | null;
    idempotencyKey?: string | null;
  },
): Promise<number> {
  const { data, error } = await supabase.rpc("ibx_ai_credit_commit", {
    p_user: input.userId,
    p_credits: Math.max(0, Math.trunc(input.credits)),
    p_tool: input.tool,
    p_conversation_id: input.conversationId ?? null,
    p_idempotency_key: input.idempotencyKey ?? null,
  });

  if (error) mapCreditError(error);
  return Number(data ?? 0);
}

/** Libère une réservation : aucun crédit n'est consommé. */
export async function releaseCredits(
  supabase: SupabaseClient,
  input: {
    userId: string;
    credits: number;
    tool?: string | null;
    conversationId?: string | null;
    idempotencyKey?: string | null;
    note?: string | null;
  },
): Promise<number> {
  const { data, error } = await supabase.rpc("ibx_ai_credit_release", {
    p_user: input.userId,
    p_credits: Math.max(0, Math.trunc(input.credits)),
    p_tool: input.tool ?? null,
    p_conversation_id: input.conversationId ?? null,
    p_idempotency_key: input.idempotencyKey ?? null,
    p_note: input.note ?? null,
  });

  if (error) mapCreditError(error);
  return Number(data ?? 0);
}


/** Clé de période mensuelle (« 2026-06 ») : sert à l'idempotence des dotations. */
export function currentPeriodKey(now: Date = new Date()): string {
  return `${now.getUTCFullYear()}-${String(now.getUTCMonth() + 1).padStart(2, "0")}`;
}

/** Fin du mois suivant : les crédits de plan ne s'accumulent pas indéfiniment. */
export function endOfNextMonth(now: Date): string {
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 2, 1, 0, 0, 0, 0)).toISOString();
}

/**
 * Attribue la dotation MENSUELLE du plan si elle n'a pas déjà été versée ce mois.
 *
 * Idempotent par construction : la clé `plan:<code>:<AAAA-MM>` est unique, donc
 * deux appels simultanés (ou un rechargement de page) ne créent qu'un seul lot.
 * Aucun renouvellement automatique n'est déclenché par un paiement : la dotation
 * suit simplement le plan actif.
 */
export async function ensureMonthlyGrant(
  supabase: SupabaseClient,
  input: { userId: string; planCode: string; monthlyCredits: number; now?: Date },
): Promise<{ granted: boolean; credits: number }> {
  if (!Number.isFinite(input.monthlyCredits) || input.monthlyCredits <= 0) {
    return { granted: false, credits: 0 };
  }

  const now = input.now ?? new Date();
  const periodKey = currentPeriodKey(now);
  /*
   * ⚠️ CLÉ PAR UTILISATEUR — correction d'un défaut bloquant.
   *
   * La table `ibx_ai_credit_grants` a `idempotency_key TEXT UNIQUE` (global).
   * Avec une clé `plan:<code>:<mois>` (sans l'utilisateur), le PREMIER compte
   * servait la clé et TOUS LES AUTRES recevaient 0 crédit pour le mois : les
   * outils ne s'exécutaient jamais (donc aucune carte produit, aucune image).
   * La clé inclut désormais l'identifiant de l'utilisateur : une dotation par
   * personne et par mois, toujours idempotente.
   */
  const idempotencyKey = `plan:${input.planCode}:${periodKey}:${input.userId}`;

  /*
   * ⚠️ DOUBLON DE DOTATION APRÈS UN ACHAT — corrigé ici.
   *
   * La fonction d'achat (`ibx_ai_purchase_subscription`) verse déjà les crédits
   * du forfait avec sa propre clé (`purchase:<request_key>`), en renseignant
   * `plan_code` et `period_key`. Comme la clé mensuelle est différente, la
   * vérification par clé seule laissait passer un SECOND versement : un achat
   * « Business » créditait 5 000 au lieu de 2 500.
   *
   * On vérifie donc TOUTE allocation déjà versée pour ce plan et cette période,
   * quelle que soit la clé d'origine (achat, dotation mensuelle, geste admin).
   */
  const { data: existing } = await supabase
    .from("ibx_ai_credit_grants")
    .select("id")
    .eq("user_id", input.userId)
    .eq("plan_code", input.planCode)
    .eq("period_key", periodKey)
    .limit(1)
    .maybeSingle();

  if (existing?.id) return { granted: false, credits: 0 };

  await grantCredits(supabase, {
    userId: input.userId,
    credits: input.monthlyCredits,
    origin: "plan",
    idempotencyKey,
    planCode: input.planCode,
    periodKey,
    note: `Dotation mensuelle ${periodKey} (${input.planCode})`,
    expiresAt: endOfNextMonth(now),
  });

  return { granted: true, credits: input.monthlyCredits };
}

/** Incrémente le quota journalier (lève 429 si le plafond du plan est atteint). */
export async function bumpDailyUsage(
  supabase: SupabaseClient,
  input: { userId: string; dailyLimit: number; credits?: number },
): Promise<number> {
  const { data, error } = await supabase.rpc("ibx_ai_bump_daily", {
    p_user: input.userId,
    p_limit: Math.max(0, Math.trunc(input.dailyLimit ?? 0)),
    p_credits: Math.max(0, Math.trunc(input.credits ?? 0)),
  });

  if (error) mapCreditError(error);
  return Number(data ?? 0);
}

/** Solde + historique d'une personne (interface et administration). */
export async function getCreditOverview(
  supabase: SupabaseClient,
  userId: string,
): Promise<{ balance: CreditBalance; grants: CreditGrant[]; entries: CreditEntry[] }> {
  const [balance, grants, entries] = await Promise.all([
    getBalance(supabase, userId),
    listGrants(supabase, userId, 10),
    listEntries(supabase, userId, 25),
  ]);
  return { balance, grants, entries };
}

