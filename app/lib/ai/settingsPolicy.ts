/**
 * IBXpress – IBX AI Core : regles des REGLAGES IA (PUR, testable).
 *
 * Ce module decide ce qu'une administration a le droit d'enregistrer. Deux
 * principes :
 *   1. rien n'est invente : un champ absent conserve sa valeur actuelle ;
 *   2. une valeur douteuse fait echouer la modification ENTIERE (jamais des
 *      reglages a moitie appliques, qui rendraient le diagnostic impossible).
 *
 * Il porte aussi la lecture des variables d'environnement : c'est du calcul pur,
 * donc testable, et cela evite qu'un `process.env` se glisse partout dans le code.
 */

import {
  AI_DEFAULTS,
  AI_ENV,
  AI_PROVIDER_VALUES,
  AI_TASK_VALUES,
  isAiProviderName,
  isAiTaskName,
  type AiProviderName,
} from "./constants";
import type { AiRoutingRule, AiSettings } from "./types";

/** Bornes de securite : au-dela, c'est une saisie erronee, pas un plafond. */
export const AI_BUDGET_POLICY = {
  MIN_USD: 0.01,
  MAX_USD: 100_000,
  MAX_DAILY_REQUESTS: 100_000,
  MAX_MODEL_CHARS: 120,
} as const;

/** Reglages de depart : IA ETEINTE, aucune limite, aucun routage impose. */
export function defaultAiSettings(overrides: Partial<AiSettings> = {}): AiSettings {
  return {
    enabled: AI_DEFAULTS.ENABLED,
    disabledTasks: [],
    enabledProviders: [],
    dailyBudgetUsd: null,
    monthlyBudgetUsd: null,
    userDailyRequestLimit: AI_DEFAULTS.USER_DAILY_REQUEST_LIMIT,
    routing: {},
    ...overrides,
  };
}

function boolFromEnv(value: string | undefined): boolean {
  if (typeof value !== "string") return false;
  return ["1", "true", "yes", "oui", "on"].includes(value.trim().toLowerCase());
}

function positiveNumberOrNull(value: string | undefined): number | null {
  if (typeof value !== "string" || value.trim().length === 0) return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : null;
}

function nonNegativeInteger(value: string | undefined): number {
  if (typeof value !== "string" || value.trim().length === 0) return 0;
  const parsed = Number(value);
  if (!Number.isFinite(parsed) || parsed < 0) return 0;
  return Math.trunc(parsed);
}

/**
 * Reglages de REPLI, lus dans l'environnement du serveur.
 *
 * Ils ne servent QUE si la table `ai_settings` n'existe pas encore (migration 77
 * non executee). Des que la table existe, c'est ELLE qui decide — meme regle que
 * la simulation du portefeuille : desactiver depuis l'administration coupe
 * reellement, la variable ne peut pas rallumer.
 */
export function aiSettingsFromEnv(
  env: Record<string, string | undefined> = {},
): AiSettings {
  return defaultAiSettings({
    enabled: boolFromEnv(env[AI_ENV.ENABLED]),
    dailyBudgetUsd: positiveNumberOrNull(env[AI_ENV.DAILY_BUDGET_USD]),
    monthlyBudgetUsd: positiveNumberOrNull(env[AI_ENV.MONTHLY_BUDGET_USD]),
    userDailyRequestLimit: nonNegativeInteger(env[AI_ENV.USER_DAILY_LIMIT]),
  });
}

export interface AiSettingsValidation {
  ok: boolean;
  errors: string[];
  value: AiSettings | null;
}

