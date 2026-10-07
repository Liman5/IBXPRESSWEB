/**
 * IBXpress – Administration : RÉGLAGES de l'IA et PRIX des modèles.
 *
 * GET /api/admin/ai/settings
 *   → interrupteur général, fonctions coupées, fournisseurs autorisés, plafonds
 *     (jour / mois), quota par personne, routage par fonction, prix enregistrés,
 *     et la liste des modèles déclarés (on CHOISIT un modèle, on ne le tape pas).
 *
 * PUT /api/admin/ai/settings
 *   → { settings?: {...}, prices?: [...] }
 *     Tout est VALIDÉ avant écriture : une valeur invalide fait échouer la
 *     modification entière (jamais des réglages à moitié appliqués).
 *
 * Réservé à la permission `ai.settings` : couper ou rallumer l'IA et fixer un
 * budget n'est pas une opération de support.
 */

import { declaredModels } from "../../../../lib/ai/providers/registry";
import { loadAiPrices, loadAiSettings, updateAiPrices, updateAiSettings } from "../../../../lib/ai/settingsService";
import { HttpError, handleApiError, jsonOk, readJsonBody } from "../../../../lib/http";
import { createServiceClient, getAdminContext } from "../../../../lib/supabaseServer";

export const dynamic = "force-dynamic";

async function requireAiSettingsAccess(request: Request): Promise<{ userId: string }> {
  const context = await getAdminContext(request);
  if (!context) throw new HttpError(403, "Accès réservé à l'administration IBXpress.");
  if (!context.permissions.includes("ai.settings")) {
    throw new HttpError(
      403,
      "Votre niveau d'accès ne permet pas de modifier les réglages de l'IA.",
    );
  }
  return { userId: context.user.id };
}

export async function GET(request: Request): Promise<Response> {
  try {
    await requireAiSettingsAccess(request);
    const supabase = createServiceClient();

    const [state, prices] = await Promise.all([loadAiSettings(supabase), loadAiPrices(supabase)]);

    return jsonOk({
      settings: state.settings,
      updatedBy: state.updatedBy,
      updatedAt: state.updatedAt,
      migrationRequired: state.missingTable,
      prices: prices.prices,
      pricesMigrationRequired: prices.missingTable,
      /** Modèles proposés à la saisie des prix (aucune saisie libre). */
      models: declaredModels(),
    });
  } catch (error) {
    return handleApiError(error);
  }
}

export async function PUT(request: Request): Promise<Response> {
  try {
    const { userId } = await requireAiSettingsAccess(request);
    const body = await readJsonBody(request);
    const supabase = createServiceClient();

    const messages: string[] = [];

    if (body.settings !== undefined) {
      if (typeof body.settings !== "object" || body.settings === null) {
        throw new HttpError(400, "Réglages invalides : un objet est attendu.");
      }
      const result = await updateAiSettings(
        supabase,
        userId,
        body.settings as Record<string, unknown>,
      );
      if (!result.ok || !result.value) {
        return Response.json(
          {
            ok: false,
            error: result.errors.join(" "),
            details: { errors: result.errors, migrationRequired: result.missingTable === true },
          },
          { status: 400 },
        );
      }
      messages.push(
        result.value.enabled
          ? "IA activée : les fonctionnalités branchées peuvent appeler un fournisseur."
          : "IA désactivée : aucun appel ne partira, quelle que soit la configuration.",
      );
    }

    if (body.prices !== undefined) {
      const result = await updateAiPrices(supabase, userId, body.prices);
      if (!result.ok) {
        return Response.json(
          {
            ok: false,
            error: result.errors.join(" "),
            details: { errors: result.errors, migrationRequired: result.missingTable === true },
          },
          { status: 400 },
        );
      }
      messages.push(
        `${result.prices.length} prix enregistré(s) : les coûts affichés sont des estimations.`,
      );
    }

    const state = await loadAiSettings(supabase);
    const prices = await loadAiPrices(supabase);

    return jsonOk({
      settings: state.settings,
      updatedBy: userId,
      updatedAt: state.updatedAt,
      prices: prices.prices,
      models: declaredModels(),
      message: messages.length > 0 ? messages.join(" ") : "Aucune modification transmise.",
    });
  } catch (error) {
    return handleApiError(error);
  }
}
