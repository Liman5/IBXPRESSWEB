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
import { createIncident, listMissionCases, openDispute, manageReturn, returnActions, MANAGED_RETURN_ACTIONS, type ManagedReturnAction } from "../../../../../lib/delivery/caseService";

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
    if (!mission) return jsonError(404, "Livraison introuvable.");

    const isAdmin = await isAdminUser(request);
    const sellerId = await loadSellerIdForUser(supabase, user.id);

    let viewerDriverId: string | null = null;
    if (mission.driverId) {
      const driverRes = await supabase
        .from("delivery_drivers")
        .select("id")
        .eq("user_id", user.id)
        .maybeSingle();
      if (driverRes.data?.id === mission.driverId) viewerDriverId = mission.driverId;
    }

    const isBuyer = mission.buyerId === user.id;
    const isSeller = Boolean(sellerId && sellerId === mission.sellerId);

    if (!isAdmin && !isBuyer && !isSeller && !viewerDriverId) {
      return jsonError(403, "Vous n'avez pas accès à cette expédition.");
    }

    const cases = await listMissionCases(supabase, missionId);
    return jsonOk({
      ...cases,
      returns: cases.returns.map(({ driverId, ...record }) => ({
        ...record,
        allowedActions: returnActions({ ...record, driverId }, { seller: isSeller, driverId: viewerDriverId }),
      })),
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
    if (!mission) return jsonError(404, "Livraison introuvable.");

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

    if (kind === "return_progress") {
      const action = payload.action as ManagedReturnAction;
      const id = typeof payload.returnId === "string" ? payload.returnId : "";
      if (!/^[0-9a-f-]{36}$/i.test(id) || !MANAGED_RETURN_ACTIONS.includes(action) || payload.confirmed !== true)
        return jsonError(400, "Confirmation de retour invalide.");
      const updated = await manageReturn(supabase, { missionId, returnId: id, actorId: user.id, action });
      return jsonOk({ status: updated.status, statusLabel: updated.statusLabel });
    }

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
