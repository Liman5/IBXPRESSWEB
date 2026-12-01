/**
 * IBXpress – IBX AI : ABONNEMENTS (serveur, service role).
 *
 * Règles tenues ici :
 *   * un seul abonnement VIVANT par personne (index unique partiel en base) ;
 *   * un nouvel abonnement referme proprement l'ancien (jamais de suppression) ;
 *   * chaque changement de plan/statut laisse une ligne dans
 *     `ibx_ai_subscription_events` (historique conservé après résiliation) ;
 *   * AUCUN paiement, AUCUN crédit, AUCUN renouvellement automatique : la
 *     période est fixée à la main (ou sans échéance pour le plan gratuit).
 *
 * L'identité et les permissions sont vérifiées par les routes AVANT d'appeler
 * ces fonctions (`requireUser` / `getAdminContext`) : ce module ne lit jamais
 * un identifiant fourni par le client.
 */

import type { SupabaseClient } from "@supabase/supabase-js";

import { HttpError } from "../../http";
import { effectiveStatus, resolveAccess } from "./entitlements";
import { getDefaultFreePlan, getPlanByCode, getPlanById } from "./plansService";
import {
  IBX_AI_LIVE_STATUSES,
  type IbxAiAccessState,
  type IbxAiPlan,
  type IbxAiSubscription,
  type IbxAiSubscriptionSource,
  type IbxAiSubscriptionStatus,
} from "./types";

type DbRow = Record<string, unknown>;

function text(value: unknown): string | null {
  return typeof value === "string" && value.trim().length > 0 ? value.trim() : null;
}

function isoOrNull(value: unknown): string | null {
  const raw = text(value);
  if (!raw) return null;
  const stamp = Date.parse(raw);
  return Number.isFinite(stamp) ? new Date(stamp).toISOString() : null;
}

export function mapSubscriptionRow(row: DbRow): IbxAiSubscription {
  return {
    id: String(row.id),
    userId: String(row.user_id),
    planId: String(row.plan_id),
    status: String(row.status ?? "active") as IbxAiSubscriptionStatus,
    startedAt: isoOrNull(row.started_at),
    currentPeriodEnd: isoOrNull(row.current_period_end),
    nextRenewalAt: isoOrNull(row.next_renewal_at),
    graceUntil: isoOrNull(row.grace_until),
    cancelledAt: isoOrNull(row.cancelled_at),
    endedAt: isoOrNull(row.ended_at),
    source: String(row.source ?? "auto_free") as IbxAiSubscriptionSource,
    activatedBy: text(row.activated_by),
    notes: text(row.notes),
    createdAt: isoOrNull(row.created_at),
    updatedAt: isoOrNull(row.updated_at),
  };
}

/** Abonnement VIVANT (active / past_due / paused) d'une personne, ou null. */
export async function getLiveSubscription(
  supabase: SupabaseClient,
  userId: string,
): Promise<IbxAiSubscription | null> {
  const { data, error } = await supabase
    .from("ibx_ai_subscriptions")
    .select("*")
    .eq("user_id", userId)
    .in("status", IBX_AI_LIVE_STATUSES as readonly string[])
    .maybeSingle();

  if (error) throw new HttpError(500, `Abonnement IBX AI illisible : ${error.message}`);
  return data ? mapSubscriptionRow(data as DbRow) : null;
}

/** Historique (lecture) — jamais modifié par une résiliation. */
export async function listSubscriptionEvents(
  supabase: SupabaseClient,
  userId: string,
  limit = 20,
): Promise<Array<Record<string, unknown>>> {
  const { data, error } = await supabase
    .from("ibx_ai_subscription_events")
    .select("id, created_at, event, from_plan_id, to_plan_id, from_status, to_status, reason")
    .eq("user_id", userId)
    .order("created_at", { ascending: false })
    .limit(Math.min(Math.max(limit, 1), 100));

  if (error) throw new HttpError(500, `Historique IBX AI illisible : ${error.message}`);
  return (data ?? []) as Array<Record<string, unknown>>;
}

