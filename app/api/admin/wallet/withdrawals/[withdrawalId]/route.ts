/**
 * IBXpress – Administration : traitement d'une demande de retrait.
 *
 * POST /api/admin/wallet/withdrawals/{withdrawalId}  { succeeded, providerReference?, failureReason? }
 *   → 'paid'   : les fonds sortent (réserve → hors plateforme) ;
 *   → 'failed' : les fonds retournent au disponible du portefeuille.
 *
 * Les deux cas passent par une transaction du registre : rien n'est « écrit à la
 * main », et l'opération est idempotente (rejouer la réponse ne déplace pas
 * l'argent deux fois).
 */

import { handleApiError, jsonError, jsonOk, readJsonBody } from "../../../../../lib/http";
import { createServiceClient, requireAdmin } from "../../../../../lib/supabaseServer";
import { settleWithdrawal } from "../../../../../lib/wallet/withdrawalSettlement";

export const dynamic = "force-dynamic";

interface RouteContext {
  params: Promise<{ withdrawalId: string }>;
}

const UUID_RE =
  /^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$/;

export async function POST(request: Request, context: RouteContext): Promise<Response> {
  try {
    const admin = await requireAdmin(request);
    const { withdrawalId } = await context.params;

    if (!UUID_RE.test(withdrawalId)) return jsonError(400, "Demande de retrait invalide.");

    const body = await readJsonBody(request);
    const succeeded = body.succeeded === true;

    const supabase = createServiceClient();
    const withdrawal = await settleWithdrawal(supabase, {
      withdrawalId,
      succeeded,
      provider: typeof body.provider === "string" ? body.provider : null,
      providerReference: typeof body.providerReference === "string" ? body.providerReference : null,
      failureReason: typeof body.failureReason === "string" ? body.failureReason : null,
      actorId: admin.id,
    });

    if (!withdrawal) return jsonError(404, "Demande de retrait introuvable.");

    return jsonOk({
      withdrawal,
      message: succeeded
        ? "Retrait marqué payé : les fonds sont sortis du portefeuille."
        : "Retrait marqué en échec : les fonds ont été rendus au disponible.",
    });
  } catch (error) {
    return handleApiError(error);
  }
}
