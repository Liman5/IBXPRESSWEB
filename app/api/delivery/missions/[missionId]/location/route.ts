/**
 * IBXpress – Livraison : suivi de position d'une mission (§16, §34).
 *
 * GET : accessible à l'acheteur, au vendeur, au livreur assigné et à
 * l'administration — chaque partie n'obtient que ce dont elle a besoin :
 *  - acheteur / vendeur / livreur : statut + position ARRONDIE (~550 m) ;
 *  - administration : statut + position exacte (traitement des incidents).
 *
 * Aucune coordonnée exacte n'est jamais transmise à un client (§5, §34).
 */

import { handleApiError, jsonError, jsonOk } from "../../../../../lib/http";
import { createServiceClient, isAdminUser, requireUser } from "../../../../../lib/supabaseServer";
import { loadMissionTracking } from "../../../../../lib/delivery/locationService";
import { loadMissionBundle, loadSellerIdForUser } from "../../../../../lib/delivery/missionService";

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
      return jsonError(403, "Vous n'avez pas accès au suivi de cette expédition.");
    }

    const tracking = await loadMissionTracking(supabase, missionId, { includeExact: isAdmin });
    if (!isAdmin && (!["driver_accepted","driver_en_route_to_pickup","driver_arrived_pickup","pickup_verification","picked_up","in_transit","driver_arrived_delivery","delivery_verification"].includes(mission.status) || (isBuyer && !["picked_up","in_transit","driver_arrived_delivery","delivery_verification"].includes(mission.status)))) {
      tracking.shared = null;
    }

    return jsonOk({
      tracking: {
        deliveryId: tracking.deliveryId,
        status: tracking.status,
        lastAt: tracking.lastAt,
        secondsSinceLast: tracking.secondsSinceLast,
        lost: tracking.lost,
        required: tracking.required,
        shared: tracking.shared,
        exact: tracking.exact,
        label: tracking.label,
      },
      viewerRole: isAdmin ? "admin" : isBuyer ? "buyer" : isSeller ? "seller" : "driver",
    });
  } catch (error) {
    return handleApiError(error);
  }
}