/** Journalise un changement (best-effort : une erreur de journal ne casse rien). */
async function recordEvent(
  supabase: SupabaseClient,
  input: {
    subscriptionId: string;
    userId: string;
    event: string;
    fromPlanId?: string | null;
    toPlanId?: string | null;
    fromStatus?: string | null;
    toStatus?: string | null;
    actorId?: string | null;
    reason?: string | null;
  },
): Promise<void> {
  const { error } = await supabase.from("ibx_ai_subscription_events").insert({
    subscription_id: input.subscriptionId,
    user_id: input.userId,
    event: input.event,
    from_plan_id: input.fromPlanId ?? null,
    to_plan_id: input.toPlanId ?? null,
    from_status: input.fromStatus ?? null,
    to_status: input.toStatus ?? null,
    actor_id: input.actorId ?? null,
    reason: (input.reason ?? "").slice(0, 300) || null,
  });
  if (error) {
    /* L'historique est important mais ne doit jamais annuler l'action faite. */
    console.warn("[ibx-ai] historique d'abonnement non journalisé :", error.message);
  }
}

/* ───────────────────── Attribution & changement de plan ──────────────────── */

export interface AssignPlanInput {
  userId: string;
  /** Plan visé (code OU identifiant) : jamais un objet fourni par le client. */
  planCode?: string | null;
  planId?: string | null;
  source: IbxAiSubscriptionSource;
  /** Administrateur auteur (null = automatique, ex. plan gratuit). */
  adminId?: string | null;
  /** Durée de la période en jours (null = sans échéance, cas du plan gratuit). */
  periodDays?: number | null;
  reason?: string | null;
  notes?: string | null;
}

async function resolveTargetPlan(
  supabase: SupabaseClient,
  input: AssignPlanInput,
): Promise<IbxAiPlan> {
  const plan = input.planId
    ? await getPlanById(supabase, input.planId)
    : input.planCode
      ? await getPlanByCode(supabase, input.planCode)
      : null;

  if (!plan) throw new HttpError(404, "Plan IBX AI introuvable.");
  if (plan.isActive !== true) {
    throw new HttpError(409, "Ce plan est désactivé : activez-le avant de l'attribuer.");
  }
  return plan;
}

/**
 * Attribue (ou change) le plan d'une personne.
 *
 * * S'il existe déjà un abonnement vivant SUR LE MÊME PLAN : on prolonge
 *   (événement `renewed`), aucun doublon n'est créé.
 * * Sinon l'ancien est refermé (`expired`) AVANT l'insertion du nouveau
 *   (l'index unique n'autorise qu'un abonnement vivant), avec un événement
 *   `plan_changed` (ou `created` s'il n'y en avait aucun).
 */
export async function assignPlan(
  supabase: SupabaseClient,
  input: AssignPlanInput,
): Promise<IbxAiSubscription> {
  const plan = await resolveTargetPlan(supabase, input);
  const live = await getLiveSubscription(supabase, input.userId);

  const periodDays =
    input.periodDays === null || input.periodDays === undefined
      ? null
      : Math.min(Math.max(Math.trunc(input.periodDays), 1), 3660);

  const startedAt = new Date();
  const periodEnd =
    periodDays === null
      ? null
      : new Date(startedAt.getTime() + periodDays * 24 * 60 * 60 * 1000).toISOString();
  const graceUntil =
    periodEnd === null || plan.graceDays <= 0
      ? null
      : new Date(
          Date.parse(periodEnd) + plan.graceDays * 24 * 60 * 60 * 1000,
        ).toISOString();

  /* Même plan déjà vivant : on prolonge la période au lieu d'empiler. */
  if (live && live.planId === plan.id && live.status !== "paused") {
    const { data, error } = await supabase
      .from("ibx_ai_subscriptions")
      .update({
        status: "active",
        current_period_end: periodEnd,
        next_renewal_at: periodEnd,
        grace_until: graceUntil,
        notes: input.notes ?? live.notes,
        activated_by: input.adminId ?? live.activatedBy,
      })
      .eq("id", live.id)
      .select("*")
      .maybeSingle();

    if (error) throw new HttpError(500, `Prolongation impossible : ${error.message}`);
    if (!data) throw new HttpError(404, "Abonnement introuvable.");

    await recordEvent(supabase, {
      subscriptionId: live.id,
      userId: input.userId,
      event: "renewed",
      toPlanId: plan.id,
      fromStatus: live.status,
      toStatus: "active",
      actorId: input.adminId ?? null,
      reason: input.reason ?? null,
    });

    return mapSubscriptionRow(data as DbRow);
  }

  /* L'ancien abonnement est refermé AVANT toute insertion. */
  if (live) {
    const { error: closeError } = await supabase
      .from("ibx_ai_subscriptions")
      .update({ status: "expired", ended_at: startedAt.toISOString() })
      .eq("id", live.id);

    if (closeError) {
      throw new HttpError(500, `Clôture de l'abonnement impossible : ${closeError.message}`);
    }
  }

  const { data, error } = await supabase
    .from("ibx_ai_subscriptions")
    .insert({
      user_id: input.userId,
      plan_id: plan.id,
      status: "active",
      started_at: startedAt.toISOString(),
      current_period_end: periodEnd,
      next_renewal_at: periodEnd,
      grace_until: graceUntil,
      source: input.source,
      activated_by: input.adminId ?? null,
      notes: input.notes ?? null,
    })
    .select("*")
    .maybeSingle();

  if (error) {
    /* 23505 : un abonnement vivant subsiste (course entre deux requêtes). */
    if (String(error.code ?? "") === "23505") {
      throw new HttpError(
        409,
        "Un abonnement est déjà actif pour ce compte : rechargez la page puis réessayez.",
      );
    }
    throw new HttpError(500, `Attribution du plan impossible : ${error.message}`);
  }
  if (!data) throw new HttpError(500, "Attribution du plan impossible.");

  const created = mapSubscriptionRow(data as DbRow);

  await recordEvent(supabase, {
    subscriptionId: created.id,
    userId: input.userId,
    event: live ? "plan_changed" : "created",
    fromPlanId: live?.planId ?? null,
    toPlanId: plan.id,
    fromStatus: live?.status ?? null,
    toStatus: "active",
    actorId: input.adminId ?? null,
    reason: input.reason ?? null,
  });

  return created;
}


