/**
 * IBXpress – IBX AI Core : acces base aux REGLAGES et aux PRIX (SERVEUR).
 *
 * La table `public.ai_settings` (migration 77) porte une ligne unique : elle
 * commande l'IA (interrupteur, fonctions coupees, fournisseurs autorises,
 * plafonds, routage). La table `public.ai_provider_prices` porte les prix qui
 * permettent d'ESTIMER les couts.
 *
 * ROBUSTESSE : si la migration 77 n'est pas encore executee, la lecture renvoie
 * les valeurs de REPLI lues dans l'environnement, et le drapeau `missingTable`
 * permet a l'interface de dire exactement quoi executer. Rien ne casse.
 */

import { assertDbOk } from "../supabaseServer";
import { isAiProviderName, isAiTaskName, type AiProviderName } from "./constants";
import {
  aiSettingsFromEnv,
  defaultAiSettings,
  validateAiSettings,
  validatePriceEntries,
  type AiSettingsValidation,
} from "./settingsPolicy";
import type {
  AiModelPrice,
  AiRoutingRule,
  AiServiceClient,
  AiSettings,
} from "./types";

/** La table est-elle absente ? (migration 77 non executee) */
export function isMissingAiTable(error: { message?: string; code?: string } | null): boolean {
  if (!error) return false;
  if (error.code === "42P01") return true;
  return /does not exist|n'existe pas|schema cache/i.test(error.message ?? "");
}

export interface AiSettingsState {
  settings: AiSettings;
  /** `true` quand la migration 77 n'est pas encore executee. */
  missingTable: boolean;
  updatedBy: string | null;
  updatedAt: string | null;
}

function readRouting(raw: unknown): AiSettings["routing"] {
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) return {};
  const routing: AiSettings["routing"] = {};

  for (const [task, value] of Object.entries(raw as Record<string, unknown>)) {
    if (!isAiTaskName(task)) continue;
    if (typeof value !== "object" || value === null) continue;
    const rule = value as { provider?: unknown; model?: unknown };
    if (!isAiProviderName(rule.provider)) continue;
    const model =
      typeof rule.model === "string" && rule.model.trim().length > 0 ? rule.model.trim() : undefined;
    routing[task as keyof AiSettings["routing"]] = model
      ? ({ provider: rule.provider, model } as AiRoutingRule)
      : ({ provider: rule.provider } as AiRoutingRule);
  }

  return routing;
}

function stringArray(raw: unknown): string[] {
  return Array.isArray(raw) ? raw.filter((value): value is string => typeof value === "string") : [];
}

function numberOrNull(raw: unknown): number | null {
  if (raw === null || raw === undefined || raw === "") return null;
  const parsed = typeof raw === "number" ? raw : Number(raw);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : null;
}

/** Ligne `ai_settings` -> objet de domaine (valeurs bornees, jamais inventees). */
export function mapAiSettingsRow(row: Record<string, unknown> | null): AiSettings | null {
  if (!row) return null;
  const quota = Number(row.user_daily_request_limit);

  return {
    enabled: row.enabled === true,
    disabledTasks: stringArray(row.disabled_tasks).filter((task) => isAiTaskName(task)),
    enabledProviders: stringArray(row.enabled_providers).filter(
      (provider): provider is AiProviderName => isAiProviderName(provider) && provider !== "none",
    ),
    dailyBudgetUsd: numberOrNull(row.daily_budget_usd),
    monthlyBudgetUsd: numberOrNull(row.monthly_budget_usd),
    userDailyRequestLimit: Number.isFinite(quota) && quota > 0 ? Math.trunc(quota) : 0,
    routing: readRouting(row.routing),
  };
}

/**
 * Lit les reglages. Jamais d'exception pour une table absente ou illisible : on
 * retombe sur l'environnement, pour ne jamais rendre l'IA impilotable en silence.
 */
export async function loadAiSettings(supabase: AiServiceClient): Promise<AiSettingsState> {
  const fallback = aiSettingsFromEnv(process.env as Record<string, string | undefined>);

  const { data, error } = await supabase.from("ai_settings").select("*").eq("id", 1).maybeSingle();

  if (error && isMissingAiTable(error)) {
    return { settings: fallback, missingTable: true, updatedBy: null, updatedAt: null };
  }
  if (error) assertDbOk(error, "ai_settings");

  const row = (data ?? null) as Record<string, unknown> | null;
  const mapped = mapAiSettingsRow(row);

  return {
    settings: mapped ?? defaultAiSettings(),
    missingTable: false,
    updatedBy: typeof row?.updated_by === "string" ? (row.updated_by as string) : null,
    updatedAt: typeof row?.updated_at === "string" ? (row.updated_at as string) : null,
  };
}

