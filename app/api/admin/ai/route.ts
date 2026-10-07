/**
 * IBXpress – Administration : CENTRE DE CONTRÔLE IA (lecture).
 *
 * GET /api/admin/ai
 *   → réglages effectifs, état de chaque fournisseur, modèles déclarés, prix
 *     enregistrés, et consommation du mois (aujourd'hui / mois, par fournisseur,
 *     par fonction, par jour).
 *
 * CE QUE CETTE ROUTE DIT HONNÊTEMENT
 *   * tous les montants sont des coûts ESTIMÉS (`estimated: true`), jamais des
 *     montants facturés ;
 *   * `pricesEmpty` signale qu'aucun prix n'est renseigné : les coûts seront
 *     INCONNUS tant que l'administration ne les saisit pas (jamais 0 par défaut) ;
 *   * le taux FCFA affiché vient de la table `currency_rates`, pas d'un taux
 *     inventé ici.
 *
 * Lecture réservée à la permission `ai.view` : le support et les opérations y ont
 * accès, la modification demande `ai.settings` (voir la route des réglages).
 */

import { getAiMonitorSnapshot } from "../../../lib/ai/monitorService";
import { listCurrencyRates } from "../../../lib/admin/currencyService";
import { HttpError, handleApiError, jsonOk } from "../../../lib/http";
import { createServiceClient, getAdminContext } from "../../../lib/supabaseServer";

export const dynamic = "force-dynamic";

/** Taux interne IBXpress : 1 USD = N FCFA (null si la table des taux est absente). */
async function resolveXofPerUsd(supabase: ReturnType<typeof createServiceClient>): Promise<number | null> {
  try {
    const rates = await listCurrencyRates(supabase);
    const usd = rates.find((rate) => rate.code.toUpperCase() === "USD");
    if (!usd || !Number.isFinite(usd.xofPerUnit) || usd.xofPerUnit <= 0) return null;
    return usd.xofPerUnit;
  } catch {
    // Table de taux absente ou illisible : le coût s'affiche en USD seulement.
    return null;
  }
}

export async function GET(request: Request): Promise<Response> {
  try {
    const context = await getAdminContext(request);
    if (!context) throw new HttpError(403, "Accès réservé à l'administration IBXpress.");
    if (!context.permissions.includes("ai.view")) {
      throw new HttpError(403, "Votre niveau d'accès ne permet pas de consulter le Centre de contrôle IA.");
    }

    const supabase = createServiceClient();
    const xofPerUsd = await resolveXofPerUsd(supabase);
    const snapshot = await getAiMonitorSnapshot(supabase, { xofPerUsd });

    return jsonOk({
      ...snapshot,
      xofPerUsd,
      /** `true` quand la migration 77 n'est pas encore exécutée. */
      migrationRequired: snapshot.settings.missingTable,
      notice: snapshot.settings.missingTable
        ? "Exécutez prisma/sql/77_ai_core.sql pour enregistrer les réglages et la consommation IA."
        : "Montants ESTIMÉS à partir des prix enregistrés : ce ne sont pas les montants facturés "
          + "par les fournisseurs.",
    });
  } catch (error) {
    return handleApiError(error);
  }
}