/* ─────────────────── Plan gratuit automatique & état d'accès ─────────────── */

/**
 * Garantit qu'une personne possède un abonnement.
 *
 * Règle retenue : le plan GRATUIT par défaut n'est attribué automatiquement
 * qu'à un compte qui n'a JAMAIS eu d'abonnement IBX AI. Si un abonnement a
 * existé puis a été résilié/expiré, aucun accès n'est recréé : la décision de
 * l'administration (ou l'échéance) est respectée, et seule une nouvelle
 * attribution explicite rouvre l'accès.
 */
export async function ensureSubscription(
  supabase: SupabaseClient,
  userId: string,
): Promise<{ subscription: IbxAiSubscription | null; created: boolean }> {
  const live = await getLiveSubscription(supabase, userId);
  if (live) return { subscription: live, created: false };

  /* Un historique existe déjà (résilié / expiré) : on ne recrée rien. */
  const { data: known, error: knownError } = await supabase
    .from("ibx_ai_subscriptions")
    .select("id")
    .eq("user_id", userId)
    .limit(1);

  if (knownError) {
    throw new HttpError(500, `Abonnement IBX AI illisible : ${knownError.message}`);
  }
  if ((known ?? []).length > 0) return { subscription: null, created: false };

  const freePlan = await getDefaultFreePlan(supabase);
  if (!freePlan) return { subscription: null, created: false };

  const subscription = await assignPlan(supabase, {
    userId,
    planCode: freePlan.code,
    source: "auto_free",
    adminId: null,
    periodDays: null,
    reason: "Plan gratuit automatique",
  });

  return { subscription, created: true };
}

/**
 * État d'accès complet d'une personne (plan + statut effectif + droits).
 *
 * C'est LA fonction que les futures routes IBX AI devront appeler pour savoir
 * si une fonctionnalité est autorisée — jamais une valeur venue du navigateur.
 */
export async function resolveUserAccess(
  supabase: SupabaseClient,
  userId: string,
): Promise<IbxAiAccessState> {
  const { subscription } = await ensureSubscription(supabase, userId);

  const plan = subscription
    ? await getPlanById(supabase, subscription.planId)
    : await getDefaultFreePlan(supabase);

  return resolveAccess(plan, subscription);
}

/* ─────────────────────── Suspension / résiliation ────────────────────────── */

const EVENT_FOR_STATUS: Record<string, string> = {
  active: "resumed",
  past_due: "status_changed",
  paused: "suspended",
  cancelled: "cancelled",
  expired: "expired",
};

/**
 * Change le STATUT de l'abonnement vivant (administration uniquement).
 * Une résiliation conserve la ligne : seul le statut change, l'historique reste.
 */