/** Modifie les reglages (validation AVANT ecriture ; l'auteur est horodate). */
export async function updateAiSettings(
  supabase: AiServiceClient,
  actorId: string,
  patch: Record<string, unknown>,
): Promise<AiSettingsValidation & { missingTable: boolean }> {
  const current = await loadAiSettings(supabase);

  if (current.missingTable) {
    return {
      ok: false,
      errors: [
        "La table des réglages IA n'existe pas encore : exécutez "
          + "prisma/sql/77_ai_core.sql pour piloter l'IA depuis cette page.",
      ],
      value: null,
      missingTable: true,
    };
  }

  const validation = validateAiSettings(patch, current.settings);
  if (!validation.ok || !validation.value) {
    return { ...validation, missingTable: false };
  }

  const next = validation.value;

  /*
   * UPSERT et non UPDATE : la ligne unique (id=1) doit exister pour que le réglage
   * soit réellement conservé. Avec un simple UPDATE, une ligne absente ne
   * modifiait RIEN tout en renvoyant « ok » — l'interrupteur semblait alors
   * fonctionner, puis revenait tout seul à l'ancien état après rechargement.
   */
  const { error } = await supabase.from("ai_settings").upsert(
    {
      id: 1,
      enabled: next.enabled,
      disabled_tasks: next.disabledTasks,
      enabled_providers: next.enabledProviders,
      daily_budget_usd: next.dailyBudgetUsd,
      monthly_budget_usd: next.monthlyBudgetUsd,
      user_daily_request_limit: next.userDailyRequestLimit,
      routing: next.routing,
      updated_by: actorId,
      updated_at: new Date().toISOString(),
    },
    { onConflict: "id" },
  );

  assertDbOk(error, "ai_settings");

  /*
   * VÉRIFICATION APRÈS ÉCRITURE : on relit la base et on compare.
   *
   * Une écriture sans effet (droits, ligne absente, schéma en cache) ne doit
   * JAMAIS être annoncée comme réussie : sinon l'administration croit avoir coupé
   * l'IA alors qu'elle continue de tourner — le pire des mensonges possibles ici.
   */
  const confirmed = await loadAiSettings(supabase);
  if (confirmed.missingTable || settingsFingerprint(confirmed.settings) !== settingsFingerprint(next)) {
    return {
      ok: false,
      errors: [
        "L'enregistrement n'a pas été confirmé par la base : le réglage n'a pas été conservé. "
          + "Vérifiez que la table ai_settings (ligne id=1) existe et que la clé service_role est utilisée.",
      ],
      value: null,
      missingTable: false,
    };
  }

  return { ok: true, errors: [], value: next, missingTable: false };
}

/**
 * Empreinte comparable de réglages (PURE).
 *
 * Sert à PROUVER qu'une écriture a bien été conservée : deux objets équivalents
 * doivent produire la même empreinte, quel que soit l'ordre des clés JSON renvoyé
 * par la base (d'où le tri explicite — un `JSON.stringify` brut donnerait de
 * fausses alertes sur `routing`).
 */
export function settingsFingerprint(settings: AiSettings): string {
  return JSON.stringify([
    settings.enabled === true,
    [...settings.disabledTasks].sort(),
    [...settings.enabledProviders].sort(),
    settings.dailyBudgetUsd,
    settings.monthlyBudgetUsd,
    settings.userDailyRequestLimit,
    Object.keys(settings.routing)
      .sort()
      .map((task) => {
        const rule = settings.routing[task as keyof AiSettings["routing"]];
        return [task, rule?.provider ?? null, rule?.model ?? null];
      }),
  ]);
}

/* ───────────────────────────── Prix des modeles ──────────────────────────── */

export function mapPriceRow(row: Record<string, unknown>): AiModelPrice {
  const num = (value: unknown): number | null => {
    if (value === null || value === undefined || value === "") return null;
    const parsed = typeof value === "number" ? value : Number(value);
    return Number.isFinite(parsed) && parsed >= 0 ? parsed : null;
  };

  return {
    provider: String(row.provider ?? ""),
    model: String(row.model ?? ""),
    inputPer1kUsd: num(row.input_per_1k_usd),
    outputPer1kUsd: num(row.output_per_1k_usd),
    perImageUsd: num(row.per_image_usd),
    isActive: row.is_active !== false,
  };
}

/**
 * Prix enregistres. Table absente -> tableau vide : le monitoring dira alors
 * « coût inconnu » pour chaque appel, ce qui est la verite.
 */
export async function loadAiPrices(
  supabase: AiServiceClient,
): Promise<{ prices: AiModelPrice[]; missingTable: boolean }> {
  const { data, error } = await supabase
    .from("ai_provider_prices")
    .select("*")
    .order("provider", { ascending: true })
    .order("model", { ascending: true });

  if (error && isMissingAiTable(error)) return { prices: [], missingTable: true };
  if (error) assertDbOk(error, "ai_provider_prices");

  const rows = (data ?? []) as Record<string, unknown>[];
  return { prices: rows.map(mapPriceRow), missingTable: false };
}

/** Enregistre (ou met a jour) les prix transmis par l'administration. */
export async function updateAiPrices(
  supabase: AiServiceClient,
  actorId: string,
  raw: unknown,
): Promise<{ ok: boolean; errors: string[]; missingTable: boolean; prices: AiModelPrice[] }> {
  const current = await loadAiPrices(supabase);
  if (current.missingTable) {
    return {
      ok: false,
      errors: ["La table des prix IA n'existe pas encore : exécutez prisma/sql/77_ai_core.sql."],
      missingTable: true,
      prices: [],
    };
  }

  const validation = validatePriceEntries(raw);
  if (!validation.ok || !validation.value) {
    return { ok: false, errors: validation.errors, missingTable: false, prices: current.prices };
  }

  for (const entry of validation.value) {
    const { error } = await supabase.from("ai_provider_prices").upsert(
      {
        provider: entry.provider,
        model: entry.model,
        input_per_1k_usd: entry.inputPer1kUsd,
        output_per_1k_usd: entry.outputPer1kUsd,
        per_image_usd: entry.perImageUsd,
        is_active: entry.isActive,
        updated_by: actorId,
        updated_at: new Date().toISOString(),
      },
      { onConflict: "provider,model" },
    );
    assertDbOk(error, "ai_provider_prices");
  }

  const next = await loadAiPrices(supabase);
  return { ok: true, errors: [], missingTable: false, prices: next.prices };
}

