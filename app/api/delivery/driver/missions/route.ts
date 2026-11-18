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
import { sendLocationReminders } from "../../../../lib/delivery/locationReminders";

export const dynamic = "force-dynamic";

export async function GET(request: Request): Promise<Response> {
  try {
    const driver = await requireDriver(request);
    const { driverId } = driver;
    const supabase = createServiceClient();

    const result = await listDriverMissions(supabase, driverId);

    /*
     * LOCALISATION OBLIGATOIRE : si le livreur a une mission active et que sa
     * localisation est indisponible, il reçoit un rappel (push + cloche) —
     * 5 au maximum, un toutes les 5 minutes. Déclenché ici parce que
     * l'application interroge cette route en continu (aucun cron nécessaire) et
     * journalisé dans `delivery_events`, donc jamais dupliqué.
     */
    let locationReminders: Awaited<ReturnType<typeof sendLocationReminders>> = [];
    if (result.locationBlocked && result.active.length > 0) {
      locationReminders = await sendLocationReminders(supabase, {
        driverUserId: driver.user.id,
        missionIds: result.active.map((view) => view.mission.id),
      }).catch((error: unknown) => {
        console.warn(
          "[delivery-api] rappels de localisation :",
          error instanceof Error ? error.message : "erreur inconnue",
        );
        return [];
      });
    }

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
      locationReminders,
      active: result.active,
      available: result.available,
      // Les missions terminées ne disparaissent pas (historique du livreur).
      history: result.history,
      rejectedCount: result.rejectedCount,
      rejectedReasons: result.rejectedReasons,
    });
  } catch (error) {
    return handleApiError(error);
  }
}
