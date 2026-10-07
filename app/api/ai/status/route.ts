/**
 * IBXpress – IA : ÉTAT PUBLIC de l'IA (aucun secret).
 *
 * GET /api/ai/status
 *   → { enabled, ready, settingsSource, providers, vectorSearch, tasks }
 *
 * POURQUOI CETTE ROUTE
 *   Les écrans concernés (fiche produit, messages, recherche) affichent un badge
 *   « IA prête / IA désactivée » : il faut donc un état LISIBLE, sans exposer la
 *   moindre clé. On ne publie QUE :
 *     * si l'IA est activée (interrupteur de l'administration) ;
 *     * si au moins un fournisseur est configuré (le NOM, jamais la clé) ;
 *     * quelles fonctions sont disponibles ou coupées.
 *
 * L'interrupteur reste dans /admin > Centre de contrôle IA : cette route ne fait
 * que refléter son état, pour que la personne sache à quoi s'attendre.
 */

import { isVectorSearchEnabled } from "../../../lib/ai/embeddings";
import { listProviderAvailability } from "../../../lib/ai/providers/registry";
import { aiSettingsFromEnv } from "../../../lib/ai/settingsPolicy";
import { loadAiSettings } from "../../../lib/ai/settingsService";
import { AI_TASK_CATALOG } from "../../../lib/ai/tasks";
import { handleApiError, jsonOk } from "../../../lib/http";
import { createServiceClient, isSupabaseServerConfigured } from "../../../lib/supabaseServer";

export const dynamic = "force-dynamic";

export async function GET(): Promise<Response> {
  try {
    // Réglages : la base décide quand elle existe, l'environnement sert de repli.
    let settings = aiSettingsFromEnv(process.env as Record<string, string | undefined>);
    let settingsSource: "database" | "environment" = "environment";

    if (isSupabaseServerConfigured()) {
      const state = await loadAiSettings(createServiceClient());
      settings = state.settings;
      settingsSource = state.missingTable ? "environment" : "database";
    }

    const availability = listProviderAvailability();
    const configured = availability.filter((entry) => entry.configured);

    return jsonOk({
      enabled: settings.enabled === true,
      /** `true` = l'IA est activée ET au moins un fournisseur est configuré. */
      ready: settings.enabled === true && configured.length > 0,
      settingsSource,
      /** Noms des fournisseurs configurés : jamais une clé, jamais un secret. */
      providers: configured.map((entry) => entry.provider),
      /** Fonctions coupées par l'administration. */
      disabledTasks: settings.disabledTasks,
      vectorSearch: isVectorSearchEnabled(process.env as Record<string, string | undefined>),
      tasks: Object.values(AI_TASK_CATALOG).map((task) => ({
        task: task.task,
        label: task.label,
        implemented: task.implemented,
        disabled: settings.disabledTasks.includes(task.task),
        /** Un badge ne doit pas promettre une fonction sans fournisseur capable. */
        available:
          task.implemented &&
          !settings.disabledTasks.includes(task.task) &&
          configured.some((entry) => entry.capabilities.includes(task.capability)),
      })),
      /** Emplacement de l'interrupteur, affiché tel quel dans l'interface. */
      toggleHint:
        "L'IA s'active et se coupe depuis /admin > Centre de contrôle IA (interrupteur général et par fonction).",
    });
  } catch (error) {
    return handleApiError(error);
  }
}
