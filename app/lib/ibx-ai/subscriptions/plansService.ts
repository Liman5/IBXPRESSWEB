/**
 * IBXpress – IBX AI : catalogue des PLANS (serveur, service role).
 *
 * Les plans vivent en base (`public.ibx_ai_plans`, migration 118) : AUCUN prix
 * ni quota n'est codé en dur dans l'interface. Les valeurs livrées par la
 * migration sont PROVISOIRES et se modifient ici, via l'administration.
 *
 * Ce module ne délivre aucun droit par lui-même : il lit et écrit le catalogue.
 * L'évaluation des droits se fait dans `entitlements.ts` (+ `subscriptionService`).
 */

import type { SupabaseClient } from "@supabase/supabase-js";

import { HttpError } from "../../http";
import { normalizeEntitlements } from "./entitlements";
import type { IbxAiPlan } from "./types";

type DbRow = Record<string, unknown>;

function text(value: unknown): string | null {
  return typeof value === "string" && value.trim().length > 0 ? value.trim() : null;
}

function int(value: unknown): number | null {
  const parsed = typeof value === "number" ? value : Number.NaN;
  return Number.isFinite(parsed) ? Math.trunc(parsed) : null;
}

/** Ligne SQL → plan exposé à l'interface. */
export function mapPlanRow(row: DbRow): IbxAiPlan {
  return {
    id: String(row.id),
    code: String(row.code ?? ""),
    name: String(row.name ?? ""),
    description: text(row.description),
    priceXofMonth: int(row.price_xof_month),
    priceXofYear: int(row.price_xof_year),
    monthlyCredits: int(row.monthly_credits) ?? 0,
    dailyRequestLimit: int(row.daily_request_limit) ?? 0,
    graceDays: int(row.grace_days) ?? 0,
    durationDays: int(row.duration_days) ?? 30,
    features: normalizeEntitlements(row.features),
    displayOrder: int(row.display_order) ?? 0,
    isActive: row.is_active === true,
    isDefaultFree: row.is_default_free === true,
    createdAt: text(row.created_at),
    updatedAt: text(row.updated_at),
  };
}

/** Tous les plans, du moins cher au plus cher (ordre d'affichage éditable). */
export async function listPlans(
  supabase: SupabaseClient,
  options: { activeOnly?: boolean } = {},
): Promise<IbxAiPlan[]> {
  let query = supabase
    .from("ibx_ai_plans")
    .select("*")
    .order("display_order", { ascending: true })
    .order("price_xof_month", { ascending: true });

  if (options.activeOnly === true) query = query.eq("is_active", true);

  const { data, error } = await query;
  if (error) throw new HttpError(500, `Plans IBX AI illisibles : ${error.message}`);

  return ((data ?? []) as DbRow[]).map(mapPlanRow);
}

export async function getPlanById(
  supabase: SupabaseClient,
  id: string,
): Promise<IbxAiPlan | null> {
  const { data, error } = await supabase
    .from("ibx_ai_plans")
    .select("*")
    .eq("id", id)
    .maybeSingle();

  if (error) throw new HttpError(500, `Plan IBX AI illisible : ${error.message}`);
  return data ? mapPlanRow(data as DbRow) : null;
}

export async function getPlanByCode(
  supabase: SupabaseClient,
  code: string,
): Promise<IbxAiPlan | null> {
  const { data, error } = await supabase
    .from("ibx_ai_plans")
    .select("*")
    .eq("code", String(code ?? "").trim().toLowerCase())
    .maybeSingle();

  if (error) throw new HttpError(500, `Plan IBX AI illisible : ${error.message}`);
  return data ? mapPlanRow(data as DbRow) : null;
}

/** Plan offert automatiquement aux nouveaux comptes (au plus un en base). */
export async function getDefaultFreePlan(supabase: SupabaseClient): Promise<IbxAiPlan | null> {
  const { data, error } = await supabase
    .from("ibx_ai_plans")
    .select("*")
    .eq("is_default_free", true)
    .eq("is_active", true)
    .maybeSingle();

  if (error) throw new HttpError(500, `Plan gratuit illisible : ${error.message}`);
  return data ? mapPlanRow(data as DbRow) : null;
}

/* ───────────────────────────── Validation ───────────────────────────────── */

export interface PlanInput {
  id: string | null;
  code: string;
  name: string;
  description: string | null;
  priceXofMonth: number | null;
  priceXofYear: number | null;
  monthlyCredits: number;
  dailyRequestLimit: number;
  graceDays: number;
  durationDays: number;
  features: Record<string, boolean>;
  displayOrder: number;
  isActive: boolean;
  isDefaultFree: boolean;
}

export interface PlanValidation {
  ok: boolean;
  errors: string[];
  value: PlanInput | null;
}

