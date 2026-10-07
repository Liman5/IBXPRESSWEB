/**
 * IBXpress – Livraison : missions du livreur connecté (§11, §12).
 *
 * GET : missions ouvertes pour lesquelles le livreur est éligible (données
 *       sensibles masquées) + ses missions en cours (détails complets).
 *
 * Le driverId provient de la session : aucun identifiant n'est accepté depuis
 * la requête.
 */

import { handleApiError, jsonOk } from "../../../../lib/http";
import { createServiceClient, requireDriver } from "../../../../lib/supabaseServer";
import { listDriverMissions } from "../../../../lib/delivery/driverMissionService";

export const dynamic = "force-dynamic";

export async function GET(request: Request): Promise<Response> {
  try {
    const { driverId } = await requireDriver(request);
    const supabase = createServiceClient();

    const result = await listDriverMissions(supabase, driverId);

    return jsonOk({
      driverStatus: result.driver.status,
      activeForMissions: result.activeForMissions,
      isAvailable: result.driver.isAvailable,
      level: result.driver.level,
      activeDeliveries: result.driver.activeDeliveries,
      // §9 : la vérification est exposée au livreur concerné uniquement, avec le
      // minimum exigé par son niveau : c'est ce qui explique une liste vide.
      verificationLevel: result.driver.verificationLevel,
      requiredVerificationLevel: result.requiredVerificationLevel ?? 0,
      locationBlocked: result.locationBlocked,
      locationBlockReason: result.locationBlockReason,
      active: result.active,
      available: result.available,
      rejectedCount: result.rejectedCount,
      rejectedReasons: result.rejectedReasons,
    });
  } catch (error) {
    return handleApiError(error);
  }
}
