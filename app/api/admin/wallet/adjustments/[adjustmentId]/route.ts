/**
 * IBXpress – Administration : décision sur une demande d'ajustement.
 *
 * POST /api/admin/wallet/adjustments/{adjustmentId}  { decision: "approve"|"reject", rejectionReason? }
 *
 * APPROUVER applique l'écriture au registre — et SEULEMENT si l'approbateur est
 * une autre personne que le demandeur. REFUSER ne déplace rien et exige un motif.
 */

import { handleApiError, jsonError, jsonOk, readJsonBody } from "../../../../../lib/http";
import { createServiceClient, requireAdmin } from "../../../../../lib/supabaseServer";
import { approveAdjustment, rejectAdjustment } from "../../../../../lib/wallet/adjustmentService";
import { requestFingerprint } from "../../../../../lib/wallet/walletAudit";

export const dynamic = "force-dynamic";

interface RouteContext {
  params: Promise<{ adjustmentId: string }>;
}

const UUID_RE =
  /^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$/;

export async function POST(request: Request, context: RouteContext): Promise<Response> {
  try {
    const admin = await requireAdmin(request);
    const { adjustmentId } = await context.params;

    if (!UUID_RE.test(adjustmentId)) return jsonError(400, "Demande d'ajustement invalide.");

    const body = await readJsonBody(request);
    const decision = body.decision === "reject" ? "reject" : "approve";
    const supabase = createServiceClient();

    if (decision === "reject") {
      const result = await rejectAdjustment(supabase, {
        adjustmentId,
        actorId: admin.id,
        rejectionReason: typeof body.rejectionReason === "string" ? body.rejectionReason : "",
      });

      if (!result.ok) return jsonError(400, result.errors.join(" "), { errors: result.errors });

      return jsonOk({ adjustment: result.adjustment, message: "Demande refusée : aucun montant n'a bougé." });
    }

    const { ip, device } = requestFingerprint(request);
    const result = await approveAdjustment(supabase, {
      adjustmentId,
      approverId: admin.id,
      ip,
      device,
    });

    if (!result.ok) return jsonError(403, result.errors.join(" "), { errors: result.errors });

    return jsonOk({
      adjustment: result.adjustment,
      message:
        "Ajustement approuvé et appliqué au registre. L'opération est tracée (auteur, heure, motif).",
    });
  } catch (error) {
    return handleApiError(error);
  }
}