function readIntInRange(
  raw: unknown,
  field: string,
  min: number,
  max: number,
  errors: string[],
  fallback: number | null,
): number | null {
  if (raw === null || raw === undefined || raw === "") return fallback;
  const parsed = Number(raw);
  if (!Number.isFinite(parsed) || Math.trunc(parsed) !== parsed) {
    errors.push(`${field} doit être un nombre entier.`);
    return fallback;
  }
  if (parsed < min || parsed > max) {
    errors.push(`${field} doit être compris entre ${min} et ${max}.`);
    return fallback;
  }
  return parsed;
}

/**
 * Valide une saisie d'administration. Tout est vérifié AVANT écriture : une
 * valeur invalide fait échouer l'enregistrement entier (jamais de plan à moitié
 * écrit).
 */
export function validatePlanInput(payload: unknown): PlanValidation {
  const body = (payload ?? {}) as Record<string, unknown>;
  const errors: string[] = [];

  const code = String(body.code ?? "").trim().toLowerCase();
  if (!/^[a-z0-9_-]{2,32}$/.test(code)) {
    errors.push("Code invalide : 2 à 32 caractères (a-z, 0-9, - et _).");
  }

  const name = String(body.name ?? "").trim();
  if (name.length < 2 || name.length > 80) {
    errors.push("Le nom doit contenir entre 2 et 80 caractères.");
  }

  const rawDescription = body.description;
  const description =
    rawDescription === null || rawDescription === undefined
      ? null
      : String(rawDescription).trim().slice(0, 300) || null;

  const priceXofMonth = readIntInRange(
    body.priceXofMonth,
    "Le prix mensuel",
    0,
    10_000_000,
    errors,
    0,
  );
  const priceXofYear = readIntInRange(
    body.priceXofYear,
    "Le prix annuel",
    0,
    10_000_000,
    errors,
    0,
  );
  const monthlyCredits = readIntInRange(
    body.monthlyCredits,
    "Les crédits mensuels",
    0,
    1_000_000,
    errors,
    0,
  );
  const dailyRequestLimit = readIntInRange(
    body.dailyRequestLimit,
    "La limite journalière",
    0,
    10_000,
    errors,
    0,
  );
  const graceDays = readIntInRange(body.graceDays, "La période de grâce", 0, 90, errors, 0);
  const durationDays = readIntInRange(body.durationDays, "La durée de validité", 0, 3660, errors, 30);
  const displayOrder = readIntInRange(body.displayOrder, "L'ordre d'affichage", 0, 1000, errors, 0);

  const value: PlanInput = {
    id: text(body.id),
    code,
    name,
    description,
    priceXofMonth,
    priceXofYear,
    monthlyCredits: monthlyCredits ?? 0,
    dailyRequestLimit: dailyRequestLimit ?? 0,
    graceDays: graceDays ?? 0,
    durationDays: durationDays ?? 30,
    features: normalizeEntitlements(body.features),
    displayOrder: displayOrder ?? 0,
    isActive: body.isActive !== false,
    isDefaultFree: body.isDefaultFree === true,
  };

  return { ok: errors.length === 0, errors, value: errors.length === 0 ? value : null };
}

/** Crée ou met à jour un plan (jamais de suppression : l'historique reste lisible). */
export async function savePlan(
  supabase: SupabaseClient,
  input: PlanInput,
): Promise<IbxAiPlan> {
  const patch = {
    code: input.code,
    name: input.name,
    description: input.description,
    price_xof_month: input.priceXofMonth,
    price_xof_year: input.priceXofYear,
    monthly_credits: input.monthlyCredits,
    daily_request_limit: input.dailyRequestLimit,
    grace_days: input.graceDays,
    duration_days: input.durationDays,
    features: input.features,
    display_order: input.displayOrder,
    is_active: input.isActive,
    is_default_free: input.isDefaultFree,
  };

  const query = input.id
    ? supabase.from("ibx_ai_plans").update(patch).eq("id", input.id).select("*").maybeSingle()
    : supabase.from("ibx_ai_plans").insert(patch).select("*").maybeSingle();

  const { data, error } = await query;

  if (error) {
    /* 23505 : code déjà pris, ou second plan « gratuit par défaut ». */
    if (String(error.code ?? "") === "23505") {
      throw new HttpError(
        409,
        /default_free/.test(error.message)
          ? "Un autre plan est déjà le plan gratuit par défaut : décochez-le d'abord."
          : "Ce code de plan existe déjà.",
      );
    }
    throw new HttpError(500, `Enregistrement du plan impossible : ${error.message}`);
  }
  if (!data) throw new HttpError(404, "Plan introuvable.");

  return mapPlanRow(data as DbRow);
}

/** Active ou désactive un plan (sans le supprimer). */
export async function setPlanActive(
  supabase: SupabaseClient,
  planId: string,
  isActive: boolean,
): Promise<IbxAiPlan> {
  const { data, error } = await supabase
    .from("ibx_ai_plans")
    .update({ is_active: isActive })
    .eq("id", planId)
    .select("*")
    .maybeSingle();

  if (error) throw new HttpError(500, `Mise à jour du plan impossible : ${error.message}`);
  if (!data) throw new HttpError(404, "Plan introuvable.");
  return mapPlanRow(data as DbRow);
}