function toNumber(value: unknown): number | null {
  if (value === null || value === undefined || value === "") return null;
  const parsed = typeof value === "number" ? value : Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

/** Valide une liste de fonctions IA (un nom inconnu fait echouer l'ecriture). */
function readTaskList(raw: unknown, errors: string[]): string[] {
  if (!Array.isArray(raw)) return [];
  const tasks: string[] = [];
  for (const value of raw) {
    if (typeof value !== "string" || !isAiTaskName(value)) {
      errors.push(`Fonction IA inconnue : « ${String(value)} ».`);
      continue;
    }
    if (!tasks.includes(value)) tasks.push(value);
  }
  return tasks;
}

function readProviderList(raw: unknown, errors: string[]): string[] {
  if (!Array.isArray(raw)) return [];
  const providers: string[] = [];
  for (const value of raw) {
    if (typeof value !== "string" || !isAiProviderName(value) || value === "none") {
      errors.push(`Fournisseur IA inconnu : « ${String(value)} ».`);
      continue;
    }
    if (!providers.includes(value)) providers.push(value);
  }
  return providers;
}

function readBudget(
  raw: unknown,
  label: string,
  current: number | null,
  errors: string[],
): number | null {
  if (raw === undefined) return current;
  if (raw === null || raw === "") return null;
  const parsed = toNumber(raw);
  if (parsed === null) {
    errors.push(`${label} : indiquez un montant en dollars, ou laissez vide pour « sans limite ».`);
    return current;
  }
  if (parsed < AI_BUDGET_POLICY.MIN_USD || parsed > AI_BUDGET_POLICY.MAX_USD) {
    errors.push(
      `${label} : attendu entre ${AI_BUDGET_POLICY.MIN_USD} et `
        + `${AI_BUDGET_POLICY.MAX_USD.toLocaleString("fr-FR")} $, ou vide pour « sans limite ».`,
    );
    return current;
  }
  return parsed;
}

function readRouting(
  raw: unknown,
  current: AiSettings["routing"],
  errors: string[],
): AiSettings["routing"] {
  if (raw === undefined) return current;
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) {
    errors.push("Routage invalide : un objet { fonction: { provider, model } } est attendu.");
    return current;
  }

  const routing: AiSettings["routing"] = {};
  for (const [task, value] of Object.entries(raw as Record<string, unknown>)) {
    // Une entree nulle RETIRE le routage de la fonction (retour au choix automatique).
    if (value === null) continue;
    if (!isAiTaskName(task)) {
      errors.push(`Routage : fonction IA inconnue « ${task} ».`);
      continue;
    }
    if (typeof value !== "object" || value === null) {
      errors.push(`Routage : valeur invalide pour « ${task} ».`);
      continue;
    }
    const rule = value as { provider?: unknown; model?: unknown };
    if (!isAiProviderName(rule.provider) || rule.provider === "none") {
      errors.push(`Routage : fournisseur invalide pour « ${task} ».`);
      continue;
    }
    const model = typeof rule.model === "string" ? rule.model.trim() : "";
    if (model.length > AI_BUDGET_POLICY.MAX_MODEL_CHARS) {
      errors.push(`Routage : nom de modèle trop long pour « ${task} ».`);
      continue;
    }
    routing[task as keyof AiSettings["routing"]] = model
      ? ({ provider: rule.provider, model } as AiRoutingRule)
      : ({ provider: rule.provider } as AiRoutingRule);
  }
  return routing;
}

/**
 * Valide une modification des reglages en partant des valeurs COURANTES.
 * Un champ absent conserve sa valeur : on n'invente jamais un reglage.
 */
export function validateAiSettings(
  patch: Record<string, unknown>,
  current: AiSettings,
): AiSettingsValidation {
  const errors: string[] = [];

  const enabled = typeof patch.enabled === "boolean" ? patch.enabled : current.enabled;

  const disabledTasks =
    patch.disabledTasks === undefined
      ? current.disabledTasks
      : readTaskList(patch.disabledTasks, errors);

  const enabledProviders =
    patch.enabledProviders === undefined
      ? current.enabledProviders
      : readProviderList(patch.enabledProviders, errors);

  const dailyBudgetUsd = readBudget(
    patch.dailyBudgetUsd,
    "Plafond quotidien",
    current.dailyBudgetUsd,
    errors,
  );
  const monthlyBudgetUsd = readBudget(
    patch.monthlyBudgetUsd,
    "Plafond mensuel",
    current.monthlyBudgetUsd,
    errors,
  );

  let userDailyRequestLimit = current.userDailyRequestLimit;
  if (patch.userDailyRequestLimit !== undefined) {
    const parsed = toNumber(patch.userDailyRequestLimit);
    if (parsed === null || !Number.isInteger(parsed) || parsed < 0) {
      errors.push("Quota par personne : indiquez un nombre entier d'appels (0 = sans limite).");
    } else if (parsed > AI_BUDGET_POLICY.MAX_DAILY_REQUESTS) {
      errors.push(
        `Quota par personne : maximum ${AI_BUDGET_POLICY.MAX_DAILY_REQUESTS.toLocaleString("fr-FR")} appels par jour.`,
      );
    } else {
      userDailyRequestLimit = parsed;
    }
  }

  const routing = readRouting(patch.routing, current.routing, errors);

  if (errors.length > 0) return { ok: false, errors, value: null };

  return {
    ok: true,
    errors: [],
    value: {
      enabled,
      disabledTasks,
      enabledProviders,
      dailyBudgetUsd,
      monthlyBudgetUsd,
      userDailyRequestLimit,
      routing,
    },
  };
}

