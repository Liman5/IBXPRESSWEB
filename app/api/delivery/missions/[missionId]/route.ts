/**
 * IBXpress – Livraison : détail d'une mission + journal (§27).
 *
 * Accessible à l'acheteur concerné, au vendeur concerné, au livreur assigné
 * (Phase 4) et à l'administration. Le contrôle est fait côté serveur à partir
 * de l'identité de l'appelant, jamais d'un paramètre de requête.
 */

import { handleApiError, jsonError, jsonOk } from "../../../../lib/http";
import { createServiceClient, isAdminUser, requireUser } from "../../../../lib/supabaseServer";
import { loadMissionBundle, loadSellerIdForUser } from "../../../../lib/delivery/missionService";

export const dynamic = "force-dynamic";

interface RouteContext {
  params: Promise<{ missionId: string }>;
}

export async function GET(request: Request, context: RouteContext): Promise<Response> {
  try {
    const user = await requireUser(request);
    const { missionId } = await context.params;

    const supabase = createServiceClient();
    const bundle = await loadMissionBundle(supabase, missionId);
    if (!bundle) return jsonError(404, "Livraison introuvable.");

    const mission = bundle.mission;

    const isBuyer = mission.buyerId === user.id;
    const isSeller = (await loadSellerIdForUser(supabase, user.id)) === mission.sellerId;
    const isAdmin = await isAdminUser(request);

    let isDriver = false;
    if (!isBuyer && !isSeller && !isAdmin && mission.driverId) {
      const driverRes = await supabase
        .from("delivery_drivers")
        .select("id")
        .eq("user_id", user.id)
        .maybeSingle();
      const driverId = driverRes.data?.id ? String(driverRes.data.id) : null;
      isDriver = driverId !== null && driverId === mission.driverId;
    }

    if (!isBuyer && !isSeller && !isAdmin && !isDriver) {
      return jsonError(403, "Vous n'avez pas accès à cette expédition.");
    }

    return jsonOk({
      mission,
      events: bundle.events,
      isBuyer,
      viewerRole: isAdmin ? "admin" : isBuyer ? "buyer" : isSeller ? "seller" : "driver",
    });
  } catch (error) {
    return handleApiError(error);
  }
}
