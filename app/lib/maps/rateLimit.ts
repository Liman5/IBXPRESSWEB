/**
 * IBXpress – Cartes : limiteur de débit PARTAGÉ.
 *
 * Deux fenêtres : la MINUTE (rafales) et le JOUR (quota). Vercel étant
 * serverless, un compteur mémoire serait faux : on incrémente en base via la
 * fonction `map_usage_take` (atomique, migration 108).
 *
 * Si la fonction n'existe pas encore, on n'empêche RIEN (fail-open) mais on le
 * journalise : mieux vaut un service qui répond qu'un service muet à cause
 * d'une migration oubliée.
 */

import { createServiceClient, isSupabaseServerConfigured } from "../supabaseServer";
import { getMapsConfig } from "./config";

export type MapQuotaKind = "directions" | "geocode" | "autocomplete";

export interface QuotaDecision {
  allowed: boolean;
  /** Fenêtre qui a refusé, `null` si autorisé. */
  scope: "minute" | "day" | null;
  usedMinute: number;
  usedDay: number;
  limitMinute: number;
  limitDay: number;
  /** Secondes à attendre avant de réessayer. */
  retryAfterSeconds: number;
}

function minuteKey(kind: MapQuotaKind, now: Date): string {
  const iso = now.toISOString().slice(0, 16); // YYYY-MM-DDTHH:mm
  return `${kind}:minute:${iso}`;
}

function dayKey(kind: MapQuotaKind, now: Date): string {
  return `${kind}:day:${now.toISOString().slice(0, 10)}`;
}

function limitsFor(kind: MapQuotaKind): { perMinute: number; perDay: number } {
  const config = getMapsConfig();
  if (kind === "directions") {
    return { perMinute: config.ors.directionsPerMinute, perDay: config.ors.directionsPerDay };
  }
  return { perMinute: config.ors.geocodePerMinute, perDay: config.ors.geocodePerDay };
}

/** Secondes restantes dans la minute / la journée en cours. */
function secondsUntilNextMinute(now: Date): number {
  return Math.max(1, 60 - now.getUTCSeconds());
}

function secondsUntilTomorrow(now: Date): number {
  const next = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + 1));
  return Math.max(1, Math.round((next.getTime() - now.getTime()) / 1000));
}

async function take(scope: string, limit: number): Promise<{ allowed: boolean; used: number } | null> {
  if (!isSupabaseServerConfigured()) return null;
  try {
    const supabase = createServiceClient();
    const { data, error } = await supabase.rpc("map_usage_take", { p_scope: scope, p_limit: limit });
    if (error) return null;

    const row = (Array.isArray(data) ? data[0] : data) as { allowed?: boolean; used?: number } | null;
    if (!row) return null;

    return { allowed: Boolean(row.allowed), used: Number(row.used ?? 0) };
  } catch {
    return null;
  }
}

/**
 * Réserve UNE unité de quota. `allowed=false` → l'appelant ne doit PAS appeler
 * le fournisseur (protection du quota, message clair à l'utilisateur).
 */
export async function reserveQuota(kind: MapQuotaKind, now: Date = new Date()): Promise<QuotaDecision> {
  const { perMinute, perDay } = limitsFor(kind);

  const minute = await take(minuteKey(kind, now), perMinute);
  const day = await take(dayKey(kind, now), perDay);

  /* Migration absente : fail-open journalisé (jamais un service muet). */
  if (minute === null && day === null) {
    console.warn("[maps] compteur de quota indisponible (migration 108 ?) — appel non limité");
    return {
      allowed: true,
      scope: null,
      usedMinute: 0,
      usedDay: 0,
      limitMinute: perMinute,
      limitDay: perDay,
      retryAfterSeconds: 0,
    };
  }

  const usedMinute = minute?.used ?? 0;
  const usedDay = day?.used ?? 0;

  if (day && !day.allowed) {
    return {
      allowed: false,
      scope: "day",
      usedMinute,
      usedDay,
      limitMinute: perMinute,
      limitDay: perDay,
      retryAfterSeconds: secondsUntilTomorrow(now),
    };
  }

  if (minute && !minute.allowed) {
    return {
      allowed: false,
      scope: "minute",
      usedMinute,
      usedDay,
      limitMinute: perMinute,
      limitDay: perDay,
      retryAfterSeconds: secondsUntilNextMinute(now),
    };
  }

  /* Journal de consommation (permet de suivre le quota dans les logs Vercel). */
  if (usedMinute % 10 === 0 || usedMinute === perMinute) {
    console.log(`[maps] quota ${kind} minute=${usedMinute}/${perMinute} jour=${usedDay}/${perDay}`);
  }

  return {
    allowed: true,
    scope: null,
    usedMinute,
    usedDay,
    limitMinute: perMinute,
    limitDay: perDay,
    retryAfterSeconds: 0,
  };
}

/** Lecture SEULE du compteur (diagnostic / administration) : n'incrémente rien. */
export async function readQuotaUsage(now: Date = new Date()): Promise<Record<string, { used: number; limit: number }>> {
  const out: Record<string, { used: number; limit: number }> = {};
  const kinds: MapQuotaKind[] = ["directions", "geocode"];

  if (!isSupabaseServerConfigured()) return out;

  let supabase;
  try {
    supabase = createServiceClient();
  } catch {
    return out;
  }

  const scopes = kinds.flatMap((kind) => [minuteKey(kind, now), dayKey(kind, now)]);
  const res = await supabase.from("map_api_usage").select("scope, used").in("scope", scopes);
  if (res.error) return out;

  const used = new Map<string, number>();
  for (const row of (res.data ?? []) as { scope: string; used: number }[]) {
    used.set(String(row.scope), Number(row.used ?? 0));
  }

  for (const kind of kinds) {
    const { perMinute, perDay } = limitsFor(kind);
    out[`${kind}_minute`] = { used: used.get(minuteKey(kind, now)) ?? 0, limit: perMinute };
    out[`${kind}_jour`] = { used: used.get(dayKey(kind, now)) ?? 0, limit: perDay };
  }

  return out;
}
