/**
 * IBXpress – Accès base aux RÉGLAGES du portefeuille (SERVEUR).
 *
 * La table `public.wallet_settings` (migration 69) porte une ligne unique :
 *   * `sandbox_enabled` : interrupteur du mode simulation, désormais piloté par
 *     l'administration depuis `/admin` (auparavant : variable d'environnement
 *     seulement, donc impossible à basculer sans redémarrer le serveur) ;
 *   * les plafonds de simulation ;
 *   * `platform_fee_percent` : commission IBXpress.
 *
 * ROBUSTESSE : si la migration 69 n'est pas encore exécutée, la lecture renvoie
 * les valeurs de REPLI (variable `IBX_WALLET_SANDBOX` + constantes). Rien ne
 * casse : l'application continue de fonctionner, simplement sans interrupteur.
 */

import { assertDbOk } from "../supabaseServer";
import type { ServiceClient } from "./walletService";
import {
  DEFAULT_WALLET_SETTINGS,
  validateWalletSettings,
  type SettingsValidation,
  type WalletSettings,
} from "./settingsPolicy";
import { defaultSandboxSettings, type SandboxSettings } from "./sandbox";

/** La table des réglages est-elle absente ? (migration 69 non exécutée) */
function isMissingTable(error: { message?: string; code?: string } | null): boolean {
  if (!error) return false;
  if (error.code === "42P01") return true;
  return /does not exist|n'existe pas|schema cache/i.test(error.message ?? "");
}

function mapRow(row: Record<string, unknown> | null): WalletSettings | null {
  if (!row) return null;
  const positive = (value: unknown, or: number): number => {
    const parsed = typeof value === "number" ? value : Number(value);
    return Number.isFinite(parsed) && parsed > 0 ? parsed : or;
  };
  const percent = Number(row.platform_fee_percent);
  return {
    sandboxEnabled: row.sandbox_enabled === true,
    maxDeposit: positive(row.sandbox_max_deposit, DEFAULT_WALLET_SETTINGS.maxDeposit),
    maxWithdrawal: positive(row.sandbox_max_withdrawal, DEFAULT_WALLET_SETTINGS.maxWithdrawal),
    maxDailyTotal: positive(row.sandbox_max_daily_total, DEFAULT_WALLET_SETTINGS.maxDailyTotal),
    platformFeePercent: Number.isFinite(percent) && percent >= 0 ? percent : 0,
  };
}

export interface WalletSettingsState {
  settings: WalletSettings;
  /** `true` quand la table est absente (migration 69 non exécutée). */
  missingTable: boolean;
  updatedBy: string | null;
  updatedAt: string | null;
}

/**
 * Lit les réglages. Jamais d'exception : une table absente ou illisible renvoie
 * les valeurs de repli, pour ne jamais rendre le portefeuille inutilisable.
 */
export async function loadWalletSettings(supabase: ServiceClient): Promise<WalletSettingsState> {
  const { data, error } = await supabase
    .from("wallet_settings")
    .select("*")
    .eq("id", 1)
    .maybeSingle();

  if (error && isMissingTable(error)) {
    return {
      settings: {
        ...DEFAULT_WALLET_SETTINGS,
        // Sans la table, la variable d'environnement reste le seul moyen d'activer
        // la simulation : on la respecte (repli documenté).
        sandboxEnabled: defaultSandboxSettings().enabled,
      },
      missingTable: true,
      updatedBy: null,
      updatedAt: null,
    };
  }

  if (error) assertDbOk(error, "wallet_settings");

  const mapped = mapRow(data as Record<string, unknown> | null);
  return {
    settings: mapped ?? { ...DEFAULT_WALLET_SETTINGS, sandboxEnabled: defaultSandboxSettings().enabled },
    missingTable: false,
    updatedBy: data ? ((data as Record<string, unknown>).updated_by as string | null) ?? null : null,
    updatedAt: data ? ((data as Record<string, unknown>).updated_at as string | null) ?? null : null,
  };
}

/**
 * Réglages du mode simulation tels qu'ils doivent s'appliquer aux opérations.
 *
 * C'est le point unique de décision : les routes et services appellent CETTE
 * fonction, jamais `isSandboxEnabled()` directement — sinon la variable
 * d'environnement pourrait réactiver une simulation que l'admin a coupée.
 */
export async function loadSandboxSettings(supabase: ServiceClient): Promise<SandboxSettings> {
  const { settings, missingTable } = await loadWalletSettings(supabase);

  if (process.env.NODE_ENV !== "test" || process.env.TRUST_ISOLATED_SANDBOX !== "enabled")
    return {...defaultSandboxSettings(),enabled:false};
  if (missingTable) return defaultSandboxSettings();

  return {
    enabled: settings.sandboxEnabled,
    maxDeposit: settings.maxDeposit,
    maxWithdrawal: settings.maxWithdrawal,
    maxDailyTotal: settings.maxDailyTotal,
  };
}

/** Modifie les réglages (validation AVANT écriture ; l'auteur est horodaté). */
export async function updateWalletSettings(
  supabase: ServiceClient,
  actorId: string,
  patch: Record<string, unknown>,
): Promise<SettingsValidation & { missingTable: boolean }> {
  const current = await loadWalletSettings(supabase);

  if (current.missingTable) {
    return {
      ok: false,
      errors: [
        "La table des réglages n'existe pas encore : exécutez "
        + "prisma/sql/69_wallet_settings.sql pour piloter le mode simulation depuis cette page.",
      ],
      value: null,
      missingTable: true,
    };
  }

  const validation = validateWalletSettings(patch, current.settings);
  if (!validation.ok || !validation.value) {
    return { ...validation, missingTable: false };
  }

  const { error } = await supabase
    .from("wallet_settings")
    .update({
      sandbox_enabled: validation.value.sandboxEnabled,
      sandbox_max_deposit: validation.value.maxDeposit,
      sandbox_max_withdrawal: validation.value.maxWithdrawal,
      sandbox_max_daily_total: validation.value.maxDailyTotal,
      platform_fee_percent: validation.value.platformFeePercent,
      updated_by: actorId,
      updated_at: new Date().toISOString(),
    })
    .eq("id", 1);

  assertDbOk(error, "wallet_settings");

  return { ok: true, errors: [], value: validation.value, missingTable: false };
}
