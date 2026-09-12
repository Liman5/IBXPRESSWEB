/**
 * IBXpress – Livraison : dossiers d'une expédition (§23 à §26).
 *
 * GET  : incidents + litiges + retours de la mission (parties concernées).
 * POST : ouvrir un incident ou un litige.
 *        { kind: "incident", incidentType, description, severity? }
 *        { kind: "dispute", subject, category, body }
 *
 * Aucune responsabilité n'est fixée ici : seul le support tranche (§23, §24).
 */

import { handleApiError, jsonError, jsonOk, readJsonBody } from "../../../../../lib/http";
import {
  createServiceClient,
  isAdminUser,
  requireUser,
} from "../../../../../lib/supabaseServer";
import { loadMission, loadSellerIdForUser } from "../../../../../lib/delivery/missionService";
import { createIncident, listMissionCases, openDispute } from "../../../../../lib/delivery/caseService";

export const dynamic = "force-dynamic";

interface RouteContext {
  params: Promise<{ missionId: string }>;
}

export async function GET(request: Request, context: RouteContext): Promise<Response> {
  try {
    const user = await requireUser(request);
    const { missionId } = await context.params;
    const supabase = createServiceClient();

    const mission = await loadMission(supabase, missionId);
    if (!mission) return jsonError(404, "Expédition introuvable.");

    const isAdmin = await isAdminUser(request);
    const sellerId = await loadSellerIdForUser(supabase, user.id);

    let isDriver = false;
    if (!isAdmin && mission.driverId) {
      const driverRes = await supabase
        .from("delivery_drivers")
        .select("id")
        .eq("user_id", user.id)
        .maybeSingle();
      isDriver = Boolean(driverRes.data?.id && String(driverRes.data.id) === mission.driverId);
    }

    const isBuyer = mission.buyerId === user.id;
    const isSeller = Boolean(sellerId && sellerId === mission.sellerId);

    if (!isAdmin && !isBuyer && !isSeller && !isDriver) {
      return jsonError(403, "Vous n'avez pas accès à cette expédition.");
    }

    const cases = await listMissionCases(supabase, missionId);
    return jsonOk({
      ...cases,
      viewerRole: isAdmin ? "admin" : isBuyer ? "buyer" : isSeller ? "seller" : "driver",
    });
  } catch (error) {
    return handleApiError(error);
  }
}

export async function POST(request: Request, context: RouteContext): Promise<Response> {
  try {
    const user = await requireUser(request);
    const { missionId } = await context.params;
    const payload = await readJsonBody(request);

    const supabase = createServiceClient();
    const mission = await loadMission(supabase, missionId);
    if (!mission) return jsonError(404, "Expédition introuvable.");

    const isAdmin = await isAdminUser(request);
    const sellerId = await loadSellerIdForUser(supabase, user.id);

    let actorRole = "buyer";
    if (isAdmin) actorRole = "admin";
    else if (sellerId && sellerId === mission.sellerId) actorRole = "seller";
    else if (mission.buyerId === user.id) actorRole = "buyer";
    else {
      const driverRes = await supabase
        .from("delivery_drivers")
        .select("id")
        .eq("user_id", user.id)
        .maybeSingle();
      const isDriver = Boolean(driverRes.data?.id && String(driverRes.data.id) === mission.driverId);
      if (!isDriver) return jsonError(403, "Vous n'avez pas accès à cette expédition.");
      actorRole = "driver";
    }

    const kind = typeof payload.kind === "string" ? payload.kind : "";

    if (kind === "incident") {
      const incident = await createIncident(supabase, {
        mission,
        actorId: user.id,
        actorRole,
        incidentType: payload.incidentType,
        description: payload.description,
        severity: payload.severity,
      });
      return jsonOk({ incident }, 201);
    }

    if (kind === "dispute") {
      const dispute = await openDispute(supabase, {
        mission,
        actorId: user.id,
        actorRole,
        subject: payload.subject,
        category: payload.category,
        body: payload.body,
      });
      return jsonOk({ dispute }, 201);
    }

    return jsonError(400, "Précisez « kind » : « incident » ou « dispute ».");
  } catch (error) {
    return handleApiError(error);
  }
}
