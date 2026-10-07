/**
 * IBXpress – Administration : ajustements de portefeuille.
 *
 * GET  /api/admin/wallet/adjustments  → demandes en attente + derniers appliqués.
 * POST /api/admin/wallet/adjustments  { walletId, direction, amount, reason, ... }
 *      → DÉPOSE une demande motivée. Aucun montant ne bouge ici.
 *
 * Un administrateur ne crédite jamais directement : il demande, une AUTRE
 * administrateur approuve (voir la route [adjustmentId]). C'est ce qui permet de
 * répondre un jour à « qui a crédité ce vendeur de 50 000 FCFA, et pourquoi ? ».
 */

import { handleApiError, jsonError, jsonOk, readJsonBody } from "../../../../lib/http";
import { createServiceClient, requireAdmin } from "../../../../lib/supabaseServer";
import {
  listAppliedAdjustments,
  listPendingAdjustments,
  requestAdjustment,
} from "../../../../lib/wallet/adjustmentService";
import { requestFingerprint } from "../../../../lib/wallet/walletAudit";

export const dynamic = "force-dynamic";

const UUID_RE =
  /^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$/;

const ACCOUNT_KINDS = ["available", "pending", "hold", "dispute", "reserve", "fee"] as const;

export async function GET(request: Request): Promise<Response> {
  try {
    await requireAdmin(request);
    const supabase = createServiceClient();

    const [pending, applied] = await Promise.all([
      listPendingAdjustments(supabase, 100),
      listAppliedAdjustments(supabase, 50),
    ]);

    return jsonOk({ pending, applied });
  } catch (error) {
    return handleApiError(error);
  }
}

export async function POST(request: Request): Promise<Response> {
  try {
    const admin = await requireAdmin(request);
    const body = await readJsonBody(request);

    const walletId = typeof body.walletId === "string" ? body.walletId : "";
    if (!UUID_RE.test(walletId)) {
      return jsonError(400, "Portefeuille cible invalide.");
    }

    const accountKind = ACCOUNT_KINDS.includes(body.accountKind as (typeof ACCOUNT_KINDS)[number])
      ? (body.accountKind as (typeof ACCOUNT_KINDS)[number])
      : "available";

    const supabase = createServiceClient();
    const { ip, device } = requestFingerprint(request);

    const result = await requestAdjustment(supabase, {
      walletId,
      accountKind,
      direction: body.direction === "debit" ? "debit" : "credit",
      amount: Number(body.amount),
      reason: typeof body.reason === "string" ? body.reason : "",
      justification: typeof body.justification === "string" ? body.justification : null,
      actorId: admin.id,
      ip,
      device,
    });

    if (!result.ok) {
      return jsonError(400, result.errors.join(" "), { errors: result.errors });
    }

    return jsonOk({
      adjustment: result.adjustment,
      message:
        "Demande enregistrée. Elle doit être approuvée par un autre administrateur pour être appliquée : "
        + "aucun montant n'a encore bougé.",
    });
  } catch (error) {
    return handleApiError(error);
  }
}
