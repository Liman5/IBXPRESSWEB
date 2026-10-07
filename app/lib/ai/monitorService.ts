/**
 * IBXpress – IBX AI Core : acces base pour la TRADUCTION (SERVEUR).
 *
 * Regroupe les deux lectures que la traduction ajoute au reste du socle :
 * le cache (`ai_translations`) et le contexte de depense pour le garde-fou.
 * Aucune conversion de devise n'est faite ici : le taux vient de `currency_rates`.
 */

import { BASE_CURRENCY_CODE } from "../admin/currencyService";
import { startOfMonthIso } from "./costGuard";
import { loadAiUsageDaily, loadAiUsageUsers } from "./meter";
import { listProviderAvailability, declaredModels } from "./providers/registry";
import { AI_TASK_CATALOG } from "./tasks";
import { summarizeAiUsage, type AiUsageSummary } from "./usage";
import { loadAiPrices, loadAiSettings, type AiSettingsState } from "./settingsService";
import type { AiModelPrice, AiServiceClient, AiTaskRequirements } from "./types";

export interface AiMonitorSnapshot {
  /** Reglages effectifs + etat d'installation de la migration 77. */
  settings: AiSettingsState;
  /** Etat de chaque fournisseur, lu dans l'environnement du serveur. */
  providers: ReturnType<typeof listProviderAvailability>;
  /** Modeles declares : l'ecran de prix propose cette liste (aucune saisie libre). */
  models: ReturnType<typeof declaredModels>;
  /** Fonctions IA connues : sert aux interrupteurs par fonction et au routage. */
  tasks: AiTaskRequirements[];
  /** Prix enregistres (cout ESTIME). */
  prices: { prices: AiModelPrice[]; missingTable: boolean };
  /** Consommation agregee du mois, avec « aujourd'hui » deduit. */
  usage: AiUsageSummary;
  /** Devise de reference : les couts sont affiches en USD puis convertis. */
  baseCurrency: string;
  /** `true` quand aucun prix n'est renseigne : tous les couts seront inconnus. */
  pricesEmpty: boolean;
}

/**
 * Tout ce qu'affiche le Centre de controle IA, en un seul appel.
 *
 * Le taux de conversion est fourni par l'appelant (table `currency_rates`) : ce
 * module ne devine aucun taux.
 */
export async function getAiMonitorSnapshot(
  supabase: AiServiceClient,
  options: { xofPerUsd?: number | null; now?: Date } = {},
): Promise<AiMonitorSnapshot> {
  const now = options.now ?? new Date();
  const sinceIso = startOfMonthIso(now);

  const [settings, prices, daily, users] = await Promise.all([
    loadAiSettings(supabase),
    loadAiPrices(supabase),
    loadAiUsageDaily(supabase, { sinceIso }),
    loadAiUsageUsers(supabase, { sinceIso }),
  ]);

  const usage = summarizeAiUsage({
    rows: daily.rows,
    userRows: users.rows,
    xofPerUsd: options.xofPerUsd ?? null,
    now,
  });

  return {
    settings,
    providers: listProviderAvailability(),
    models: declaredModels(),
    tasks: Object.values(AI_TASK_CATALOG),
    prices,
    usage,
    baseCurrency: BASE_CURRENCY_CODE,
    pricesEmpty: prices.prices.length === 0,
  };
}
