/**
 * IBXpress – IBX AI : RÉGLAGES SERVEUR ET COUPURE D'URGENCE.
 *
 * Les réglages vivent en base (`ibx_ai_settings`, migration 121) : couper IBX AI
 * ne demande AUCUN redéploiement. Ils sont relus au plus toutes les 30 secondes.
 *
 * Règle : la valeur de la base ne peut que RESTREINDRE. Le drapeau
 * d'environnement (`IBX_AI_WORKSPACE_ENABLED`) reste prioritaire pour couper
 * globalement depuis l'hébergeur.
 *
 * Aucun de ces réglages n'est décidé par le navigateur : chaque route appelle
 * `assertIbxAiOperational` avec son client serveur.
 */

import type { SupabaseClient } from "@supabase/supabase-js";

import { HttpError } from "../http";
import { assertIbxAiEnabled } from "./flags";
import { isMissingTable } from "./credits/creditsService";

export interface IbxAiSettings {
  isEnabled: boolean;
  visionEnabled: boolean;
  writeEnabled: boolean;
  imageEnabled: boolean;
  dailyBudgetUsd: number | null;
  note: string | null;
  updatedAt: string | null;
  /** Migration 121 absente : on retombe sur les drapeaux d'environnement. */
  installed: boolean;
}

const CACHE_TTL_MS = 30_000;

let cached: { value: IbxAiSettings; at: number } | null = null;

export function resetSettingsCache(): void {
  cached = null;
}

function fromEnv(): IbxAiSettings {
  return {
    isEnabled: true,
    visionEnabled: true,
    writeEnabled: true,
    imageEnabled: false,
    dailyBudgetUsd: null,
    note: null,
    updatedAt: null,
    installed: false,
  };
}

/** Réglages courants (cache 30 s ; repli intégral si la table n'existe pas). */
export async function loadIbxAiSettings(supabase: SupabaseClient): Promise<IbxAiSettings> {
  if (cached && Date.now() - cached.at < CACHE_TTL_MS) return cached.value;

  const { data, error } = await supabase
    .from("ibx_ai_settings")
    .select(
      "is_enabled, vision_enabled, write_enabled, image_enabled, daily_budget_usd, note, updated_at",
    )
    .eq("id", 1)
    .maybeSingle();

  if (error) {
    if (isMissingTable(error)) {
      const fallback = fromEnv();
      cached = { value: fallback, at: Date.now() };
      return fallback;
    }
    throw new HttpError(500, `Réglages IBX AI illisibles : ${error.message}`);
  }

  const value: IbxAiSettings = data
    ? {
        isEnabled: (data as { is_enabled: boolean }).is_enabled !== false,
        visionEnabled: (data as { vision_enabled: boolean }).vision_enabled !== false,
        writeEnabled: (data as { write_enabled: boolean }).write_enabled !== false,
        imageEnabled: (data as { image_enabled: boolean }).image_enabled === true,
        dailyBudgetUsd:
          (data as { daily_budget_usd: number | null }).daily_budget_usd === null
            ? null
            : Number((data as { daily_budget_usd: number }).daily_budget_usd),
        note: ((data as { note: string | null }).note ?? null) || null,
        updatedAt: (data as { updated_at: string | null }).updated_at ?? null,
        installed: true,
      }
    : fromEnv();

  cached = { value, at: Date.now() };
  return value;
}

/**
 * Barrière d'entrée de TOUTES les routes IBX AI.
 *
 * `capability` permet de fermer une partie seulement : la vision, les écritures
 * ou l'atelier image, sans couper la conversation.
 */
export async function assertIbxAiOperational(
  supabase: SupabaseClient,
  capability: "chat" | "vision" | "write" | "image" = "chat",
): Promise<IbxAiSettings> {
  /* 1) Drapeau d'hébergement (prioritaire, coupe tout). */
  assertIbxAiEnabled();

  /* 2) Coupure d'urgence en base. */
  const settings = await loadIbxAiSettings(supabase);

  if (!settings.isEnabled) {
    throw new HttpError(
      503,
      "IBX AI est momentanément désactivé par l'administration. Réessayez plus tard.",
      { code: "ibx_ai_disabled", scope: "global" },
    );
  }

  if (capability === "vision" && !settings.visionEnabled) {
    throw new HttpError(
      503,
      "L'analyse d'images IBX AI est momentanément désactivée.",
      { code: "ibx_ai_disabled", scope: "vision" },
    );
  }

  if (capability === "write" && !settings.writeEnabled) {
    throw new HttpError(
      503,
      "Les actions IBX AI sont momentanément suspendues : aucune écriture ne peut être exécutée.",
      { code: "ibx_ai_disabled", scope: "write" },
    );
  }

  if (capability === "image" && !settings.imageEnabled) {
    throw new HttpError(
      503,
      "L'atelier image IBX AI n'est pas activé.",
      { code: "ibx_ai_disabled", scope: "image" },
    );
  }

  return settings;
}

/** Met à jour les réglages (administration uniquement — la route vérifie le droit). */
export async function updateIbxAiSettings(
  supabase: SupabaseClient,
  patch: {
    isEnabled?: boolean;
    visionEnabled?: boolean;
    writeEnabled?: boolean;
    imageEnabled?: boolean;
    dailyBudgetUsd?: number | null;
    note?: string | null;
  },
  adminId: string,
): Promise<IbxAiSettings> {
  const values: Record<string, unknown> = { updated_by: adminId };

  if (patch.isEnabled !== undefined) values.is_enabled = patch.isEnabled;
  if (patch.visionEnabled !== undefined) values.vision_enabled = patch.visionEnabled;
  if (patch.writeEnabled !== undefined) values.write_enabled = patch.writeEnabled;
  if (patch.imageEnabled !== undefined) values.image_enabled = patch.imageEnabled;
  if (patch.dailyBudgetUsd !== undefined) values.daily_budget_usd = patch.dailyBudgetUsd;
  if (patch.note !== undefined) values.note = patch.note ? patch.note.slice(0, 300) : null;

  const { error } = await supabase.from("ibx_ai_settings").update(values).eq("id", 1);
  if (error) throw new HttpError(500, `Mise à jour des réglages impossible : ${error.message}`);

  resetSettingsCache();
  return loadIbxAiSettings(supabase);
}