export async function setSubscriptionStatus(
  supabase: SupabaseClient,
  input: {
    userId: string;
    status: IbxAiSubscriptionStatus;
    adminId: string | null;
    reason?: string | null;
  },
): Promise<IbxAiSubscription> {
  const live = await getLiveSubscription(supabase, input.userId);
  if (!live) throw new HttpError(404, "Aucun abonnement IBX AI actif pour ce compte.");

  const nowIso = new Date().toISOString();
  const patch: Record<string, unknown> = { status: input.status };

  if (input.status === "cancelled") {
    patch.cancelled_at = nowIso;
    patch.ended_at = nowIso;
  }
  if (input.status === "expired") {
    patch.ended_at = nowIso;
  }

  const { data, error } = await supabase
    .from("ibx_ai_subscriptions")
    .update(patch)
    .eq("id", live.id)
    .select("*")
    .maybeSingle();

  if (error) throw new HttpError(500, `Changement de statut impossible : ${error.message}`);
  if (!data) throw new HttpError(404, "Abonnement introuvable.");

  await recordEvent(supabase, {
    subscriptionId: live.id,
    userId: input.userId,
    event: EVENT_FOR_STATUS[input.status] ?? "status_changed",
    fromPlanId: live.planId,
    toPlanId: live.planId,
    fromStatus: live.status,
    toStatus: input.status,
    actorId: input.adminId,
    reason: input.reason ?? null,
  });

  return mapSubscriptionRow(data as DbRow);
}


/* ─────────────────────────── Lectures admin ──────────────────────────────── */

export interface AdminSubscriptionRow {
  subscription: IbxAiSubscription;
  planCode: string | null;
  planName: string | null;
  userEmail: string | null;
  userFullName: string | null;
}

/** Abonnements récents, enrichis du plan et du compte (administration). */
export async function listSubscriptions(
  supabase: SupabaseClient,
  options: { limit?: number } = {},
): Promise<AdminSubscriptionRow[]> {
  const limit = Math.min(Math.max(Math.trunc(options.limit ?? 100), 1), 300);

  const { data, error } = await supabase
    .from("ibx_ai_subscriptions")
    .select("*")
    .order("created_at", { ascending: false })
    .limit(limit);

  if (error) throw new HttpError(500, `Abonnements IBX AI illisibles : ${error.message}`);

  const rows = ((data ?? []) as DbRow[]).map(mapSubscriptionRow);
  if (rows.length === 0) return [];

  const planIds = [...new Set(rows.map((row) => row.planId))];
  const userIds = [...new Set(rows.map((row) => row.userId))];

  const [plansRes, usersRes] = await Promise.all([
    supabase.from("ibx_ai_plans").select("id, code, name").in("id", planIds),
    supabase.from("profiles").select("id, email, full_name").in("id", userIds),
  ]);

  const planById = new Map<string, DbRow>(
    ((plansRes.data ?? []) as DbRow[]).map((row) => [String(row.id), row]),
  );
  const userById = new Map<string, DbRow>(
    ((usersRes.data ?? []) as DbRow[]).map((row) => [String(row.id), row]),
  );

  return rows.map((row) => {
    const planRow = planById.get(row.planId) ?? null;
    const userRow = userById.get(row.userId) ?? null;
    return {
      subscription: row,
      planCode: planRow ? String(planRow.code ?? "") : null,
      planName: planRow ? String(planRow.name ?? "") : null,
      userEmail: userRow ? text(userRow.email) : null,
      userFullName: userRow ? text(userRow.full_name) : null,
    };
  });
}

/** Recherche de comptes (administration) : e-mail ou nom, résultat borné. */
export async function searchUserAccounts(
  supabase: SupabaseClient,
  query: string,
  limit = 8,
): Promise<Array<{ id: string; email: string | null; fullName: string | null }>> {
  const needle = String(query ?? "").trim();
  if (needle.length < 2) return [];

  /* On retire les caractères qui cassent la syntaxe du filtre Supabase. */
  const safe = needle.replace(/[%,()]/g, " ").trim();
  if (safe.length < 2) return [];

  const { data, error } = await supabase
    .from("profiles")
    .select("id, email, full_name")
    .or(`email.ilike.%${safe}%,full_name.ilike.%${safe}%`)
    .limit(Math.min(Math.max(limit, 1), 20));

  if (error) throw new HttpError(500, `Recherche de comptes impossible : ${error.message}`);

  return ((data ?? []) as DbRow[]).map((row) => ({
    id: String(row.id),
    email: text(row.email),
    fullName: text(row.full_name),
  }));
}

