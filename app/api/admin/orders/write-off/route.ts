/**
 * IBXpress – Administration : clôture des commandes impayées.
 *
 *   GET  /api/admin/orders/write-off  → commandes non réglées (candidates)
 *   POST /api/admin/orders/write-off  { orderIds: string[], reason: string }
 *
 * Réserver cette action à l'administration est une nécessité : elle retire une
 * recette au vendeur. Le motif est obligatoire et la trace (acteur, date, motif)
 * est écrite sur la commande.
 */

import { handleApiError, jsonError, jsonOk, readJsonBody } from "../../../../lib/http";
import { createServiceClient, requireAdmin } from "../../../../lib/supabaseServer";
import { listWriteOffCandidates, writeOffOrders } from "../../../../lib/orders/writeOffService";

export const dynamic = "force-dynamic";

export async function GET(request: Request): Promise<Response> {
  try {
    await requireAdmin(request);
    const supabase = createServiceClient();
    const orders = await listWriteOffCandidates(supabase);
    return jsonOk({ orders });
  } catch (error) {
    return handleApiError(error);
  }
}

export async function POST(request: Request): Promise<Response> {
  try {
    const admin = await requireAdmin(request);
    const body = await readJsonBody(request);
    const supabase = createServiceClient();

    const orderIds = Array.isArray(body.orderIds)
      ? body.orderIds.filter((id): id is string => typeof id === "string" && id.length > 0)
      : [];

    const result = await writeOffOrders(supabase, {
      orderIds,
      reason: typeof body.reason === "string" ? body.reason : "",
      actorId: admin.id,
    });

    if (!result.ok) return jsonError(400, result.error);

    return jsonOk({
      closed: result.closed,
      message:
        result.closed === 0
          ? "Aucune commande n'a été clôturée : elles étaient déjà réglées ou déjà clôturées."
          : `${result.closed} commande(s) clôturée(s) comme impayée(s). `
            + "Elles ne sont plus proposées au paiement ; la trace (motif, date, auteur) est conservée.",
    });
  } catch (error) {
    return handleApiError(error);
  }
}
