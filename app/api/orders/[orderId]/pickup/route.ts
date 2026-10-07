/**
 * IBXpress – Retrait chez le vendeur (spec §10).
 *
 * POST /api/orders/{orderId}/pickup
 *   { action: "ready" }         → le VENDEUR marque la commande prête et reçoit
 *                                 le code de retrait à communiquer au client
 *   { action: "confirm", code } → le CLIENT confirme la remise avec ce code :
 *                                 la commande passe à `picked_up`
 *
 * Aucune mission n'est créée : le retrait ne déclenche JAMAIS la recherche d'un
 * livreur. Le code est généré, haché et limité en tentatives comme les autres.
 */

import { handleApiError, jsonError, jsonOk, readJsonBody } from "../../../../lib/http";
import { createServiceClient, requireUser } from "../../../../lib/supabaseServer";
import { confirmOrderPickup, markReadyForPickup } from "../../../../lib/orders/orderPickupService";

export const dynamic = "force-dynamic";

const UUID_RE = /^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$/;

interface RouteContext {
  params: Promise<{ orderId: string }>;
}

export async function POST(request: Request, context: RouteContext): Promise<Response> {
  try {
    const user = await requireUser(request);
    const { orderId } = await context.params;
    const payload = await readJsonBody(request);

    if (!UUID_RE.test(orderId)) {
      return jsonError(400, "Identifiant de commande invalide.");
    }

    const supabase = createServiceClient();
    const action = typeof payload.action === "string" ? payload.action : "";

    if (action === "ready") {
      const pickup = await markReadyForPickup(supabase, { orderId, userId: user.id });
      return jsonOk({ pickup });
    }

    if (action === "confirm") {
      const pickup = await confirmOrderPickup(supabase, {
        orderId,
        userId: user.id,
        code: typeof payload.code === "string" ? payload.code : "",
      });
      return jsonOk({ pickup });
    }

    return jsonError(400, "Action inconnue sur le retrait.");
  } catch (error) {
    return handleApiError(error);
  }
}
