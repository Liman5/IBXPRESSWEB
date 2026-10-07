/**
 * IBXpress – Administration : taux de change des devises (§30).
 *
 * GET  : tous les taux (y compris les devises désactivées), pour l'écran admin.
 * PUT  : ajuste un ou plusieurs taux. Réservé à l'administration IBXpress.
 *
 * RÈGLE DE SAISIE (elle évite la faute classique)
 *   Un taux s'exprime TOUJOURS « combien de FCFA vaut 1 unité » : 1 EUR =
 *   655,957 FCFA, 1 USD = 623,16 FCFA. On ne saisit jamais l'inverse
 *   (« 1 FCFA = 0,0016 USD »), pour qu'aucune confusion ne soit possible entre
 *   deux colonnes, et le FCFA — devise de référence — reste figé à 1.
 *
 * Toute valeur invalide est refusée AVANT écriture : un taux faux afficherait des
 * prix faux à tous les acheteurs, sur le web comme sur mobile.
 *
 * Ces taux sont ceux de l'AFFICHAGE : la base continue d'enregistrer les montants
 * en FCFA (migration 63), aucune conversion n'est donc appliquée aux commandes.
 */

import { HttpError, handleApiError, jsonError, jsonOk, readJsonBody } from "../../../lib/http";
import { createServiceClient, requireAdmin } from "../../../lib/supabaseServer";
import {
  listCurrencyRates,
  updateCurrencyRates,
  validateCurrencyRatePatch,
  type CurrencyRatePatch,
} from "../../../lib/admin/currencyService";

export const dynamic = "force-dynamic";

export async function GET(request: Request): Promise<Response> {
  try {
    await requireAdmin(request);
    const supabase = createServiceClient();
    const rates = await listCurrencyRates(supabase);
    return jsonOk({ rates });
  } catch (error) {
    return handleApiError(error);
  }
}

export async function PUT(request: Request): Promise<Response> {
  try {
    const admin = await requireAdmin(request);
    const body = await readJsonBody(request);

    const rawRates = Array.isArray(body.rates) ? body.rates : null;
    if (!rawRates || rawRates.length === 0) {
      return jsonError(400, "Aucun taux à enregistrer.");
    }
    if (rawRates.length > 50) {
      return jsonError(400, "Trop de devises dans une seule requête (50 maximum).");
    }

    const patches: CurrencyRatePatch[] = [];
    const errors: string[] = [];

    for (const raw of rawRates) {
      const validation = validateCurrencyRatePatch(raw);
      if (!validation.ok || !validation.value) {
        errors.push(...validation.errors);
        continue;
      }
      patches.push(validation.value);
    }

    // Aucune écriture partielle : si une ligne est invalide, RIEN n'est enregistré.
    if (errors.length > 0) {
      throw new HttpError(400, errors.join(" "), { invalidRates: errors });
    }

    const supabase = createServiceClient();
    const result = await updateCurrencyRates(supabase, patches, admin.id);

    return jsonOk({
      updated: result.updated,
      rates: result.rates,
      message: `${result.updated} taux enregistré(s). Ils s'appliquent immédiatement au site et à l'application mobile.`,
    });
  } catch (error) {
    return handleApiError(error);
  }
}
