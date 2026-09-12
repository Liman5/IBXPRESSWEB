/**
 * IBXpress – Livraison : état de localisation du livreur sur une mission (§16).
 *
 * POST { unavailable: true, reason? }                 → localisation perdue
 * POST { unavailable: false, lat, lng, accuracy? }    → localisation rétablie
 *
 * La déclaration d'indisponibilité est appelée par l'application livreur APRÈS
 * un avertissement et des tentatives de récupération. Effets côté serveur :
 * événement LOCATION_UNAVAILABLE, incident, blocage des nouvelles missions.
 *
 * Le rétablissement exige qu'un point valide soit réellement obtenu par
 * l'appareil, mais ce point n'est PAS stocké (§15 : aucune position hors
 * mission) : il sert uniquement de preuve de disponibilité.
 */

import { HttpError, handleApiError, jsonError, jsonOk, readJsonBody } from "../../../../../../lib/http";
import { createServiceClient, requireDriver } from "../../../../../../lib/supabaseServer";
import {
  clearDriverLocationBlock,
  declareLocationUnavailable,
  loadMissionTracking,
} from "../../../../../../lib/delivery/locationService";

export const dynamic = "force-dynamic";

interface RouteContext {
  params: Promise<{ missionId: string }>;
}

const UUID_RE = /^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$/;

export async function POST(request: Request, context: RouteContext): Promise<Response> {
  try {
    const { user, driverId } = await requireDriver(request);
    const { missionId } = await context.params;

    if (!UUID_RE.test(missionId)) {
      return jsonError(400, "Identifiant de mission invalide.");
    }

    const payload = await readJsonBody(request);
    const supabase = createServiceClient();

    if (payload.unavailable === true) {
      const reason =
        typeof payload.reason === "string" && payload.reason.trim().length > 0
          ? payload.reason.trim().slice(0, 500)
          : null;

      const result = await declareLocationUnavailable(supabase, {
        missionId,
        driverId,
        reason,
        actorId: user.id,
      });

      const tracking = await loadMissionTracking(supabase, missionId, { includeExact: false });

      return jsonOk({
        declaration: "unavailable" as const,
        incidentId: result.incidentId,
        blocked: result.blocked,
        tracking: {
          deliveryId: tracking.deliveryId,
          status: tracking.status,
          lastAt: tracking.lastAt,
          secondsSinceLast: tracking.secondsSinceLast,
          lost: tracking.lost,
          required: tracking.required,
          shared: tracking.shared,
          label: tracking.label,
        },
      });
    }

    if (payload.unavailable === false) {
      if (typeof payload.lat !== "number" || typeof payload.lng !== "number") {
        throw new HttpError(400, "Une position valide est requise pour rétablir le suivi.");
      }

      const state = await clearDriverLocationBlock(supabase, {
        driverId,
        point: { lat: payload.lat, lng: payload.lng, accuracy: payload.accuracy },
      });

      const tracking = await loadMissionTracking(supabase, missionId, { includeExact: false });

      return jsonOk({
        declaration: "available" as const,
        incidentId: null,
        blocked: state.blocked,
        tracking: {
          deliveryId: tracking.deliveryId,
          status: tracking.status,
          lastAt: tracking.lastAt,
          secondsSinceLast: tracking.secondsSinceLast,
          lost: tracking.lost,
          required: tracking.required,
          shared: tracking.shared,
          label: tracking.label,
        },
      });
    }

    return jsonError(400, "Précisez « unavailable » (true ou false).");
  } catch (error) {
    return handleApiError(error);
  }
}
