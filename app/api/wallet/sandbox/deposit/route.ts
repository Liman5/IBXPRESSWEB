/**
 * IBXpress – Dépôt SIMULÉ (mode sandbox).
 *
 * POST /api/wallet/sandbox/deposit  { amount }
 *   → crédite le portefeuille client SANS paiement réel, pour tester le cycle
 *     recharge → achat → retrait avant le branchement d'un agrégateur.
 *
 * GARDE-FOUS
 *   * disponible UNIQUEMENT si le mode simulation est activé par l'administration
 *     (`wallet_settings.sandbox_enabled`, réglé depuis /admin) : sinon la route
 *     répond 404 comme si elle n'existait pas ;
 *   * montant plafonné, et total quotidien plafonné par personne ;
 *   * passe par `wallet_deposit_topup()` : le registre reste équilibré et le
 *     mouvement est identifiable (`provider = 'sandbox'`, référence `SIM-…`).
 */

import { handleApiError, jsonError, jsonOk, readJsonBody } from "../../../../lib/http";
import { createServiceClient, requireUser } from "../../../../lib/supabaseServer";
import { loadSandboxSettings } from "../../../../lib/wallet/settingsService";
import { sandboxDeposit } from "../../../../lib/wallet/sandboxService";

export const dynamic = "force-dynamic";

export async function POST(request: Request): Promise<Response> {
  try {
    const supabase = createServiceClient();
    const settings = await loadSandboxSettings(supabase);

    // La simulation n'existe pas si l'administration ne l'a pas activée.
    if (!settings.enabled) {
      return jsonError(404, "Ressource introuvable.");
    }

    const user = await requireUser(request);
    const body = await readJsonBody(request);

    const result = await sandboxDeposit(supabase, {
      userId: user.id,
      amount: Number(body.amount),
    });

    if (!result.ok) {
      return jsonError(400, result.errors.join(" "), {
        errors: result.errors,
        maxAmount: settings.maxDeposit,
      });
    }

    return jsonOk({
      amount: result.amount,
      reference: result.reference,
      availableAfter: result.availableAfter,
      sandbox: true,
      message:
        `Dépôt simulé de ${result.amount.toLocaleString("fr-FR")} FCFA credité. `
        + "Aucun argent réel n'a été déplacé : ce montant servira aux tests et sera purgé avant la mise en service.",
    });
  } catch (error) {
    return handleApiError(error);
  }
}

export async function GET(): Promise<Response> {
  // Permet à l'interface de savoir si les boutons de simulation doivent apparaître.
  const settings = await loadSandboxSettings(createServiceClient());
  if (!settings.enabled) {
    return jsonOk({ enabled: false, maxDeposit: 0, maxWithdrawal: 0, maxDailyTotal: 0 });
  }

  return jsonOk({
    enabled: true,
    maxDeposit: settings.maxDeposit,
    maxWithdrawal: settings.maxWithdrawal,
    maxDailyTotal: settings.maxDailyTotal,
  });
}
