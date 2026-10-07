/**
 * IBXpress – Administration : supervision du portefeuille et du registre.
 *
 * GET /api/admin/wallet
 *   → retraits en attente, ajustements en attente (double approbation), litiges
 *     ouverts, derniers événements de risque et dernières écritures d'audit.
 *
 * LECTURE SEULE. Cette route ne peut PAS modifier un solde : c'est un principe du
 * moteur (aucune colonne de solde n'existe, et les écritures passent par des
 * fonctions serveur). Un administrateur qui veut corriger une situation doit
 * déposer une demande d'ajustement, approuvée par une AUTRE personne.
 */

import { handleApiError, jsonOk } from "../../../lib/http";
import { createServiceClient, requireAdmin } from "../../../lib/supabaseServer";
import { listPendingAdjustments } from "../../../lib/wallet/adjustmentService";

export const dynamic = "force-dynamic";

export async function GET(request: Request): Promise<Response> {
  try {
    await requireAdmin(request);
    const supabase = createServiceClient();

    const [withdrawals, adjustments, disputes, risks, audits, webhooks] = await Promise.all([
      supabase
        .from("wallet_withdrawals")
        .select("*")
        .in("status", ["pending", "processing"])
        .order("created_at", { ascending: true })
        .limit(100),
      listPendingAdjustments(supabase, 100),
      supabase
        .from("wallet_disputes")
        .select("*")
        .in("status", ["open", "investigating"])
        .order("created_at", { ascending: true })
        .limit(100),
      supabase
        .from("risk_events")
        .select("*")
        .is("resolved_at", null)
        .order("created_at", { ascending: false })
        .limit(50),
      supabase
        .from("wallet_audit_log")
        .select("*")
        .order("created_at", { ascending: false })
        .limit(100),
      supabase
        .from("payment_webhooks")
        .select("id, provider, event_type, signature_valid, processed, process_result, received_at")
        .order("received_at", { ascending: false })
        .limit(50),
    ]);

    return jsonOk({
      pendingWithdrawals: withdrawals.data ?? [],
      pendingAdjustments: adjustments,
      openDisputes: disputes.data ?? [],
      riskEvents: risks.data ?? [],
      auditTrail: audits.data ?? [],
      recentWebhooks: webhooks.data ?? [],
      /** Rappel affiché dans l'écran d'administration. */
      notice:
        "Les montants sont calculés depuis le registre. Aucun administrateur ne peut modifier un solde : "
        + "toute correction passe par une demande d'ajustement motivée, approuvée par une autre personne.",
    });
  } catch (error) {
    return handleApiError(error);
  }
}
