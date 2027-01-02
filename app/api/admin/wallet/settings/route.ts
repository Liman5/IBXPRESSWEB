import {loadSalesCommissionPolicy} from "../../../../lib/salesCommission";
/**
 * IBXpress – Administration : RÉGLAGES du portefeuille.
 *
 * GET /api/admin/wallet/settings
 *   → mode simulation (actif ou non), ses plafonds, la commission IBXpress, et le
 *     nom de la personne qui a modifié les réglages pour la dernière fois.
 *
 * PUT /api/admin/wallet/settings
 *   → { sandboxEnabled?, maxDeposit?, maxWithdrawal?, maxDailyTotal?, platformFeePercent? }
 *     Modifie les réglages. Tout est validé AVANT écriture : une valeur invalide
 *     fait échouer la modification entière (jamais de réglages à moitié appliqués).
 *
 * POURQUOI CETTE ROUTE EXISTE
 *   Le mode simulation ne s'activait que par variable d'environnement (redémarrage
 *   du serveur requis) : impossible de tester le portefeuille de bout en bout
 *   depuis l'interface. Cette route donne l'interrupteur à l'administration, tout
 *   en GARDANT des plafonds bornés — et en laissant une trace de qui a modifié quoi.
 */

import { handleApiError, jsonError, jsonOk, readJsonBody } from "../../../../lib/http";
import { createServiceClient, requireAdmin } from "../../../../lib/supabaseServer";
import { loadWalletSettings, updateWalletSettings } from "../../../../lib/wallet/settingsService";

export const dynamic = "force-dynamic";

export async function GET(request: Request): Promise<Response> {
  try {
    await requireAdmin(request);
    const db=createServiceClient();
    const state = await loadWalletSettings(db);
    const commercial=await loadSalesCommissionPolicy(db);

    return jsonOk({
      settings: {...state.settings,platformFeePercent:commercial.default_bps/100},
      updatedBy: state.updatedBy,
      updatedAt: state.updatedAt,
      /** `true` quand la migration 69 n'est pas encore exécutée. */
      migrationRequired: state.missingTable,
      notice: state.missingTable
        ? "Exécutez prisma/sql/69_wallet_settings.sql pour piloter le mode simulation depuis cette page."
        : "Le mode simulation utilise le MÊME registre que les vrais paiements : les montants de test "
          + "sont identifiables et purgés avant la mise en service.",
    });
  } catch (error) {
    return handleApiError(error);
  }
}

export async function PUT(request: Request): Promise<Response> {
  try {
    const admin = await requireAdmin(request);
    const body = await readJsonBody(request);
    if (Object.hasOwn(body,"platformFeePercent")) return jsonError(409,"Configurez les commissions dans Devise & taux → Commissions sur les ventes.");
    const supabase = createServiceClient();

    const result = await updateWalletSettings(supabase, admin.id, body ?? {});

    if (!result.ok || !result.value) {
      return jsonError(400, result.errors.join(" "), {
        errors: result.errors,
        migrationRequired: result.missingTable === true,
      });
    }

    const state = await loadWalletSettings(supabase);
    const commercial=await loadSalesCommissionPolicy(supabase);

    return jsonOk({
      settings: state.settings,
      updatedBy: admin.id,
      updatedAt: state.updatedAt,
      message: state.settings.sandboxEnabled
        ? "Mode simulation ACTIVÉ : les dépôts et retraits de test sont possibles depuis l'écran Portefeuille."
        : "Mode simulation désactivé : aucune opération simulée n'est possible.",
    });
  } catch (error) {
    return handleApiError(error);
  }
}
