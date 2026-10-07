/**
 * IBXpress – Devises : taux d'affichage (lecture PUBLIQUE).
 *
 * GET /api/currency/rates
 *
 * POURQUOI CETTE ROUTE EST PUBLIQUE
 *   Les taux servent à AFFICHER un prix : un visiteur sans compte doit voir
 *   « 12 000 FCFA » ou « 19 € » comme tout le monde. Aucune donnée personnelle,
 *   aucun montant de commande n'est exposé ici — seulement « combien de FCFA vaut
 *   1 unité de telle devise ».
 *
 * La lecture se fait côté serveur (service role) : l'affichage ne dépend donc
 * d'aucune politique RLS, et ne casse pas si la table est encore vide (le client
 * garde alors ses taux de référence).
 */

import { handleApiError, jsonOk } from "../../../lib/http";
import { createServiceClient } from "../../../lib/supabaseServer";
import { listCurrencyRates } from "../../../lib/admin/currencyService";

export const dynamic = "force-dynamic";

export async function GET(): Promise<Response> {
  try {
    const supabase = createServiceClient();
    // Seules les devises ACTIVES : une devise désactivée par l'administration ne
    // doit plus être proposée à l'affichage.
    const rates = await listCurrencyRates(supabase, { activeOnly: true });
    return jsonOk({ rates });
  } catch (error) {
    return handleApiError(error);
  }
}
