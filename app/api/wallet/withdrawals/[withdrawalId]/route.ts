/**
 * IBXpress – Annulation d'une demande de retrait.
 *
 * DELETE /api/wallet/withdrawals/{withdrawalId}
 *   → libère la réserve : les fonds retournent au disponible du portefeuille.
 *
 * Seule une demande ENCORE en attente peut être annulée, et seulement par la
 * personne qui l'a déposée.
 */

import { handleApiError, jsonError, jsonOk } from "../../../../lib/http";
import { createServiceClient, requireUser } from "../../../../lib/supabaseServer";
import { cancelWithdrawal } from "../../../../lib/wallet/withdrawalSettlement";

export const dynamic = "force-dynamic";

interface RouteContext {
  params: Promise<{ withdrawalId: string }>;
}

const UUID_RE =
  /^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$/;

export async function DELETE(request: Request, context: RouteContext): Promise<Response> {
  try {
    const user = await requireUser(request);
    const { withdrawalId } = await context.params;

    if (!UUID_RE.test(withdrawalId)) return jsonError(400, "Demande de retrait invalide.");

    const supabase = createServiceClient();
    const withdrawal = await cancelWithdrawal(supabase, { withdrawalId, userId: user.id });

    if (!withdrawal) return jsonError(404, "Demande de retrait introuvable.");

    return jsonOk({
      withdrawal,
      message: "Retrait annulé : les fonds sont de nouveau disponibles sur votre portefeuille.",
    });
  } catch (error) {
    const message = String((error as Error)?.message ?? "");
    if (/ne vous appartient pas|en attente/i.test(message)) {
      return jsonError(400, message);
    }
    return handleApiError(error);
  }
}