/* ───────────────────────────── Prix des modeles ──────────────────────────── */

export interface AiPricePatch {
  provider: AiProviderName;
  model: string;
  inputPer1kUsd: number | null;
  outputPer1kUsd: number | null;
  perImageUsd: number | null;
  isActive: boolean;
}

export interface AiPriceValidation {
  ok: boolean;
  errors: string[];
  value: AiPricePatch[] | null;
}

function readPriceValue(raw: unknown, label: string, errors: string[]): number | null {
  if (raw === null || raw === undefined || raw === "") return null;
  const parsed = toNumber(raw);
  if (parsed === null || parsed < 0) {
    errors.push(`${label} : indiquez un prix positif en dollars, ou laissez vide si inconnu.`);
    return null;
  }
  if (parsed > AI_BUDGET_POLICY.MAX_USD) {
    errors.push(`${label} : prix invraisemblable (maximum ${AI_BUDGET_POLICY.MAX_USD} $).`);
    return null;
  }
  return parsed;
}

/**
 * Valide une liste de prix transmise par l'administration.
 *
 * Une ligne SANS aucun prix est REFUSEE : elle n'apporterait rien et laisserait
 * croire que le modele est renseigne alors que son cout resterait inconnu. Un
 * prix inconnu se dit par une ligne ABSENTE, pas par des colonnes vides.
 */
export function validatePriceEntries(raw: unknown): AiPriceValidation {
  if (!Array.isArray(raw)) {
    return { ok: false, errors: ["Liste de prix invalide : un tableau est attendu."], value: null };
  }

  const errors: string[] = [];
  const value: AiPricePatch[] = [];

  raw.forEach((entry, index) => {
    const position = `Ligne ${index + 1}`;
    if (typeof entry !== "object" || entry === null) {
      errors.push(`${position} : entrée invalide.`);
      return;
    }
    const row = entry as Record<string, unknown>;

    if (!isAiProviderName(row.provider) || row.provider === "none") {
      errors.push(`${position} : fournisseur inconnu « ${String(row.provider)} ».`);
      return;
    }

    const model = typeof row.model === "string" ? row.model.trim() : "";
    if (model.length === 0 || model.length > AI_BUDGET_POLICY.MAX_MODEL_CHARS) {
      errors.push(
        `${position} : indiquez un nom de modèle (${AI_BUDGET_POLICY.MAX_MODEL_CHARS} caractères maximum).`,
      );
      return;
    }

    const inputPer1kUsd = readPriceValue(
      row.inputPer1kUsd,
      `${position} · prix des jetons d'entrée`,
      errors,
    );
    const outputPer1kUsd = readPriceValue(
      row.outputPer1kUsd,
      `${position} · prix des jetons de sortie`,
      errors,
    );
    const perImageUsd = readPriceValue(row.perImageUsd, `${position} · prix par image`, errors);

    if (inputPer1kUsd === null && outputPer1kUsd === null && perImageUsd === null) {
      errors.push(`${position} : renseignez au moins un prix (entrée, sortie ou image).`);
      return;
    }

    value.push({
      provider: row.provider,
      model,
      inputPer1kUsd,
      outputPer1kUsd,
      perImageUsd,
      isActive: row.isActive !== false,
    });
  });

  if (errors.length > 0) return { ok: false, errors, value: null };
  return { ok: true, errors: [], value };
}


