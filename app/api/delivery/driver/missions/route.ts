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
import { DRIVER_ACTIVE_STATUSES,listDriverMissions } from "../../../../lib/delivery/driverMissionService";
import { sendLocationReminders } from "../../../../lib/delivery/locationReminders";

export const dynamic = "force-dynamic";

export async function GET(request: Request): Promise<Response> {
  try {
    const driver = await requireDriver(request);
    const { driverId } = driver;
    const supabase = createServiceClient();

    const query=new URL(request.url).searchParams;
    if(query.has("tracking")){
 const rows=await supabase.from("delivery_orders").select("id").eq("driver_id",driverId).in("status",[...DRIVER_ACTIVE_STATUSES]);
 if(rows.error)throw rows.error;
 return jsonOk({ids:rows.data.map(x=>x.id)});
 }
 const id=query.get("mission");
    const single=id && /^[a-f0-9-]{36}$/i.test(id)?id:undefined;
    const offset=Math.max(0,Math.min(100000,Math.floor(Number(query.get("offset"))||0)));
    const result = await listDriverMissions(supabase, driverId,single,offset);
    if(!single&&result.available.length){
      const watch=await supabase.rpc("delivery_watch",{p_driver:driverId,p_ids:result.available.map(v=>v.mission.id)});
      if(watch.error)console.warn("[delivery] synchronisation des retraits indisponible",watch.error.code);
    }
    if(offset&&!single)return jsonOk({history:result.history});
    if(single) return jsonOk({active:result.active,available:result.available,history:result.history});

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
